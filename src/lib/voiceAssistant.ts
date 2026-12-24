/**
 * Muzammil Collection — Smart Two-Way AI Voice Assistant & Guidance Engine
 * Uses free built-in browser Web Speech API (SpeechSynthesis + SpeechRecognition).
 * No paid AI APIs required for basic TTS/STT guidance.
 *
 * SECURITY GUARANTEES:
 * - Never speaks, reads, or records passwords, PINs, OTP secrets, or API keys.
 * - Immediately stops all speech & microphone listening when VOICE OFF is selected.
 * - Strictly user-initiated microphone access only — never listens in the background.
 * - Honest device capability detection — never fakes speaker/microphone connectivity.
 */

export type VoiceLangMode = 'auto' | 'en' | 'ur' | 'hi';
export type ConcreteVoiceLang = 'en' | 'ur' | 'hi';
export type AssistantUserRole = 'guest' | 'customer' | 'owner' | 'employee' | 'admin' | 'super_admin';

export interface VoiceGuidancePreferences {
  enabled: boolean;
  language: VoiceLangMode;
  voiceURI: string;
  speed: number; // 0.7 – 1.5
  volume: number; // 0.0 – 1.0
  autoGuide: boolean;
  readNotifications: boolean;
  textGuidanceOnly: boolean;
}

export interface VoiceScriptEntry {
  en: string;
  ur: string;
  hi: string;
}

export interface VoiceCapabilities {
  ttsSupported: boolean;
  sttSupported: boolean;
  mediaDevicesSupported: boolean;
  availableVoicesCount: number;
  hasUrduVoice: boolean;
  hasHindiVoice: boolean;
  hasEnglishVoice: boolean;
}

export interface VoiceCommandInterpretation {
  matched: boolean;
  intent:
    | 'create_bill'
    | 'connect_printer'
    | 'sales_report'
    | 'stock_view'
    | 'orders_view'
    | 'complaints_view'
    | 'notifications_view'
    | 'qr_verify_help'
    | 'cancel_order'
    | 'finalize_bill'
    | 'financial_change'
    | 'stop_voice'
    | 'super_admin_dashboard'
    | 'super_admin_storage'
    | 'unknown';
  targetPage?: string;
  authorized: boolean;
  requiresConfirmation: boolean;
  confirmActionLabel?: string;
  responseEn: string;
  responseUr: string;
  responseHi: string;
  spokenHintEn?: string;
  spokenHintUr?: string;
}

const PREF_KEY = 'mc_voice_guidance_prefs_v1';

export const DEFAULT_VOICE_PREFS: VoiceGuidancePreferences = {
  enabled: true,
  language: 'ur',
  voiceURI: '',
  speed: 1.0,
  volume: 0.9,
  autoGuide: true,
  readNotifications: true,
  textGuidanceOnly: false,
};

type PrefListener = (prefs: VoiceGuidancePreferences) => void;
const prefListeners = new Set<PrefListener>();
const activeMicStoppers = new Set<() => void>();
const eventCooldownMap = new Map<string, number>();

