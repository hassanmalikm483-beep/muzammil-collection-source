import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { Router, type Request, type Response } from 'express';
import { db } from '../db.ts';
import {
  isVerifiedPrimaryAdminToken,
  verifyFirebaseIdToken,
  verifySuperAdminPermission,
} from './security.ts';

export const aiRouter = Router();

const MAX_IMAGE_BASE64_CHARS = 12 * 1024 * 1024; // ~9 MB raw image
const MAX_VIDEO_BASE64_CHARS = 24 * 1024 * 1024; // ~18 MB short video
const MAX_AUDIO_BASE64_CHARS = 12 * 1024 * 1024; // ~9 MB audio
export const DAILY_AI_REQUEST_LIMIT = 150;

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const ALLOWED_VIDEO_MIME = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
]);

const ALLOWED_AUDIO_MIME = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/wav',
]);

function loadFirebaseAppletConfig(): { projectId: string; firestoreDatabaseId: string } {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    return {
      projectId: String(process.env.FIREBASE_PROJECT_ID || raw.projectId || '').trim(),
      firestoreDatabaseId: String(raw.firestoreDatabaseId || '(default)').trim(),
    };
  } catch {
    return {
      projectId: String(process.env.FIREBASE_PROJECT_ID || '').trim(),
      firestoreDatabaseId: '(default)',
    };
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function stripDataUrl(raw: string, fallbackMime: string): { data: string; mimeType: string } {
  const trimmed = String(raw || '').trim();
  const match = /^data:([^;]+);base64,(.+)$/s.exec(trimmed);
  if (match) {
    return {
      mimeType: match[1].trim().toLowerCase(),
      data: match[2].replace(/\s+/g, ''),
    };
  }
  return {
    mimeType: fallbackMime.toLowerCase(),
    data: trimmed.replace(/\s+/g, ''),
  };
}

async function requireAuthenticatedUser(req: Request, res: Response): Promise<{ uid: string; email: string; bearer: string } | null> {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    res.status(401).json({ error: 'Authentication Bearer token required for AI assistant.' });
    return null;
  }
  try {
    const decoded = await verifyFirebaseIdToken(bearer);
    return { uid: decoded.uid, email: decoded.email, bearer };
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid or expired authentication session.',
    });
    return null;
  }
}

function getTodayUtcPrefix(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkUserDailyQuota(uid: string): { allowed: boolean; usedToday: number; remaining: number } {
  try {
    const todayPrefix = `${getTodayUtcPrefix()}%`;
    const row = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM ai_usage_logs WHERE uid = ? AND created_at_utc LIKE ? AND status IN ('success', 'error')`
      )
      .get(uid, todayPrefix) as { cnt?: number } | undefined;
    const usedToday = Number(row?.cnt || 0);
    return {
      allowed: usedToday < DAILY_AI_REQUEST_LIMIT,
      usedToday,
      remaining: Math.max(0, DAILY_AI_REQUEST_LIMIT - usedToday),
    };
  } catch {
    return { allowed: true, usedToday: 0, remaining: DAILY_AI_REQUEST_LIMIT };
  }
}

function logAiUsage(params: {
  uid: string;
  role?: string;
  shopId?: string;
  endpoint: string;
  language?: string;
  status: 'success' | 'error' | 'rate_limited';
  latencyMs: number;
  details?: string;
}): void {
  try {
    db.prepare(`
      INSERT INTO ai_usage_logs (
        id, uid, role, shop_id, endpoint, language, status, latency_ms, details, created_at_utc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      params.uid,
      String(params.role || ''),
      String(params.shopId || ''),
      params.endpoint,
      String(params.language || 'en').slice(0, 16),
      params.status,
      Math.max(0, Math.round(params.latencyMs)),
      String(params.details || '').slice(0, 300),
      new Date().toISOString()
    );
  } catch {
    // non-fatal logging error
  }
}

function extractInteractionText(interaction: unknown): string {
  const obj = interaction as {
    output_text?: string;
    outputs?: Array<{ type?: string; text?: string }>;
    steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  } | null;

  if (typeof obj?.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }

  const outputs = Array.isArray(obj?.outputs) ? obj.outputs : [];
  for (let i = outputs.length - 1; i >= 0; i--) {
    const item = outputs[i];
    if (item?.type === 'text' && typeof item.text === 'string' && item.text.trim()) {
      return item.text.trim();
    }
  }

  const steps = Array.isArray(obj?.steps) ? obj.steps : [];
  const stepTexts: string[] = [];
  for (const s of steps) {
    if (s?.type === 'model_output' && Array.isArray(s.content)) {
      for (const c of s.content) {
        if (c?.type === 'text' && typeof c.text === 'string' && c.text.trim()) {
          stepTexts.push(c.text.trim());
        }
      }
    }
  }
  return stepTexts.join('\n').trim();
}

export interface AiBillCatalogProduct {
  id: string;
  productCode?: string;
  barcode?: string;
  name: string;
  urduName?: string;
  category?: string;
  color?: string;
  size?: string;
  unit?: string;
  sellingPrice: number;
  availableStock: number;
}

export interface AiBillParsedLineInput {
  productQuery: string;
  quantity?: number;
  color?: string;
  size?: string;
  discountAmount?: number;
}

export interface VerifiedAiBillDraftLine {
  productId: string;
  productCode: string;
  productName: string;
  matchedQuery: string;
  color: string;
  size: string;
  unit: string;
  requestedQuantity: number;
  quantity: number;
  availableStock: number;
  unitPricePkr: number;
  lineDiscountPkr: number;
  lineSubtotalPkr: number;
  lineTotalPkr: number;
  stockWarning: string;
}

export interface VerifiedAiBillDraft {
  requiresConfirmation: true;
  items: VerifiedAiBillDraftLine[];
  unmatchedQueries: string[];
  warnings: string[];
  subtotalPkr: number;
  totalDiscountPkr: number;
  payableTotalPkr: number;
}

function toPaise(amount: number): number {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

function fromPaise(paise: number): number {
  return Number((paise / 100).toFixed(2));
}

function scoreCatalogMatch(
  line: AiBillParsedLineInput,
  product: AiBillCatalogProduct
): number {
  const q = String(line.productQuery || '').trim().toLowerCase();
  if (!q) return 0;

  const code = String(product.productCode || '').trim().toLowerCase();
  const barcode = String(product.barcode || '').trim().toLowerCase();
  const name = String(product.name || '').trim().toLowerCase();
  const urdu = String(product.urduName || '').trim().toLowerCase();
  const cat = String(product.category || '').trim().toLowerCase();
  const pColor = String(product.color || '').trim().toLowerCase();
  const pSize = String(product.size || '').trim().toLowerCase();

  if (code && q === code) return 1000;
  if (barcode && q === barcode) return 1000;
  if (name === q || (urdu && urdu === q)) return 900;

  let score = 0;
  if (name.includes(q)) score += 180;
  if (urdu && urdu.includes(q)) score += 180;

  const haystack = `${name} ${urdu} ${cat} ${pColor} ${pSize} ${code}`.trim();
  const tokens = q.split(/[\s,./\-_]+/).filter((t) => t.length >= 2);
  let matchedTokens = 0;
  for (const tok of tokens) {
    if (haystack.includes(tok)) {
      matchedTokens += 1;
      score += 45;
    }
  }

  if (tokens.length > 0 && matchedTokens === tokens.length) {
    score += 120;
  }

  const reqColor = String(line.color || '').trim().toLowerCase();
  if (reqColor && pColor) {
    if (pColor === reqColor || pColor.includes(reqColor) || reqColor.includes(pColor)) {
      score += 65;
    }
  }

  const reqSize = String(line.size || '').trim().toLowerCase();
  if (reqSize && pSize) {
    if (pSize === reqSize || pSize.includes(reqSize)) {
      score += 55;
    }
  }

  if (Number(product.availableStock || 0) > 0 && score > 0) {
    score += 10;
  }

  return score;
}

/**
 * Pure deterministic server calculator for AI voice/text bill drafts.
 * Uses integer paise arithmetic so the LLM NEVER controls prices, discounts, or payable totals.
 */
export function computeVerifiedAiBillDraft(
  parsedLines: AiBillParsedLineInput[],
  catalogProducts: AiBillCatalogProduct[]
): VerifiedAiBillDraft {
  const safeLines = Array.isArray(parsedLines) ? parsedLines.slice(0, 30) : [];
  const safeCatalog = Array.isArray(catalogProducts) ? catalogProducts : [];

  const mergedByProductId = new Map<string, VerifiedAiBillDraftLine>();
  const unmatchedQueries: string[] = [];
  const warnings: string[] = [];

  for (const rawLine of safeLines) {
    const query = String(rawLine?.productQuery || '').trim();
    if (!query) continue;

    let bestProduct: AiBillCatalogProduct | null = null;
    let bestScore = 0;
    for (const candidate of safeCatalog) {
      const s = scoreCatalogMatch(rawLine, candidate);
      if (s > bestScore) {
        bestScore = s;
        bestProduct = candidate;
      }
    }

    if (!bestProduct || bestScore < 45) {
      unmatchedQueries.push(query);
      continue;
    }

    const requestedQty = Math.max(1, Math.min(500, Math.round(Number(rawLine.quantity || 1))));
    const availableStock = Math.max(0, Math.floor(Number(bestProduct.availableStock || 0)));
    const unitPricePaise = toPaise(bestProduct.sellingPrice);

    const existing = mergedByProductId.get(bestProduct.id);
    const combinedRequested = (existing ? existing.requestedQuantity : 0) + requestedQty;

    let effectiveQty = combinedRequested;
    let stockWarning = '';
    if (availableStock <= 0) {
      effectiveQty = 0;
      stockWarning = `${bestProduct.name} is currently out of stock (0 available).`;
      warnings.push(stockWarning);
    } else if (combinedRequested > availableStock) {
      effectiveQty = availableStock;
      stockWarning = `${bestProduct.name}: requested ${combinedRequested}, capped to available stock (${availableStock}).`;
      warnings.push(stockWarning);
    }

    const lineSubtotalPaise = unitPricePaise * effectiveQty;
    const prevDiscountPaise = existing ? toPaise(existing.lineDiscountPkr) : 0;
    const reqDiscountPaise = prevDiscountPaise + toPaise(Number(rawLine.discountAmount || 0));
    const cappedDiscountPaise = Math.min(lineSubtotalPaise, Math.max(0, reqDiscountPaise));
    const lineTotalPaise = Math.max(0, lineSubtotalPaise - cappedDiscountPaise);

    mergedByProductId.set(bestProduct.id, {
      productId: bestProduct.id,
      productCode: String(bestProduct.productCode || ''),
      productName: bestProduct.name,
      matchedQuery: existing ? `${existing.matchedQuery}; ${query}` : query,
      color: String(bestProduct.color || ''),
      size: String(bestProduct.size || ''),
      unit: String(bestProduct.unit || 'pcs'),
      requestedQuantity: combinedRequested,
      quantity: effectiveQty,
      availableStock,
      unitPricePkr: fromPaise(unitPricePaise),
      lineDiscountPkr: fromPaise(cappedDiscountPaise),
      lineSubtotalPkr: fromPaise(lineSubtotalPaise),
      lineTotalPkr: fromPaise(lineTotalPaise),
      stockWarning,
    });
  }

  const items = Array.from(mergedByProductId.values());
  let subtotalPaise = 0;
  let totalDiscountPaise = 0;
  let payableTotalPaise = 0;

  for (const item of items) {
    subtotalPaise += toPaise(item.lineSubtotalPkr);
    totalDiscountPaise += toPaise(item.lineDiscountPkr);
    payableTotalPaise += toPaise(item.lineTotalPkr);
  }

  return {
    requiresConfirmation: true,
    items,
    unmatchedQueries,
    warnings: Array.from(new Set(warnings)),
    subtotalPkr: fromPaise(subtotalPaise),
    totalDiscountPkr: fromPaise(totalDiscountPaise),
    payableTotalPkr: fromPaise(payableTotalPaise),
  };
}

aiRouter.get('/status', (_req: Request, res: Response) => {
  const configured = Boolean(getGeminiClient());
  res.json({
    ok: true,
    aiConfigured: configured,
    model: 'gemini-4-hydrogen',
  });
});

/**
 * 1. Clothing Photo Recognition
 * Extracts product name, category, color, fabric, design/pattern, description, identifiable brand.
 * NEVER guesses or returns stock quantity — quantity must always be entered by the human user.
 */
aiRouter.post('/analyze-clothing-photo', (_req: Request, res: Response) => {
  res.status(410).json({
    ok: false,
    disabledByPolicy: true,
    error: 'AI clothing image analysis is disabled by platform policy. Upload photos directly and enter details manually or use Voice-to-Text entry.',
  });
});

aiRouter.post('/analyze-clothing-video', (_req: Request, res: Response) => {
  res.status(410).json({
    ok: false,
    disabledByPolicy: true,
    error: 'AI clothing video/outfit analysis is disabled by platform policy. Attach product media directly or use Voice-to-Text entry.',
  });
});

/**
 * 3. AI Voice Stock Assistant (Urdu, Hindi, English, Roman Urdu)
 * Accepts spoken text transcript and/or recorded audio blob.
 * Returns structured fields for editable confirmation before saving.
 */
aiRouter.post('/parse-voice-stock', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const quota = checkUserDailyQuota(authUser.uid);
  if (!quota.allowed) {
    logAiUsage({
      uid: authUser.uid,
      endpoint: '/parse-voice-stock',
      status: 'rate_limited',
      latencyMs: Date.now() - startedAt,
    });
    res.status(429).json({
      error: `Daily AI assistant quota reached (${DAILY_AI_REQUEST_LIMIT}/day). Please try again tomorrow.`,
    });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
    });
    return;
  }

  try {
    const transcript = String(req.body?.transcript || '').trim();
    const audioRaw = String(req.body?.audioBase64 || '').trim();
    const language = String(req.body?.language || 'en').trim().toLowerCase();

    if (!transcript && !audioRaw) {
      res.status(400).json({ error: 'Please speak or upload a voice recording first.' });
      return;
    }

    const inputs: Array<
      | { type: 'text'; text: string }
      | { type: 'audio'; data: string; mime_type: string }
    > = [];

    const prompt = [
      'You are the multilingual AI Stock Entry Voice Assistant for MUZAMMIL COLLECTION.',
      `Preferred shopkeeper language hint: ${language} (supports Urdu, Hindi, English, and Roman Urdu mixed retail phrases).`,
      'Extract clothing inventory entry details from the shopkeeper speech or transcript.',
      'Handle South Asian retail phrasing naturally, e.g. "20 black embroidered lawn suits purchase 2400 selling 3500" or Urdu "20 کاٹن سوٹ سیاہ رنگ خرید قیمت 2500 فروخت 3400".',
      'Only extract numbers that were explicitly spoken. Leave unmentioned numbers as 0 or empty string.',
      'Provide short clear confirmation sentences in both English and natural Urdu script.',
      transcript ? `Transcript: "${transcript}"` : 'Listen carefully to the attached audio.',
    ].join('\n');

    inputs.push({ type: 'text', text: prompt });

    if (audioRaw) {
      const parsed = stripDataUrl(audioRaw, String(req.body?.audioMimeType || 'audio/webm'));
      if (parsed.data.length > MAX_AUDIO_BASE64_CHARS) {
        res.status(400).json({ error: 'Audio recording exceeds size limit.' });
        return;
      }
      const normMime = parsed.mimeType === 'audio/mp3' ? 'audio/mpeg' : parsed.mimeType;
      if (!ALLOWED_AUDIO_MIME.has(normMime)) {
        res.status(400).json({ error: `Unsupported audio format: ${parsed.mimeType}` });
        return;
      }
      inputs.push({ type: 'audio', data: parsed.data, mime_type: normMime });
    }

    const schema = {
      type: 'object',
      properties: {
        heardTranscript: { type: 'string' },
        name: { type: 'string' },
        category: { type: 'string' },
        color: { type: 'string' },
        size: { type: 'string' },
        fabric: { type: 'string' },
        design: { type: 'string' },
        unit: { type: 'string' },
        quantity: { type: 'number' },
        purchasePrice: { type: 'number' },
        sellingPrice: { type: 'number' },
        wholesalePrice: { type: 'number' },
        supplierName: { type: 'string' },
        clarificationNeeded: { type: 'string' },
        spokenConfirmationEn: { type: 'string' },
        spokenConfirmationUr: { type: 'string' },
      },
      required: ['heardTranscript', 'name', 'spokenConfirmationEn', 'spokenConfirmationUr'],
    };

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      store: false,
      input: inputs,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
    });

    const text = extractInteractionText(interaction);
    const parsedJson = JSON.parse(text || '{}') as Record<string, unknown>;

    logAiUsage({
      uid: authUser.uid,
      endpoint: '/parse-voice-stock',
      language,
      status: 'success',
      latencyMs: Date.now() - startedAt,
    });

    res.json({
      ok: true,
      parsed: {
        heardTranscript: String(parsedJson.heardTranscript || transcript).trim(),
        name: String(parsedJson.name || '').trim(),
        category: String(parsedJson.category || '').trim(),
        color: String(parsedJson.color || '').trim(),
        size: String(parsedJson.size || '').trim(),
        fabric: String(parsedJson.fabric || '').trim(),
        design: String(parsedJson.design || '').trim(),
        unit: String(parsedJson.unit || 'Piece').trim(),
        quantity: Math.max(0, Number(parsedJson.quantity || 0)),
        purchasePrice: Math.max(0, Number(parsedJson.purchasePrice || 0)),
        sellingPrice: Math.max(0, Number(parsedJson.sellingPrice || 0)),
        wholesalePrice: Math.max(0, Number(parsedJson.wholesalePrice || 0)),
        supplierName: String(parsedJson.supplierName || '').trim(),
        clarificationNeeded: String(parsedJson.clarificationNeeded || '').trim(),
        spokenConfirmationEn: String(parsedJson.spokenConfirmationEn || '').trim(),
        spokenConfirmationUr: String(parsedJson.spokenConfirmationUr || '').trim(),
      },
    });
  } catch (err) {
    console.error('AI voice stock parse error:', err);
    logAiUsage({
      uid: authUser.uid,
      endpoint: '/parse-voice-stock',
      status: 'error',
      latencyMs: Date.now() - startedAt,
      details: err instanceof Error ? err.message : 'Voice stock error',
    });
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to parse spoken stock entry.',
    });
  }
});