export const VOICE_SCRIPTS: Record<string, VoiceScriptEntry> = {
  app_open: {
    en: 'Welcome to Muzammil Collection. Voice guidance is ready.',
    ur: 'مزمل کلیکشن میں خوش آمدید۔ صوتی رہنمائی تیار ہے۔',
    hi: 'मुज़म्मिल कलेक्शन में आपका स्वागत है। वॉइस गाइडेंस तैयार है।',
  },
  login_open: {
    en: 'Please enter your registered email address, then enter your password, and press the login button.',
    ur: 'براہ کرم اپنا ای میل درج کریں، پھر اپنا پاس ورڈ درج کریں، اور لاگ اِن بٹن دبائیں۔',
    hi: 'कृपया अपना ईमेल पता दर्ज करें, फिर अपना पासवर्ड दर्ज करें, और लॉगिन बटन दबाएँ।',
  },
  register_open: {
    en: 'Please complete the registration form carefully. Passwords remain private and are never read aloud.',
    ur: 'براہ کرم رجسٹریشن فارم درست طریقے سے پُر کریں۔ آپ کا پاس ورڈ مکمل طور پر محفوظ اور خفیہ رہتا ہے۔',
    hi: 'कृपया पंजीकरण फ़ॉर्म ध्यान से भरें। आपका पासवर्ड पूरी तरह सुरक्षित रहता है।',
  },
  login_email: {
    en: 'Please enter your registered email address.',
    ur: 'براہ کرم اپنا ای میل درج کریں۔',
    hi: 'कृपया अपना ईमेल पता दर्ज करें।',
  },
  login_password: {
    en: 'Please enter your password. Your password stays private and will never be spoken aloud.',
    ur: 'براہ کرم اپنا پاس ورڈ درج کریں۔ آپ کا پاس ورڈ کبھی بلند آواز میں نہیں پڑھا جائے گا۔',
    hi: 'कृपया अपना पासवर्ड दर्ज करें। आपका पासवर्ड कभी बोला نہیں जाएगा।',
  },
  login_success: {
    en: 'Your login was successful.',
    ur: 'آپ کامیابی سے لاگ اِن ہوگئے ہیں۔',
    hi: 'आप सफलतापूर्वक लॉगिन हो गए हैं।',
  },
  dashboard_open: {
    en: 'Dashboard is ready. Tap the microphone anytime to ask for sales, stock, bills, or printers.',
    ur: 'ڈیش بورڈ تیار ہے۔ سیل، اسٹاک، بل یا پرنٹر کے لیے کسی بھی وقت مائیکروفون بٹن دبائیں۔',
    hi: 'डैशबोर्ड तैयार है। बिक्री, स्टॉक, बिल या प्रिंटर के लिए कभी भी माइक्रोफ़ोन बटन दबाएँ।',
  },
  pos_open: {
    en: 'Billing screen is open. Add products to prepare your invoice with an automatic QR code.',
    ur: 'بلنگ اسکرین کھل گئی ہے۔ خودکار کیو آر کوڈ والا بل بنانے کے لیے پروڈکٹس شامل کریں۔',
    hi: 'बिलिंग स्क्रीन खुल गई है। स्वतः क्यूआर कोड वाला बिल बनाने के लिए उत्पाद जोड़ें।',
  },
  invoice_created: {
    en: 'Your invoice has been created with a unique verification QR code.',
    ur: 'آپ کا بل منفرد کیو آر کوڈ کے ساتھ بن گیا ہے۔',
    hi: 'आपका बिल यूनिक वेरिफिकेशन क्यूआर कोड के साथ बन गया है।',
  },
  print_bill: {
    en: 'Please select your printer and paper size before printing.',
    ur: 'براہ کرم پرنٹ کرنے سے پہلے اپنا پرنٹر اور پیپر سائز منتخب کریں۔',
    hi: 'कृपया प्रिंट करने से पहले अपना प्रिंटर और पेपर साइज चुनें।',
  },
  connect_printer: {
    en: 'Please select your printer. SpeedX and thermal printers print in black and white.',
    ur: 'براہ کرم اپنا پرنٹر منتخب کریں۔ تھرمل پرنٹرز صرف بلیک اینڈ وائٹ پرنٹ کرتے ہیں۔',
    hi: 'कृपया अपना प्रिंटर चुनें। थर्मल प्रिंटर केवल ब्लैक एंड व्हाइट प्रिंट करते हैं।',
  },
  stock_open: {
    en: 'Inventory screen is open. You can view stock, add products, or upload product photos.',
    ur: 'اسٹاک اسکرین کھل گئی ہے۔ آپ اسٹاک دیکھ سکتے ہیں یا نئی پروڈکٹس شامل کر سکتے ہیں۔',
    hi: 'इन्वेंट्री स्क्रीन खुल गई है। आप स्टॉक देख सकते हैं या नए उत्पाद जोड़ सकते हैं।',
  },
  add_product: {
    en: 'Enter product details and upload clear photos. Images are automatically compressed before upload.',
    ur: 'پروڈکٹ کی تفصیلات اور صاف تصاویر شامل کریں۔ اپ لوڈ سے پہلے تصاویر خودکار طور پر کمپریس ہوتی ہیں۔',
    hi: 'उत्पाद का विवरण और स्पष्ट फ़ोटो जोड़ें। अपलोड से पहले इमेज अपने-आप कंप्रेस होती हैं।',
  },
  new_order: {
    en: 'A new order has arrived.',
    ur: 'آپ کا نیا آرڈر موصول ہوا ہے۔',
    hi: 'आपका नया ऑर्डर प्राप्त हुआ है।',
  },
  payment_received: {
    en: 'Payment has been received.',
    ur: 'ادائیگی موصول ہو گئی ہے۔',
    hi: 'भुगतान प्राप्त हो गया है।',
  },
  upload_files: {
    en: 'Please wait while your media is compressed and uploaded safely.',
    ur: 'براہ کرم انتظار کریں، آپ کی فائل محفوظ طریقے سے کمپریس اور اپ لوڈ ہو رہی ہے۔',
    hi: 'कृपया प्रतीक्षा करें, आपकी फ़ाइल सुरक्षित रूप से कंप्रेस और अपलोड हो रही है।',
  },
  error_alert: {
    en: 'An error occurred. Please check the message shown on screen.',
    ur: 'ایک مسئلہ پیش آیا ہے۔ براہ کرم اسکرین پر موجود پیغام دیکھیں۔',
    hi: 'एक त्रुटि आई है। कृपया स्क्रीन पर दिखाया गया संदेश देखें।',
  },
};

export function loadVoicePreferences(): VoiceGuidancePreferences {
  if (typeof window === 'undefined') return DEFAULT_VOICE_PREFS;
  try {
    const raw = window.localStorage.getItem(PREF_KEY);
    if (!raw) return DEFAULT_VOICE_PREFS;
    const parsed = JSON.parse(raw) as Partial<VoiceGuidancePreferences>;
    const lang: VoiceLangMode =
      parsed.language === 'auto' ||
      parsed.language === 'en' ||
      parsed.language === 'ur' ||
      parsed.language === 'hi'
        ? parsed.language
        : 'ur';
    return {
      enabled: parsed.enabled !== false,
      language: lang,
      voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : '',
      speed: Math.max(0.7, Math.min(1.5, Number(parsed.speed || 1.0))),
      volume: Math.max(0, Math.min(1, parsed.volume !== undefined ? Number(parsed.volume) : 0.9)),
      autoGuide: parsed.autoGuide !== false,
      readNotifications: parsed.readNotifications !== false,
      textGuidanceOnly: Boolean(parsed.textGuidanceOnly),
    };
  } catch {
    return DEFAULT_VOICE_PREFS;
  }
}