/**
 * 4. Bilingual Shopping Q&A & Seller Product Copy Assistant (Urdu / English / Hindi / Roman Urdu)
 * Supports mode: 'customer_qa' | 'seller_listing'.
 */
aiRouter.post('/assistant', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const mode = req.body?.mode === 'seller_listing' ? 'seller_listing' : 'customer_qa';
  const language = String(req.body?.language || 'ur').trim().toLowerCase();
  const promptText = String(req.body?.prompt || '').trim();

  if (!promptText || promptText.length > 2000) {
    res.status(400).json({ error: 'Please enter a valid question or prompt (max 2000 characters).' });
    return;
  }

  const quota = checkUserDailyQuota(authUser.uid);
  if (!quota.allowed) {
    logAiUsage({
      uid: authUser.uid,
      endpoint: `/assistant:${mode}`,
      language,
      status: 'rate_limited',
      latencyMs: Date.now() - startedAt,
    });
    res.status(429).json({
      error: `Daily AI assistant quota reached (${DAILY_AI_REQUEST_LIMIT}/day). Please try again tomorrow.`,
    });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
    });
    return;
  }

  try {
    const shopContext = req.body?.shopContext && typeof req.body.shopContext === 'object' ? req.body.shopContext : {};
    const catalogSample = Array.isArray(req.body?.catalogSample) ? req.body.catalogSample.slice(0, 12) : [];

    const langDirective =
      language === 'ur'
        ? 'Reply clearly in natural Urdu script (اردو). Keep clothing fabric, size, price, and policy words easy to read.'
        : language === 'hi'
          ? 'Reply clearly in natural Hindi.'
          : language === 'roman_ur'
            ? 'Reply clearly in polite Roman Urdu mixed with crisp retail terms.'
            : 'Reply clearly in concise, helpful English.';

    const systemInstruction =
      mode === 'seller_listing'
        ? [
            'You are the Bilingual Merchandising Copywriter for MUZAMMIL COLLECTION marketplace shopkeepers.',
            langDirective,
            'Write clean, honest clothing titles, fabric & stitch highlights, and return/care notes without making fake claims or mentioning prohibited features.',
            'Permitted payments are strictly Easypaisa (03028808901 · Hassan Ayoub) or Cash on Delivery (COD) if enabled by the shop. Never mention any other mobile wallet, bank account, or transfer method.',
            'Do not invent external phone numbers or WhatsApp links.',
          ].join('\n')
        : [
            'You are the polite Bilingual Shopping Assistant for MUZAMMIL COLLECTION multi-shop clothing marketplace.',
            langDirective,
            'Help shoppers understand fabrics, sizes, seasonal wear, return policy, Cash on Delivery (COD), Easypaisa checkout, and Delivery OTP confirmation.',
            'Strict rules:',
            '- NEVER mention any removed photo-upload fitting tool, other mobile wallets, or bank transfer options.',
            '- Permitted payments are strictly Easypaisa (03028808901, Account Name: Hassan Ayoub) and Cash on Delivery (COD).',
            '- Do NOT give personal WhatsApp/phone links or tell customers to message shopkeepers off-platform; tell them to use the official "Contact Admin / Owner" Support Desk inside the app if they need direct help.',
            '- Only cite products, prices, and policies present in the provided shopContext or catalogSample; never invent stock or prices.',
          ].join('\n');

    const fullInput = [
      `Shop Context: ${JSON.stringify(shopContext)}`,
      catalogSample.length > 0 ? `Visible Catalog Sample: ${JSON.stringify(catalogSample)}` : '',
      `User Request: ${promptText}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      store: false,
      system_instruction: systemInstruction,
      input: fullInput,
    });

    const reply = extractInteractionText(interaction);
    if (!reply) {
      throw new Error('Assistant returned an empty response. Please rephrase your question.');
    }

    logAiUsage({
      uid: authUser.uid,
      role: mode === 'seller_listing' ? 'seller' : 'customer',
      endpoint: `/assistant:${mode}`,
      language,
      status: 'success',
      latencyMs: Date.now() - startedAt,
    });

    res.json({
      ok: true,
      mode,
      language,
      reply,
      remainingQuotaToday: Math.max(0, quota.remaining - 1),
    });
  } catch (err) {
    console.error('AI assistant error:', err);
    logAiUsage({
      uid: authUser.uid,
      endpoint: `/assistant:${mode}`,
      language,
      status: 'error',
      latencyMs: Date.now() - startedAt,
      details: err instanceof Error ? err.message : 'Assistant error',
    });
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to reach AI assistant.',
    });
  }
});

/**
 * 5. AI Voice & Urdu/English POS Bill Draft Assistant
 * Extracts requested clothing items, quantities, and per-item discounts, then passes them
 * into deterministic TypeScript `computeVerifiedAiBillDraft()` so all totals are server-verified.
 * NEVER auto-completes a sale without explicit cashier confirmation (`requiresConfirmation: true`).
 */
aiRouter.post('/parse-voice-bill', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const language = String(req.body?.language || 'ur').trim().toLowerCase();
  const textInput = String(req.body?.text || req.body?.transcript || '').trim();
  const audioRaw = String(req.body?.audioBase64 || '').trim();
  const catalogRaw = Array.isArray(req.body?.catalog) ? req.body.catalog : [];
  const shopId = String(req.body?.shopId || '').trim();

  if (!textInput && !audioRaw) {
    res.status(400).json({ error: 'Please speak or type the items to add to the POS bill.' });
    return;
  }
  if (catalogRaw.length === 0) {
    res.status(400).json({ error: 'Shop catalog is empty. Add stock products before drafting a bill.' });
    return;
  }

  const quota = checkUserDailyQuota(authUser.uid);
  if (!quota.allowed) {
    logAiUsage({
      uid: authUser.uid,
      shopId,
      endpoint: '/parse-voice-bill',
      language,
      status: 'rate_limited',
      latencyMs: Date.now() - startedAt,
    });
    res.status(429).json({
      error: `Daily AI assistant quota reached (${DAILY_AI_REQUEST_LIMIT}/day).`,
    });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
    });
    return;
  }

  try {
    const normalizedCatalog: AiBillCatalogProduct[] = catalogRaw.slice(0, 250).map((item: Record<string, unknown>) => ({
      id: String(item.id || '').trim(),
      productCode: String(item.productCode || item.product_code || '').trim(),
      barcode: String(item.barcode || '').trim(),
      name: String(item.name || '').trim(),
      urduName: String(item.urduName || item.urdu_name || '').trim(),
      category: String(item.category || '').trim(),
      color: String(item.color || '').trim(),
      size: String(item.size || '').trim(),
      unit: String(item.unit || 'pcs').trim(),
      sellingPrice: Math.max(0, Number(item.sellingPrice ?? item.final_selling_price ?? 0)),
      availableStock: Math.max(0, Math.floor(Number(item.availableStock ?? item.quantity ?? 0))),
    })).filter((c: AiBillCatalogProduct) => Boolean(c.id && c.name));

    const compactCatalog = normalizedCatalog.slice(0, 120).map((c) => ({
      code: c.productCode,
      name: c.name,
      urduName: c.urduName,
      category: c.category,
      color: c.color,
      size: c.size,
      price: c.sellingPrice,
      stock: c.availableStock,
    }));

    const inputs: Array<
      | { type: 'text'; text: string }
      | { type: 'audio'; data: string; mime_type: string }
    > = [];

    const prompt = [
      'You are the Multilingual POS Bill Drafting Assistant for MUZAMMIL COLLECTION (supports Urdu, Roman Urdu, Hindi, English).',
      `Language hint: ${language}.`,
      'Extract each requested clothing item line from the cashier command and return the closest productQuery from the provided catalog.',
      'Rules:',
      '- Never calculate final bill totals; only return each line productQuery (prefer exact catalog name or productCode), quantity, optional color, optional size, and optional explicitly spoken discountAmount in PKR.',
      '- Examples: "2 black lawn suits aur 1 white kurta" -> 2 lines; "دو کاٹن سوٹ اور ایک شال 200 ڈسکاؤنٹ کے ساتھ".',
      '- Provide concise confirmation summary in English and natural Urdu script.',
      `Shop Catalog Reference: ${JSON.stringify(compactCatalog)}`,
      textInput ? `Cashier Command: "${textInput}"` : 'Listen to the attached cashier audio carefully.',
    ].join('\n');

    inputs.push({ type: 'text', text: prompt });

    if (audioRaw) {
      const parsed = stripDataUrl(audioRaw, String(req.body?.mimeType || 'audio/webm'));
      if (parsed.data.length > MAX_AUDIO_BASE64_CHARS) {
        res.status(400).json({ error: 'Audio recording exceeds size limit.' });
        return;
      }
      const normMime = parsed.mimeType === 'audio/mp3' ? 'audio/mpeg' : parsed.mimeType;
      if (!ALLOWED_AUDIO_MIME.has(normMime)) {
        res.status(400).json({ error: `Unsupported audio format: ${parsed.mimeType}` });
        return;
      }
      inputs.push({ type: 'audio', data: parsed.data, mime_type: normMime });
    }

    const schema = {
      type: 'object',
      properties: {
        heardTranscript: { type: 'string' },
        notes: { type: 'string' },
        spokenConfirmationEn: { type: 'string' },
        spokenConfirmationUr: { type: 'string' },
        lines: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              productQuery: { type: 'string' },
              quantity: { type: 'integer' },
              color: { type: 'string' },
              size: { type: 'string' },
              discountAmount: { type: 'number' },
            },
            required: ['productQuery', 'quantity'],
          },
        },
      },
      required: ['heardTranscript', 'lines', 'spokenConfirmationEn', 'spokenConfirmationUr'],
    };

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      store: false,
      input: inputs,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
    });

    const rawText = extractInteractionText(interaction);
    const parsedJson = JSON.parse(rawText || '{"heardTranscript":"","lines":[]}') as {
      heardTranscript?: string;
      notes?: string;
      spokenConfirmationEn?: string;
      spokenConfirmationUr?: string;
      lines?: AiBillParsedLineInput[];
    };

    const draft = computeVerifiedAiBillDraft(
      Array.isArray(parsedJson.lines) ? parsedJson.lines : [],
      normalizedCatalog
    );

    logAiUsage({
      uid: authUser.uid,
      role: 'pos_cashier',
      shopId,
      endpoint: '/parse-voice-bill',
      language,
      status: 'success',
      latencyMs: Date.now() - startedAt,
      details: `matched=${draft.items.length}, unmatched=${draft.unmatchedQueries.length}`,
    });

    res.json({
      ok: true,
      heardTranscript: String(parsedJson.heardTranscript || textInput).trim(),
      notes: String(parsedJson.notes || '').trim(),
      spokenConfirmationEn: String(parsedJson.spokenConfirmationEn || '').trim(),
      spokenConfirmationUr: String(parsedJson.spokenConfirmationUr || '').trim(),
      draft,
    });
  } catch (err) {
    console.error('AI parse voice bill error:', err);
    logAiUsage({
      uid: authUser.uid,
      shopId,
      endpoint: '/parse-voice-bill',
      language,
      status: 'error',
      latencyMs: Date.now() - startedAt,
      details: err instanceof Error ? err.message : 'Voice bill parse error',
    });
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to draft POS bill from voice/text.',
    });
  }
});

/**
 * 6. Super Admin AI Usage Telemetry
 */
aiRouter.get('/usage-stats', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer, 'canViewHealthChecks');
  if (!check.allowed) {
    res.status(bearer ? 403 : 401).json({
      error: check.reason || 'Super Admin access required for AI usage telemetry.',
    });
    return;
  }

  const todayPrefix = `${getTodayUtcPrefix()}%`;
  const todaySummary = db
    .prepare(
      `SELECT COUNT(*) as totalToday,
              SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as successToday,
              SUM(CASE WHEN status = 'rate_limited' THEN 1 ELSE 0 END) as rateLimitedToday,
              AVG(latency_ms) as avgLatencyMs
       FROM ai_usage_logs
       WHERE created_at_utc LIKE ?`
    )
    .get(todayPrefix) as {
    totalToday?: number;
    successToday?: number;
    rateLimitedToday?: number;
    avgLatencyMs?: number;
  };

  const byEndpoint = db
    .prepare(
      `SELECT endpoint, COUNT(*) as count,
              SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as successCount
       FROM ai_usage_logs
       WHERE created_at_utc LIKE ?
       GROUP BY endpoint
       ORDER BY count DESC`
    )
    .all(todayPrefix);

  const recentLogs = db
    .prepare(
      `SELECT id, uid, role, shop_id, endpoint, language, status, latency_ms, details, created_at_utc
       FROM ai_usage_logs
       ORDER BY created_at_utc DESC
       LIMIT 30`
    )
    .all();

  res.json({
    ok: true,
    dailyLimitPerUser: DAILY_AI_REQUEST_LIMIT,
    summary: {
      totalToday: Number(todaySummary?.totalToday || 0),
      successToday: Number(todaySummary?.successToday || 0),
      rateLimitedToday: Number(todaySummary?.rateLimitedToday || 0),
      avgLatencyMs: Math.round(Number(todaySummary?.avgLatencyMs || 0)),
    },
    byEndpoint,
    recentLogs,
  });
});