export function saveVoicePreferences(prefs: VoiceGuidancePreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota
  }
  if (!prefs.enabled || prefs.textGuidanceOnly) {
    stopAllVoiceActivity();
  }
  for (const listener of prefListeners) {
    try {
      listener(prefs);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeVoicePreferences(listener: PrefListener): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

export function setVoiceEnabled(enabled: boolean): VoiceGuidancePreferences {
  const next = { ...loadVoicePreferences(), enabled };
  saveVoicePreferences(next);
  if (!enabled) {
    stopAllVoiceActivity();
  }
  return next;
}

/**
 * Security guard: detects passwords, OTPs, API keys, bearer tokens, or secret values
 * so they are NEVER spoken aloud or stored by the voice system.
 */
export function isSensitiveSpeechText(text: string): boolean {
  const raw = String(text || '');
  if (!raw.trim()) return true;
  if (/Bearer\s+[A-Za-z0-9\-._~+/]+=*/i.test(raw)) return true;
  if (/AIza[0-9A-Za-z_-]{20,}/.test(raw)) return true;
  if (/sk-[A-Za-z0-9]{16,}/.test(raw)) return true;
  if (/\b(?:otp|pin|cvv)\s*(?:is|:|=)\s*\d{4,8}\b/i.test(raw)) return true;
  if (/\bpassword\s*(?:is|:|=)\s*\S+/i.test(raw)) return true;
  if (/پاس ورڈ\s*(?:ہے|:|=)\s*\S+/i.test(raw)) return true;
  return false;
}

export function redactSensitiveSpeechText(text: string): string {
  return String(text || '')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, '[redacted token]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email address]')
    .replace(/\b\d{6}\b/g, '[verification code]')
    .replace(/\b(password|passcode|pin)\s*[:=]\s*\S+/gi, '$1 [redacted]');
}

export function detectTextLanguage(text: string): ConcreteVoiceLang {
  const sample = String(text || '');
  if (/[\u0600-\u06FF]/.test(sample)) return 'ur';
  if (/[\u0900-\u097F]/.test(sample)) return 'hi';
  return 'en';
}

function bcp47ForLang(lang: ConcreteVoiceLang): string {
  if (lang === 'ur') return 'ur-PK';
  if (lang === 'hi') return 'hi-IN';
  return 'en-US';
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    return window.speechSynthesis.getVoices() || [];
  } catch {
    return [];
  }
}

export function detectVoiceCapabilities(): VoiceCapabilities {
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const sttSupported = isSpeechRecognitionAvailable();
  const mediaDevicesSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
  const voices = ttsSupported ? getAvailableVoices() : [];
  const hasUrduVoice = voices.some((v) => v.lang.toLowerCase().startsWith('ur'));
  const hasHindiVoice = voices.some((v) => v.lang.toLowerCase().startsWith('hi'));
  const hasEnglishVoice = voices.some((v) => v.lang.toLowerCase().startsWith('en'));
  return {
    ttsSupported,
    sttSupported,
    mediaDevicesSupported,
    availableVoicesCount: voices.length,
    hasUrduVoice,
    hasHindiVoice,
    hasEnglishVoice,
  };
}

function pickBestVoice(lang: ConcreteVoiceLang, preferredUri: string): SpeechSynthesisVoice | null {
  const voices = getAvailableVoices();
  if (!voices.length) return null;
  if (preferredUri) {
    const exact = voices.find((v) => v.voiceURI === preferredUri);
    if (exact) return exact;
  }
  const targetPrefix = lang === 'ur' ? 'ur' : lang === 'hi' ? 'hi' : 'en';
  const preferredLocale = lang === 'ur' ? 'ur-pk' : lang === 'hi' ? 'hi-in' : 'en-pk';
  return (
    voices.find((v) => v.lang.toLowerCase() === preferredLocale) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix)) ||
    (lang === 'ur' ? voices.find((v) => v.lang.toLowerCase().startsWith('hi')) : null) ||
    null
  );
}

function enqueueUtterance(
  text: string,
  lang: ConcreteVoiceLang,
  prefs: VoiceGuidancePreferences,
  onResult?: (status: { ok: boolean; error?: string }) => void
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onResult?.({ ok: false, error: 'Speech output is not supported in this browser.' });
    return;
  }
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = bcp47ForLang(lang);
  utter.rate = Math.max(0.7, Math.min(1.5, prefs.speed || 1.0));
  utter.volume = Math.max(0, Math.min(1, prefs.volume !== undefined ? prefs.volume : 0.9));
  const bestVoice = pickBestVoice(lang, prefs.voiceURI);
  if (bestVoice) utter.voice = bestVoice;
  let settled = false;
  utter.onend = () => {
    if (!settled) {
      settled = true;
      onResult?.({ ok: true });
    }
  };
  utter.onerror = (ev) => {
    if (!settled) {
      settled = true;
      onResult?.({ ok: false, error: ev?.error ? `Speaker error: ${ev.error}` : 'Unable to play voice output.' });
    }
  };
  window.speechSynthesis.speak(utter);
}

export function stopSpeakingGuidance(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function stopAllVoiceActivity(): void {
  stopSpeakingGuidance();
  for (const stopFn of Array.from(activeMicStoppers)) {
    try {
      stopFn();
    } catch {
      // ignore
    }
  }
  activeMicStoppers.clear();
}

export function speakGuidance(
  text: string,
  prefs?: VoiceGuidancePreferences,
  options?: { forceLang?: ConcreteVoiceLang; eventKey?: string; cooldownMs?: number }
): void {
  const active = prefs || loadVoicePreferences();
  if (!active.enabled || active.textGuidanceOnly || active.volume <= 0) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const clean = String(text || '').trim();
  if (!clean || isSensitiveSpeechText(clean)) return;

  if (options?.eventKey) {
    const cooldown = options.cooldownMs ?? 12000;
    const prev = eventCooldownMap.get(options.eventKey) || 0;
    if (Date.now() - prev < cooldown) return;
    eventCooldownMap.set(options.eventKey, Date.now());
  }

  const resolvedLang: ConcreteVoiceLang =
    options?.forceLang ||
    (active.language === 'auto' ? detectTextLanguage(clean) : active.language);

  try {
    window.speechSynthesis.cancel();
    enqueueUtterance(redactSensitiveSpeechText(clean), resolvedLang, active);
  } catch {
    // ignore if browser blocks autoplay TTS before user gesture
  }
}

export function speakBilingualGuidance(
  scriptKeyOrEntry: keyof typeof VOICE_SCRIPTS | VoiceScriptEntry,
  options?: { eventKey?: string; cooldownMs?: number; bypassAutoGuide?: boolean; prefs?: VoiceGuidancePreferences }
): void {
  const active = options?.prefs || loadVoicePreferences();
  if (!active.enabled || active.textGuidanceOnly || active.volume <= 0) return;
  if (!options?.bypassAutoGuide && !active.autoGuide) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

  const entry =
    typeof scriptKeyOrEntry === 'string' ? VOICE_SCRIPTS[scriptKeyOrEntry] : scriptKeyOrEntry;
  if (!entry) return;

  const cooldownKey =
    options?.eventKey || (typeof scriptKeyOrEntry === 'string' ? `script:${scriptKeyOrEntry}` : '');
  if (cooldownKey) {
    const cooldown = options?.cooldownMs ?? 15000;
    const last = eventCooldownMap.get(cooldownKey) || 0;
    if (Date.now() - last < cooldown) return;
    eventCooldownMap.set(cooldownKey, Date.now());
  }

  try {
    window.speechSynthesis.cancel();
    if (active.language === 'auto') {
      enqueueUtterance(entry.en, 'en', active);
      enqueueUtterance(entry.ur, 'ur', active);
    } else if (active.language === 'ur') {
      enqueueUtterance(entry.ur, 'ur', active);
    } else if (active.language === 'hi') {
      enqueueUtterance(entry.hi, 'hi', active);
    } else {
      enqueueUtterance(entry.en, 'en', active);
    }
  } catch {
    // ignore browser autoplay restriction until user gesture
  }
}

export function speakVoiceNotification(params: {
  en: string;
  ur?: string;
  id?: string;
  prefs?: VoiceGuidancePreferences;
}): void {
  const active = params.prefs || loadVoicePreferences();
  if (!active.enabled || active.textGuidanceOnly || !active.readNotifications || active.volume <= 0) {
    return;
  }
  const safeEn = String(params.en || '').trim();
  const safeUr = String(params.ur || '').trim();
  if (!safeEn || isSensitiveSpeechText(safeEn) || (safeUr && isSensitiveSpeechText(safeUr))) {
    return;
  }
  if (params.id) {
    const key = `notif:${params.id}`;
    if (eventCooldownMap.has(key)) return;
    eventCooldownMap.set(key, Date.now());
  }
  try {
    window.speechSynthesis.cancel();
    if (active.language === 'ur' && safeUr) {
      enqueueUtterance(redactSensitiveSpeechText(safeUr), 'ur', active);
    } else if (active.language === 'auto' && safeUr) {
      enqueueUtterance(redactSensitiveSpeechText(safeEn), 'en', active);
      enqueueUtterance(redactSensitiveSpeechText(safeUr), 'ur', active);
    } else {
      enqueueUtterance(redactSensitiveSpeechText(safeEn), active.language === 'hi' ? 'hi' : 'en', active);
    }
  } catch {
    // ignore
  }
}

export function testSpeakerOutput(
  prefs: VoiceGuidancePreferences
): Promise<{ ok: boolean; message: string }> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve({
        ok: false,
        message: 'Speech output (Web Speech API) is not supported on this browser or device.',
      });
      return;
    }
    if (prefs.volume <= 0) {
      resolve({ ok: false, message: 'Voice volume is set to 0%. Increase volume before testing.' });
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const targetLang: ConcreteVoiceLang = prefs.language === 'auto' ? 'ur' : prefs.language;
      const sample =
        targetLang === 'ur'
          ? 'مزمل کلیکشن اسپیکر ٹیسٹ کامیاب رہا۔'
          : targetLang === 'hi'
            ? 'मुज़म्मिल कलेक्शन स्पीकर टेस्ट सफल रहा।'
            : 'Muzammil Collection speaker test is working.';
      let done = false;
      const timer = window.setTimeout(() => {
        if (!done) {
          done = true;
          resolve({
            ok: false,
            message:
              'Speaker did not confirm playback within 6 seconds. Check device sound, mute switch, or browser audio permission.',
          });
        }
      }, 6000);
      enqueueUtterance(sample, targetLang, { ...prefs, enabled: true, textGuidanceOnly: false }, (res) => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        if (res.ok) {
          resolve({
            ok: true,
            message: `Speaker playback verified (${bcp47ForLang(targetLang)}).`,
          });
        } else {
          resolve({
            ok: false,
            message: res.error || 'Speaker playback failed. Check device audio settings.',
          });
        }
      });
    } catch (err) {
      resolve({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to start speaker test.',
      });
    }
  });
}

export async function testMicrophoneAccess(): Promise<{ ok: boolean; message: string }> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return {
      ok: false,
      message:
        'Microphone access API is unavailable here (requires HTTPS and a modern browser). You can still type commands manually.',
    };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const trackCount = stream.getAudioTracks().length;
    for (const track of stream.getTracks()) track.stop();
    if (trackCount === 0) {
      return { ok: false, message: 'No audio input device was detected on this device.' };
    }
    const sttOk = isSpeechRecognitionAvailable();
    return {
      ok: true,
      message: sttOk
        ? 'Microphone permission granted and live voice recognition is available.'
        : 'Microphone works, but this browser does not provide built-in speech-to-text recognition. Use Chrome/Edge or type commands.',
    };
  } catch (err) {
    const name = (err as { name?: string })?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        ok: false,
        message:
          'Microphone permission denied. Open browser/site settings → Permissions → Microphone → Allow, then retry.',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return { ok: false, message: 'No microphone hardware found on this device.' };
    }
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Microphone test failed.',
    };
  }
}

export function isSpeechRecognitionAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function startLiveSpeechRecognition(options: {
  language: VoiceLangMode;
  onResult: (transcript: string, isFinal: boolean) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): () => void {
  const w = window as unknown as {
    SpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      continuous: boolean;
      maxAlternatives: number;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
      onerror: ((e: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    };
    webkitSpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      continuous: boolean;
      maxAlternatives: number;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
      onerror: ((e: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    };
  };

  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    options.onError(
      'Live browser speech recognition is not supported on this device. Use Chrome/Edge or type your command below.'
    );
    options.onEnd();
    return () => {};
  }

  const recognition = new Ctor();
  recognition.lang =
    options.language === 'en'
      ? 'en-US'
      : options.language === 'hi'
        ? 'hi-IN'
        : options.language === 'ur'
          ? 'ur-PK'
          : typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('en')
            ? 'en-US'
            : typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('hi')
              ? 'hi-IN'
              : 'ur-PK';
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  const stopFn = () => {
    try {
      recognition.abort();
    } catch {
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    }
    activeMicStoppers.delete(stopFn);
  };
  activeMicStoppers.add(stopFn);

  recognition.onresult = (event) => {
    let combined = '';
    let finalFlag = false;
    for (let i = 0; i < event.results.length; i++) {
      const res = event.results[i];
      if (res?.[0]?.transcript) {
        combined += `${res[0].transcript} `;
      }
      if (res?.isFinal) finalFlag = true;
    }
    const clean = combined.trim();
    if (!isSensitiveSpeechText(clean)) {
      options.onResult(clean, finalFlag);
    } else {
      options.onError('Sensitive credential phrases are blocked from voice processing for your security.');
    }
  };

  recognition.onerror = (event) => {
    const code = event?.error || 'unknown';
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      options.onError(
        'Microphone permission denied. Enable Microphone in browser site settings, then try again.'
      );
    } else if (code === 'no-speech') {
      options.onError('No speech detected. Speak clearly close to your microphone and retry.');
    } else if (code !== 'aborted') {
      options.onError(`Voice recognition stopped (${code}). You can retry or type your request.`);
    }
  };

  recognition.onend = () => {
    activeMicStoppers.delete(stopFn);
    options.onEnd();
  };

  try {
    recognition.start();
  } catch (err) {
    activeMicStoppers.delete(stopFn);
    options.onError(err instanceof Error ? err.message : 'Unable to start microphone.');
    options.onEnd();
  }

  return stopFn;
}

function canRoleAccess(role: AssistantUserRole, allowed: AssistantUserRole[]): boolean {
  return allowed.includes(role);
}

/**
 * Deterministic multilingual (Urdu, English, Hindi, Roman Urdu) voice command interpreter.
 * Enforces role-based authorization and requires confirmation before sensitive actions.
 */
export function interpretVoiceCommand(
  rawText: string,
  role: AssistantUserRole
): VoiceCommandInterpretation {
  const text = String(rawText || '').trim().toLowerCase();
  if (!text) {
    return {
      matched: false,
      intent: 'unknown',
      authorized: true,
      requiresConfirmation: false,
      responseEn: 'Please speak or type a command.',
      responseUr: 'براہ کرم کوئی حکم بولیں یا لکھیں۔',
      responseHi: 'कृपया कोई कमांड बोलें या लिखें।',
    };
  }

  // Never process password-like input
  if (isSensitiveSpeechText(rawText) || /my password|میرا پاس ورڈ|मेरा पासवर्ड/.test(text)) {
    return {
      matched: true,
      intent: 'unknown',
      authorized: true,
      requiresConfirmation: false,
      responseEn:
        'For your security, never speak or share passwords aloud. Type your password directly inside the private login field.',
      responseUr:
        'حفاظت کے لیے اپنا پاس ورڈ کبھی بول کر نہ بتائیں۔ پاس ورڈ ہمیشہ نجی خانے میں ٹائپ کریں۔',
      responseHi:
        'सुरक्षा के लिए अपना पासवर्ड कभी बोलकर साझा न करें। पासवर्ड निजी फ़ील्ड में टाइप करें।',
    };
  }

  // Stop voice command (allowed for everyone)
  if (
    /voice off|stop speaking|be quiet|mute|turn off voice|آواز بند|بند کرو|چپ|خاموش|आवाज़ बंद|चुप/.test(text)
  ) {
    return {
      matched: true,
      intent: 'stop_voice',
      authorized: true,
      requiresConfirmation: false,
      responseEn: 'Voice output is now turned OFF. Written guidance remains available.',
      responseUr: 'آواز بند کر دی گئی ہے۔ تحریری رہنمائی بدستور موجود رہے گی۔',
      responseHi: 'आवाज़ बंद कर दी गई है। लिखित गाइडेंस उपलब्ध रहेगी।',
    };
  }

  // Sensitive actions — ALWAYS require explicit confirmation
  if (/cancel order|آرڈر کینسل|آرڈر منسوخ|ऑर्डर रद्द|delete order/.test(text)) {
    const allowed = canRoleAccess(role, ['owner', 'admin', 'super_admin', 'customer']);
    return {
      matched: true,
      intent: 'cancel_order',
      targetPage: role === 'customer' ? 'my-orders' : 'seller-orders',
      authorized: allowed,
      requiresConfirmation: allowed,
      confirmActionLabel: 'Open Orders Screen to Review Cancellation',
      responseEn: allowed
        ? 'Cancelling an order is an important action. Please confirm before I open the orders screen for your review.'
        : 'You do not have permission to cancel orders.',
      responseUr: allowed
        ? 'آرڈر منسوخ کرنا ایک اہم عمل ہے۔ آگے بڑھنے سے پہلے براہ کرم تصدیق کریں۔'
        : 'آپ کو آرڈر منسوخ کرنے کی اجازت نہیں ہے۔',
      responseHi: allowed
        ? 'ऑर्डर रद्द करना एक महत्वपूर्ण कार्य है। कृपया आगे बढ़ने से पहले पुष्टि करें।'
        : 'आपको ऑर्डर रद्द करने की अनुमति नहीं है।',
    };
  }

  if (/finalize bill|confirm bill|complete bill|بل فائنل|बिल फाइनल/.test(text)) {
    const allowed = canRoleAccess(role, ['owner', 'employee', 'admin', 'super_admin']);
    return {
      matched: true,
      intent: 'finalize_bill',
      targetPage: 'sales',
      authorized: allowed,
      requiresConfirmation: allowed,
      confirmActionLabel: 'Open Billing Screen to Confirm Final Bill',
      responseEn: allowed
        ? 'Finalizing a bill updates stock and financial records. Please confirm before proceeding to the billing screen.'
        : 'Your account role does not have permission to finalize bills.',
      responseUr: allowed
        ? 'بل فائنل کرنے سے اسٹاک اور مالی ریکارڈ اپ ڈیٹ ہوتا ہے۔ آگے بڑھنے سے پہلے براہ کرم تصدیق کریں۔'
        : 'آپ کے اکاؤنٹ کو بل فائنل کرنے کی اجازت نہیں ہے۔',
      responseHi: allowed
        ? 'बिल फ़ाइनल करने से स्टॉक और वित्तीय रिकॉर्ड अपडेट होते हैं। कृपया पहले पुष्टि करें।'
        : 'आपके खाते को बिल फ़ाइनल करने की अनुमति नहीं है।',
    };
  }

  if (/change payment|edit payment|delete bill|پیمنٹ تبدیل|بل ڈیلیٹ|भुगतान बदलें|बिल हटाएँ/.test(text)) {
    const allowed = canRoleAccess(role, ['owner', 'super_admin']);
    return {
      matched: true,
      intent: 'financial_change',
      targetPage: 'invoices',
      authorized: allowed,
      requiresConfirmation: allowed,
      confirmActionLabel: 'Open Invoices for Owner Review',
      responseEn: allowed
        ? 'Changing financial records requires explicit confirmation. Confirm to open invoices for careful review.'
        : 'Only the Shop Owner or Super Admin can modify financial records.',
      responseUr: allowed
        ? 'مالی ریکارڈ تبدیل کرنے کے لیے تصدیق ضروری ہے۔ جائزہ لینے کے لیے انوائسز کھولنے کی تصدیق کریں۔'
        : 'صرف دکان کا مالک یا سپر ایڈمن مالی ریکارڈ تبدیل کر سکتا ہے۔',
      responseHi: allowed
        ? 'वित्तीय रिकॉर्ड बदलने के लिए पुष्टि आवश्यक है। समीक्षा के लिए इनवॉइस खोलने की पुष्टि करें।'
        : 'केवल शॉप ओनर या सुपर एडमिन वित्तीय रिकॉर्ड बदल सकते हैं।',
    };
  }

  // Create invoice / bill
  if (/create bill|new bill|make invoice|create invoice|bill bana|میرا بل|بل بنا|نیا بل|انوائس|बिल बना|नया बिल/.test(text)) {
    const allowed = canRoleAccess(role, ['owner', 'employee', 'admin', 'super_admin']);
    return {
      matched: true,
      intent: 'create_bill',
      targetPage: 'sales',
      authorized: allowed,
      requiresConfirmation: false,
      responseEn: allowed
        ? 'Opening the billing screen so you can create an invoice with an automatic QR code.'
        : 'Invoice creation is only available to authorized shop owners and employees.',
      responseUr: allowed
        ? 'بلنگ اسکرین کھولی جا رہی ہے تاکہ آپ خودکار کیو آر کوڈ والا بل بنا سکیں۔'
        : 'بل بنانے کی سہولت صرف دکان کے مالک اور مجاز ملازمین کے لیے ہے۔',
      responseHi: allowed
        ? 'बिलिंग स्क्रीन खोली जा रही है ताकि आप क्यूआर कोड वाला बिल बना सकें।'
        : 'बिल बनाने की सुविधा केवल अधिकृत शॉप ओनर और कर्मचारियों के लिए है।',
    };
  }

  // Connect printer / SpeedX
  if (/printer|speedx|bluetooth|usb print|پرنٹر|اسپیڈ ایکس|प्रिंटर|बِل प्रिंट/.test(text)) {
    const allowed = canRoleAccess(role, ['owner', 'employee', 'admin', 'super_admin']);
    return {
      matched: true,
      intent: 'connect_printer',
      targetPage: role === 'owner' || role === 'super_admin' ? 'employees' : 'invoices',
      authorized: allowed,
      requiresConfirmation: false,
      responseEn: allowed
        ? 'Opening printer tools. Select SpeedX, Bluetooth BLE, USB, or Android System Print. Thermal receipt printers support black and white only.'
        : 'Printer connection controls are only available to shop staff and owners.',
      responseUr: allowed
        ? 'پرنٹر ٹولز کھولے جا رہے ہیں۔ اسپیڈ ایکس، بلیوٹوتھ، یو ایس بی یا اینڈرائیڈ پرنٹ منتخب کریں۔ تھرمل پرنٹرز صرف بلیک اینڈ وائٹ پرنٹ کرتے ہیں۔'
        : 'پرنٹر کنیکٹ کرنے کی سہولت صرف دکان کے عملے اور مالک کے لیے ہے۔',
      responseHi: allowed
        ? 'प्रिंटर टूल खोले जा रहे हैं। स्पीडएक्स, ब्लूटूथ, यूएसबी या एंड्रॉइड प्रिंट चुनें।'
        : 'प्रिंटर कनेक्ट करने की सुविधा केवल दुकान के स्टाफ़ और मालिक के लिए है।',
    };
  }

  // Sales report / today sales
  if (/sales report|today.*sale|total sale|کتنی سیل|آج کی سیل|سیل رپورٹ|आज की बिक्री|बिक्री रिपोर्ट/.test(text)) {
    const allowed = canRoleAccess(role, ['owner', 'admin', 'super_admin']);
    return {
      matched: true,
      intent: 'sales_report',
      targetPage: 'reports',
      authorized: allowed,
      requiresConfirmation: false,
      responseEn: allowed
        ? 'Opening your sales and reports dashboard so you can check verified daily and monthly totals.'
        : 'Sales reports are restricted to Shop Owners and Admins.',
      responseUr: allowed
        ? 'آپ کی سیل اور رپورٹ اسکرین کھولی جا رہی ہے تاکہ آپ روزانہ اور ماہانہ سیل دیکھ سکیں۔'
        : 'سیل رپورٹس صرف دکان کے مالک اور ایڈمن کے لیے ہیں۔',
      responseHi: allowed
        ? 'आपकी बिक्री और रिपोर्ट स्क्रीन खोली जा रही है।'
        : 'बिक्री रिपोर्ट केवल शॉप ओनर और एडमिन के लिए उपलब्ध हैं।',
    };
  }

  // Stock / inventory
  if (/stock|inventory|product|اسٹاک|پروڈکٹ|مال دکھا|स्टॉक|इन्वेंट्री/.test(text)) {
    const allowed = canRoleAccess(role, ['owner', 'employee', 'admin', 'super_admin']);
    return {
      matched: true,
      intent: 'stock_view',
      targetPage: allowed ? 'stock' : 'marketplace',
      authorized: true,
      requiresConfirmation: false,
      responseEn: allowed
        ? 'Opening your stock and inventory screen.'
        : 'Opening the marketplace where you can browse available products.',
      responseUr: allowed
        ? 'آپ کی اسٹاک اور انوینٹری اسکرین کھولی جا رہی ہے۔'
        : 'مارکیٹ پلیس کھولا جا رہا ہے جہاں آپ دستیاب مصنوعات دیکھ سکتے ہیں۔',
      responseHi: allowed
        ? 'आपकी स्टॉक और इन्वेंट्री स्क्रीन खोली जा रही है।'
        : 'मार्केटप्लेस खोला जा रहा है जहाँ आप उपलब्ध उत्पाद देख सकते हैं।',
    };
  }

  // Orders
  if (/order|آرڈر|ऑर्डर/.test(text)) {
    const page = role === 'customer' ? 'my-orders' : 'seller-orders';
    return {
      matched: true,
      intent: 'orders_view',
      targetPage: page,
      authorized: role !== 'guest',
      requiresConfirmation: false,
      responseEn:
        role === 'guest'
          ? 'Please sign in to view orders.'
          : role === 'customer'
            ? 'Opening your orders page.'
            : 'Opening incoming shop orders.',
      responseUr:
        role === 'guest'
          ? 'آرڈرز دیکھنے کے لیے براہ کرم لاگ اِن کریں۔'
          : role === 'customer'
            ? 'آپ کے آرڈرز کا صفحہ کھولا جا رہا ہے۔'
            : 'دکان کے موصولہ آرڈرز کھولے جا رہے ہیں۔',
      responseHi:
        role === 'guest'
          ? 'ऑर्डर देखने के लिए कृपया लॉगिन करें।'
          : 'ऑर्डर पेज खोला जा रहा है।',
    };
  }

  // Complaints
  if (/complaint|شکایت|शिकायत/.test(text)) {
    return {
      matched: true,
      intent: 'complaints_view',
      targetPage: 'complaints',
      authorized: role !== 'guest',
      requiresConfirmation: false,
      responseEn: role === 'guest' ? 'Please sign in to submit or review complaints.' : 'Opening the complaints center.',
      responseUr: role === 'guest' ? 'شکایت درج کرنے کے لیے براہ کرم لاگ اِن کریں۔' : 'شکایات کا صفحہ کھولا جا رہا ہے۔',
      responseHi: role === 'guest' ? 'शिकायत दर्ज करने के लिए कृपया लॉगिन करें।' : 'शिकायत केंद्र खोला जा रहा है।',
    };
  }

  // Notifications
  if (/notification|alert|نوٹیفکیشن|اطلاع|सूचना/.test(text)) {
    return {
      matched: true,
      intent: 'notifications_view',
      targetPage: 'notifications',
      authorized: role !== 'guest',
      requiresConfirmation: false,
      responseEn: role === 'guest' ? 'Please sign in to view notifications.' : 'Opening your bilingual notification history.',
      responseUr: role === 'guest' ? 'نوٹیفکیشن دیکھنے کے لیے براہ کرم لاگ اِن کریں۔' : 'آپ کے دو زبانی نوٹیفکیشن کھولے جا رہے ہیں۔',
      responseHi: role === 'guest' ? 'सूचनाएँ देखने के लिए कृपया लॉगिन करें।' : 'आपकी सूचनाएँ खोली जा रही हैं।',
    };
  }

  // QR Verification help
  if (/qr|verify invoice|کیو آر|تصدیق|क्यूआर|सत्यापन/.test(text)) {
    return {
      matched: true,
      intent: 'qr_verify_help',
      authorized: true,
      requiresConfirmation: false,
      responseEn:
        'Every finalized invoice automatically includes a unique verification QR code placed above the official Muzammil Collection footer across 58mm, 80mm, A5, A4, A3, A2, A1, and A0 formats.',
      responseUr:
        'ہر مکمل شدہ بل پر خودکار منفرد کیو آر کوڈ مزمل کلیکشن کے لوگو اور نام کے اوپر موجود ہوتا ہے، جسے اسکین کرکے بل کی درستگی چیک کی جا سکتی ہے۔',
      responseHi:
        'हर फ़ाइनल बिल पर आधिकारिक मुज़म्मिल कलेक्शन फ़ुटर के ऊपर यूनिक वेरिफिकेशन क्यूआर कोड स्वतः जुड़ता है।',
    };
  }

  // Super Admin shortcuts
  if (/super admin|storage|سپر ایڈمن|اسٹوریج|स्टोरेज/.test(text)) {
    const allowed = role === 'super_admin';
    return {
      matched: true,
      intent: /storage|اسٹوریج|स्टोरेज/.test(text) ? 'super_admin_storage' : 'super_admin_dashboard',
      targetPage: 'super-admin',
      authorized: allowed,
      requiresConfirmation: false,
      responseEn: allowed
        ? 'Opening the Super Admin console.'
        : 'Super Admin controls are strictly restricted to the authorized Super Admin account.',
      responseUr: allowed
        ? 'سپر ایڈمن کنسول کھولا جا رہا ہے۔'
        : 'سپر ایڈمن کنٹرولز صرف مجاز سپر ایڈمن کے لیے ہیں۔',
      responseHi: allowed
        ? 'सुपर एडमिन कंसोल खोला जा रहा है।'
        : 'सुपर एडमिन सुविधा केवल अधिकृत खाते के लिए है।',
    };
  }

  return {
    matched: false,
    intent: 'unknown',
    authorized: true,
    requiresConfirmation: false,
    responseEn:
      'I heard you. Try saying: "Create invoice", "Show my sales report", "Show stock", "Connect printer", or "QR code help".',
    responseUr:
      'میں نے آپ کی بات سنی۔ آپ کہہ سکتے ہیں: "میرا بل بنا دیں"، "آج میری کتنی سیل ہوئی ہے"، "میرا اسٹاک دکھائیں"، یا "میرا پرنٹر کنیکٹ کریں"۔',
    responseHi:
      'मैंने आपकी बात सुनी। आप कह सकते हैं: "नया बिल बनाएँ", "मेरा स्टॉक दिखाएँ", या "प्रिंटर कनेक्ट करें"।',
  };
}
