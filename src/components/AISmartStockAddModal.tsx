import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
  Upload,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CLOTHING_CATEGORIES } from '../lib/clothingCatalog';
import { auth } from '../lib/firebase';
import { upsertProductInShop } from '../lib/firebaseStoreOps';
import {
  compressImageFileToDataUrl,
  extractVideoKeyframes,
  logMediaAuditEvent,
  readFileAsDataUrl,
  uploadMediaWithProgress,
} from '../lib/mediaUpload';
import {
  MediaCompressionError,
  compressImageAdaptive,
  revokeCompressionPreview,
} from '../lib/mediaCompression';
import {
  isSpeechRecognitionAvailable,
  loadVoicePreferences,
  saveVoicePreferences,
  speakGuidance,
  startLiveSpeechRecognition,
  stopSpeakingGuidance,
  type VoiceGuidancePreferences,
} from '../lib/voiceAssistant';
import {
  BUSINESS_SHOP_CATEGORIES,
  parseUniversalVoiceStockText,
} from '../lib/universalInventory';
import type { MarketplaceMediaPhoto, User } from '../types';

interface AISmartStockAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User;
  onSaved: (productId: string, productName: string) => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

const UNIT_OPTIONS = [
  'Piece',
  'Suit',
  'Pair',
  'Kilogram (kg)',
  'Gram (g)',
  'Liter (L)',
  'Milliliter (ml)',
  'Bottle',
  'Packet',
  'Box',
  'Carton',
  'Dozen',
  'Meter',
  'Shirt',
  'Trouser',
  'Pack',
  'Custom',
];

const GUIDANCE_PROMPTS = {
  en: {
    welcome: 'Choose Photo AI, Video AI, or Speak in Urdu, Hindi, or English to add clothing stock.',
    photoDone: 'Clothing details recognized. Please enter how many items are available.',
    videoDone: 'Video items detected. Review any item and enter available stock quantity.',
    voiceReady: 'Listening now. Speak the clothing name, color, size, price, and quantity.',
    saved: 'Stock item saved cleanly to inventory and marketplace.',
  },
  ur: {
    welcome: 'اسٹاک شامل کرنے کے لیے فوٹو، ویڈیو یا آواز کا انتخاب کریں۔',
    photoDone: 'کپڑے کی تفصیلات تیار ہیں۔ براہ کرم دستیاب تعداد درج کریں۔',
    videoDone: 'ویڈیو سے کپڑوں کی فہرست بن گئی ہے۔ ہر آئٹم کی تعداد درج کریں۔',
    voiceReady: 'اب بولیں: کپڑے کا نام، رنگ، سائز، قیمت اور تعداد بتائیں۔',
    saved: 'نیا اسٹاک کامیابی سے محفوظ ہو گیا ہے۔',
  },
  hi: {
    welcome: 'स्टॉक जोड़ने के लिए फ़ोटो, वीडियो या आवाज़ चुनें।',
    photoDone: 'कपड़े का विवरण तैयार है। कृपया उपलब्ध मात्रा दर्ज करें।',
    videoDone: 'वीडियो से कपड़े मिल गए हैं। हर आइटम की मात्रा दर्ज करें।',
    voiceReady: 'अब बोलें: कपड़े का नाम, रंग, साइज़, कीमत और मात्रा बताएं।',
    saved: 'नया स्टॉक सफलतापूर्वक सेव हो गया है।',
  },
} as const;

const CATEGORY_NAMES = Array.from(
  new Set([
    ...CLOTHING_CATEGORIES.map((c) => c.name),
    ...BUSINESS_SHOP_CATEGORIES.flatMap((b) => [b.nameEn, ...b.subcategories]),
  ])
);

export const AISmartStockAddModal: React.FC<AISmartStockAddModalProps> = ({
  isOpen,
  onClose,
  user,
  onSaved,
  onNotify,
}) => {
  const [channel, setChannel] = useState<'photo' | 'video' | 'voice'>('voice');
  const [mode, setMode] = useState<'simple' | 'advanced'>('simple');
  const [voicePrefs, setVoicePrefs] = useState<VoiceGuidancePreferences>(() => loadVoicePreferences());

  // Core editable form (quantity is NEVER auto-guessed from image/video)
  const [name, setName] = useState('');
  const [urduName, setUrduName] = useState('');
  const [category, setCategory] = useState<string>(CATEGORY_NAMES[0] || 'Ladies Suits');
  const [color, setColor] = useState('');
  const [size, setSize] = useState('M');
  const [fabric, setFabric] = useState('');
  const [design, setDesign] = useState('');
  const [brandName, setBrandName] = useState('');
  const [description, setDescription] = useState('');
  const [unit, setUnit] = useState('Piece');
  const [customUnit, setCustomUnit] = useState('');
  const [quantity, setQuantity] = useState<string>('');
  const [minStockLevel, setMinStockLevel] = useState<string>('5');
  const [purchasePrice, setPurchasePrice] = useState<string>('');
  const [sellingPrice, setSellingPrice] = useState<string>('');
  const [businessType, setBusinessType] = useState<string>('clothing');
  const [uncertainFields, setUncertainFields] = useState<string[]>([]);
  const [skuCode, setSkuCode] = useState('');
  const [attachedPhotos, setAttachedPhotos] = useState<MarketplaceMediaPhoto[]>([]);

  // Video multi-item review queue
  const [detectedVideoItems, setDetectedVideoItems] = useState<
    Array<{
      name: string;
      category?: string;
      color?: string;
      fabric?: string;
      design?: string;
      size?: string;
      description?: string;
    }>
  >([]);

  // Voice recording & transcript
  const [transcript, setTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const stopListenRef = useRef<(() => void) | null>(null);

  const [aiBusy, setAiBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [quantityPromptActive, setQuantityPromptActive] = useState(false);

  const cameraPhotoRef = useRef<HTMLInputElement | null>(null);
  const galleryPhotoRef = useRef<HTMLInputElement | null>(null);
  const cameraVideoRef = useRef<HTMLInputElement | null>(null);
  const galleryVideoRef = useRef<HTMLInputElement | null>(null);
  const audioUploadRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      stopSpeakingGuidance();
      stopListenRef.current?.();
      setListening(false);
      return;
    }
    const p = GUIDANCE_PROMPTS[voicePrefs.language === 'auto' ? 'en' : voicePrefs.language] || GUIDANCE_PROMPTS.en;
    speakGuidance(p.welcome, voicePrefs);
  }, [isOpen]);

  if (!isOpen) return null;

  const updateVoicePrefs = (patch: Partial<VoiceGuidancePreferences>) => {
    const next = { ...voicePrefs, ...patch };
    setVoicePrefs(next);
    saveVoicePreferences(next);
    if (!next.enabled) stopSpeakingGuidance();
  };

  const handlePhotoAnalyze = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg('');
    setAiBusy(true);
    try {
      const uploadAll = Promise.all(
        Array.from(files).slice(0, 5).map(async (f, i) => {
          const comp = await compressImageAdaptive(f);
          try {
            const safeBase = f.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'photo';
            const res = await uploadMediaWithProgress({
              fileOrBlob: comp.compressedBlob,
              contentType: comp.mimeType,
              storagePath: `shops/${user.shopId}/products/smart_${Date.now()}_${i}_${safeBase}.${comp.extension}`,
              fallbackCompressedDataUrl: comp.dataUrl || undefined,
            });
            return {
              id: `ph_${Date.now()}_${i}`,
              url: res.url,
              thumbnailUrl: comp.thumbnailDataUrl || undefined,
              sizeBytes: comp.compressedBytes,
              isCover: i === 0 && attachedPhotos.length === 0,
              isPublic: true,
              order: attachedPhotos.length + i,
              createdAtUtc: new Date().toISOString(),
            } as MarketplaceMediaPhoto;
          } finally {
            revokeCompressionPreview(comp);
          }
        })
      );

      const uploadedPhotos = await uploadAll;
      setAttachedPhotos((prev) => [...prev, ...uploadedPhotos]);
      setQuantityPromptActive(true);
      onNotify?.('تصاویر کامیابی سے کمپریس اور اپ لوڈ ہو گئیں۔ اب پروڈکٹ کی تفصیل درج کریں۔');
    } catch (err) {
      setErrorMsg(
        err instanceof MediaCompressionError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'تصویر اپ لوڈ ناکام ہو گئی۔ آپ کی اصل فائل محفوظ ہے، دوبارہ کوشش کریں۔'
      );
    } finally {
      setAiBusy(false);
    }
  };

  const handleVideoAnalyze = async (file?: File | null) => {
    if (!file) return;
    setErrorMsg('AI clothing video/outfit analysis is disabled by platform policy. Use manual media upload or Voice-to-Text entry.');
    setAiBusy(false);
  };

  const handleParseVoiceTextOrAudio = async (spokenText: string, audioDataUrl?: string) => {
    if (!spokenText.trim() && !audioDataUrl) return;
    setErrorMsg('');
    setAiBusy(true);
    try {
      // Zero-cost deterministic Urdu/English universal parser first (never guesses missing numbers)
      const localParsed = spokenText.trim()
        ? parseUniversalVoiceStockText(spokenText)
        : null;

      let remoteParsed: Record<string, unknown> | null = null;
      try {
        const token = await auth.currentUser?.getIdToken().catch(() => '');
        const res = await fetch('/api/ai/parse-voice-stock', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            transcript: spokenText,
            audioBase64: audioDataUrl,
            language: voicePrefs.language,
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          parsed?: Record<string, unknown>;
          error?: string;
        };
        if (res.ok && json.ok && json.parsed) {
          remoteParsed = json.parsed;
        }
      } catch {
        // Offline / server unavailable -> rely cleanly on deterministic local parser
      }

      if (!remoteParsed && !localParsed) {
        throw new Error('Unable to parse voice input. Please type or speak again.');
      }

      const p = remoteParsed || {};
      if (p.heardTranscript && !spokenText) setTranscript(String(p.heardTranscript));

      const nextName = String(p.name || localParsed?.name || '');
      if (nextName) setName(nextName);
      if (localParsed?.businessType) setBusinessType(localParsed.businessType);
      const nextCat = String(p.category || localParsed?.category || '');
      if (nextCat) setCategory(nextCat);
      if (p.color || localParsed?.color) setColor(String(p.color || localParsed?.color));
      if (p.fabric) setFabric(String(p.fabric));
      if (p.size || localParsed?.size) setSize(String(p.size || localParsed?.size));
      if (p.design) setDesign(String(p.design));
      if (localParsed?.brand) setBrandName(localParsed.brand);
      if (p.unit || localParsed?.unit) setUnit(String(p.unit || localParsed?.unit));

      const resolvedQty =
        typeof p.quantity === 'number' && p.quantity > 0
          ? p.quantity
          : localParsed?.quantity ?? null;
      if (resolvedQty !== null && resolvedQty > 0) {
        setQuantity(String(resolvedQty));
        setQuantityPromptActive(false);
      } else {
        setQuantity('');
        setQuantityPromptActive(true);
      }

      const resolvedSelling =
        typeof p.sellingPrice === 'number' && p.sellingPrice > 0
          ? p.sellingPrice
          : localParsed?.sellingPrice ?? null;
      if (resolvedSelling !== null && resolvedSelling > 0) {
        setSellingPrice(String(resolvedSelling));
      } else {
        setSellingPrice('');
      }

      const resolvedPurchase =
        typeof p.purchasePrice === 'number' && p.purchasePrice > 0
          ? p.purchasePrice
          : localParsed?.purchasePrice ?? null;
      if (resolvedPurchase !== null && resolvedPurchase > 0) {
        setPurchasePrice(String(resolvedPurchase));
      } else {
        setPurchasePrice('');
      }

      const missing: string[] = [];
      if (!nextName) missing.push('Product Name');
      if (resolvedQty === null) missing.push('Quantity');
      if (resolvedPurchase === null) missing.push('Purchase Price');
      if (resolvedSelling === null) missing.push('Selling Price');
      setUncertainFields(missing);

      if (p.spokenConfirmationEn || p.spokenConfirmationUr) {
        const spokenReply =
          voicePrefs.language === 'ur' && p.spokenConfirmationUr
            ? String(p.spokenConfirmationUr)
            : String(p.spokenConfirmationEn || p.spokenConfirmationUr || '');
        if (spokenReply) speakGuidance(spokenReply, voicePrefs);
      } else if (localParsed) {
        speakGuidance(
          missing.length > 0
            ? 'تفصیلات شامل کر دی گئیں۔ براہ کرم خالی خانے خود پر کر کے تصدیق کریں۔'
            : 'تفصیلات تیار ہیں۔ محفوظ کرنے سے پہلے چیک کر کے تصدیق کریں۔',
          voicePrefs
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to parse spoken stock entry.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleToggleMic = () => {
    if (listening) {
      stopListenRef.current?.();
      setListening(false);
      return;
    }
    const prompts = GUIDANCE_PROMPTS[voicePrefs.language === 'auto' ? 'en' : voicePrefs.language] || GUIDANCE_PROMPTS.en;
    speakGuidance(prompts.voiceReady, voicePrefs);
    setListening(true);
    setErrorMsg('');

    stopListenRef.current = startLiveSpeechRecognition({
      language: voicePrefs.language,
      onResult: (text, isFinal) => {
        setTranscript(text);
        if (isFinal) {
          setListening(false);
          void handleParseVoiceTextOrAudio(text);
        }
      },
      onError: (msg) => {
        setListening(false);
        setErrorMsg(msg);
      },
      onEnd: () => setListening(false),
    });
  };

  const handleSaveStock = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericQty = Number(quantity);
    if (!name.trim()) {
      setErrorMsg('Please enter or recognize a clothing item name.');
      return;
    }
    if (quantity === '' || Number.isNaN(numericQty) || numericQty < 0) {
      setErrorMsg('Please type HOW MANY ITEMS ARE AVAILABLE (valid quantity >= 0).');
      setQuantityPromptActive(true);
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const resolvedUnit = unit === 'Custom' ? customUnit.trim() || 'Piece' : unit;
      const coverUrl =
        attachedPhotos.find((p) => p.isCover)?.url || attachedPhotos[0]?.url || '';

      const productId = await upsertProductInShop(user.shopId, user, {
        name: name.trim(),
        urdu_name: urduName.trim() || undefined,
        category: category.trim() || 'Unstitched',
        material: fabric.trim(),
        brand_name: brandName.trim(),
        color: color.trim(),
        size: size.trim(),
        design: design.trim(),
        unit: resolvedUnit,
        description: description.trim(),
        quantity: Math.floor(numericQty),
        min_stock_level: Math.max(0, Number(minStockLevel) || 5),
        purchase_price: Math.max(0, Number(purchasePrice) || 0),
        regular_selling_price: Math.max(0, Number(sellingPrice) || 0),
        discount_type: 'none',
        discount_amount: 0,
        product_code: skuCode.trim() || undefined,
        image_url: coverUrl,
        photos: attachedPhotos,
        marketplace_listed: true,
        adjustment_note: `Added via Smart Stock (${channel.toUpperCase()})`,
        universal_fields: {
          business_type: businessType,
        },
      });

      if (attachedPhotos.length > 0) {
        await logMediaAuditEvent(user.shopId, user, {
          productId,
          productName: name.trim(),
          action: 'photo_added',
          mediaType: 'photo',
          summary: `Smart Stock AI saved ${attachedPhotos.length} photo(s)`,
        });
      }

      const prompts = GUIDANCE_PROMPTS[voicePrefs.language === 'auto' ? 'en' : voicePrefs.language] || GUIDANCE_PROMPTS.en;
      speakGuidance(prompts.saved, voicePrefs);
      onNotify?.(`Added "${name}" (${numericQty} ${resolvedUnit}) cleanly!`, 'success');
      onSaved(productId, name.trim());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save stock item.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overflow-y-auto p-3 sm:p-6 flex items-start justify-center">
      <div className="bg-white text-[#10182D] border border-slate-200 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden my-3">
        {/* Header */}
        <div className="bg-[#10182D] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#D6AF37]/20 text-[#D6AF37]">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-[#F5D77F]">
                AI SMART STOCK ADD
              </h2>
              <p className="text-[11px] text-slate-300">
                Add clothing by Photo, Video, or Voice (Urdu / Hindi / English)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Simple vs Advanced toggle */}
            <div className="flex bg-white/10 rounded-lg p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode('simple')}
                className={`px-2.5 py-1 rounded-md font-bold ${
                  mode === 'simple' ? 'bg-[#D6AF37] text-black' : 'text-slate-200'
                }`}
              >
                Simple Mode
              </button>
              <button
                type="button"
                onClick={() => setMode('advanced')}
                className={`px-2.5 py-1 rounded-md font-bold ${
                  mode === 'advanced' ? 'bg-[#D6AF37] text-black' : 'text-slate-200'
                }`}
              >
                Advanced
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Bilingual Voice Guidance Bar */}
        <div className="bg-slate-100 border-b border-slate-200 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => updateVoicePrefs({ enabled: !voicePrefs.enabled })}
              className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 ${
                voicePrefs.enabled
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-300 text-slate-700'
              }`}
            >
              {voicePrefs.enabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              Voice Guide: {voicePrefs.enabled ? 'ON' : 'OFF'}
            </button>
            <select
              value={voicePrefs.language}
              onChange={(e) => updateVoicePrefs({ language: e.target.value as 'en' | 'ur' | 'hi' })}
              className="bg-white border border-slate-300 rounded-lg px-2 py-1 font-semibold"
            >
              <option value="en">English</option>
              <option value="ur">اردو (Urdu)</option>
              <option value="hi">हिन्दी (Hindi)</option>
            </select>
            <select
              value={voicePrefs.speed}
              onChange={(e) => updateVoicePrefs({ speed: Number(e.target.value) as 0.85 | 1 | 1.2 })}
              className="bg-white border border-slate-300 rounded-lg px-2 py-1 font-semibold"
            >
              <option value={0.85}>Slow</option>
              <option value={1}>Normal</option>
              <option value={1.2}>Fast</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => {
              const prompts = GUIDANCE_PROMPTS[voicePrefs.language === 'auto' ? 'en' : voicePrefs.language] || GUIDANCE_PROMPTS.en;
              speakGuidance(quantityPromptActive ? prompts.photoDone : prompts.welcome, {
                ...voicePrefs,
                enabled: true,
              });
            }}
            className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 font-semibold flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" /> Repeat Guidance
          </button>
        </div>

        <form onSubmit={handleSaveStock} className="p-5 space-y-4">
          {/* AI Channel Selector */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setChannel('photo')}
              className={`py-2.5 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 ${
                channel === 'photo'
                  ? 'bg-[#10182D] text-[#D6AF37] border-[#10182D]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Camera className="w-4 h-4" /> Photo AI
            </button>
            <button
              type="button"
              onClick={() => setChannel('video')}
              className={`py-2.5 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 ${
                channel === 'video'
                  ? 'bg-[#10182D] text-[#D6AF37] border-[#10182D]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Video className="w-4 h-4" /> Video AI
            </button>
            <button
              type="button"
              onClick={() => setChannel('voice')}
              className={`py-2.5 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 ${
                channel === 'voice'
                  ? 'bg-[#10182D] text-[#D6AF37] border-[#10182D]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Mic className="w-4 h-4" /> Voice AI
            </button>
          </div>

          {/* PHOTO AI PANEL */}
          {channel === 'photo' && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => cameraPhotoRef.current?.click()}
                  className="px-4 py-2.5 rounded-xl bg-[#D6AF37] text-black font-extrabold text-xs flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4" /> Capture Clothing Photo
                </button>
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => galleryPhotoRef.current?.click()}
                  className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 font-bold text-xs flex items-center gap-1.5"
                >
                  <ImagePlus className="w-4 h-4" /> Upload from Gallery
                </button>
                {aiBusy && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#A8821A]">
                    <Loader2 className="w-4 h-4 animate-spin" /> Identifying clothing item...
                  </span>
                )}
              </div>

              <input
                ref={cameraPhotoRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handlePhotoAnalyze(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={galleryPhotoRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handlePhotoAnalyze(e.target.files);
                  e.target.value = '';
                }}
              />

              {attachedPhotos.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pt-1">
                  {attachedPhotos.map((ph) => (
                    <img
                      key={ph.id}
                      src={ph.url}
                      alt=""
                      className="w-16 h-16 rounded-lg object-cover border border-slate-300"
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* VIDEO AI PANEL */}
          {channel === 'video' && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => cameraVideoRef.current?.click()}
                  className="px-4 py-2.5 rounded-xl bg-[#D6AF37] text-black font-extrabold text-xs flex items-center gap-1.5"
                >
                  <Video className="w-4 h-4" /> Record Shelf / Rack Video
                </button>
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => galleryVideoRef.current?.click()}
                  className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 font-bold text-xs flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4" /> Select Video File
                </button>
                {aiBusy && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#A8821A]">
                    <Loader2 className="w-4 h-4 animate-spin" /> Detecting items in video...
                  </span>
                )}
              </div>

              <input
                ref={cameraVideoRef}
                type="file"
                accept="video/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handleVideoAnalyze(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <input
                ref={galleryVideoRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  void handleVideoAnalyze(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              {detectedVideoItems.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-slate-700">
                    Detected Clothing Items ({detectedVideoItems.length}) — Tap one to edit & set quantity:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {detectedVideoItems.map((it, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setName(it.name || '');
                          if (it.category) setCategory(it.category);
                          if (it.color) setColor(it.color);
                          if (it.fabric) setFabric(it.fabric);
                          if (it.design) setDesign(it.design);
                          if (it.size) setSize(it.size);
                          if (it.description) setDescription(it.description);
                          setQuantity('');
                          setQuantityPromptActive(true);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-[#D6AF37] text-xs font-semibold"
                      >
                        {it.name} ({it.color || it.category})
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* VOICE AI PANEL */}
          {channel === 'voice' && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {isSpeechRecognitionAvailable() && (
                  <button
                    type="button"
                    onClick={handleToggleMic}
                    className={`px-4 py-2.5 rounded-xl font-extrabold text-xs flex items-center gap-1.5 ${
                      listening
                        ? 'bg-rose-600 text-white animate-pulse'
                        : 'bg-[#D6AF37] text-black'
                    }`}
                  >
                    {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    {listening ? 'Stop Listening' : 'SPEAK TO ADD STOCK'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => audioUploadRef.current?.click()}
                  className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-xs font-bold flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4" /> Upload Voice Note (Urdu/Hindi/English)
                </button>
                <input
                  ref={audioUploadRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const dataUrl = await readFileAsDataUrl(f);
                    await handleParseVoiceTextOrAudio(transcript, dataUrl);
                    e.target.value = '';
                  }}
                />
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder='Example: "Add 12 Black Cotton Ladies Suits size M price 2800" or Urdu/Hindi...'
                  className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={aiBusy || !transcript.trim()}
                  onClick={() => handleParseVoiceTextOrAudio(transcript)}
                  className="px-4 py-2 rounded-xl bg-[#10182D] text-[#D6AF37] text-xs font-bold disabled:opacity-50"
                >
                  {aiBusy ? 'Parsing...' : 'Extract'}
                </button>
              </div>
            </div>
          )}

          {/* Mandatory Manual Stock Prompt Banner */}
          {(quantityPromptActive || uncertainFields.length > 0) && (
            <div className="p-3.5 rounded-xl bg-amber-50 border-2 border-amber-400 text-amber-950 text-xs space-y-1">
              <div className="font-black text-sm">
                HOW MANY ITEMS ARE AVAILABLE? — Review &amp; Confirm Missing Fields
              </div>
              <p>
                {uncertainFields.length > 0
                  ? `Not clearly spoken — left blank safely: ${uncertainFields.join(', ')}. `
                  : ''}
                Always verify exact quantity, purchase price, and selling price before clicking Confirm &amp; Save Stock.
              </p>
            </div>
          )}

          {/* Editable Stock Fields (Simple + Optional Advanced) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1 sm:col-span-2">
              <span className="font-bold text-slate-700">Product Name *</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Sapphire Luxury Lawn 3-Piece Suit"
                className="w-full h-10 px-3 rounded-lg border border-slate-300"
              />
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-700">Category *</span>
              <input
                type="text"
                list="smart-stock-cats"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300"
              />
              <datalist id="smart-stock-cats">
                {CATEGORY_NAMES.map((catName) => (
                  <option key={catName} value={catName} />
                ))}
              </datalist>
            </label>

            <label className="space-y-1">
              <span className="font-bold text-amber-800">
                Available Quantity * (Never Auto-Guessed)
              </span>
              <input
                type="number"
                min={0}
                required
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  setQuantityPromptActive(false);
                }}
                placeholder="Enter exact count (e.g. 12)"
                className="w-full h-10 px-3 rounded-lg border-2 border-amber-400 bg-amber-50/40 font-bold text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-700">Unit</span>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
              >
                {UNIT_OPTIONS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>

            {unit === 'Custom' && (
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Custom Unit Label</span>
                <input
                  type="text"
                  value={customUnit}
                  onChange={(e) => setCustomUnit(e.target.value)}
                  placeholder="e.g. Set / Pair"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
              </label>
            )}

            <label className="space-y-1">
              <span className="font-bold text-slate-700">Selling Price (PKR) *</span>
              <input
                type="number"
                min={0}
                required
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300"
              />
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-700">Color</span>
              <input
                type="text"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="Emerald, Black, Ivory..."
                className="w-full h-10 px-3 rounded-lg border border-slate-300"
              />
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-700">Size</span>
              <input
                type="text"
                value={size}
                onChange={(e) => setSize(e.target.value)}
                placeholder="S, M, L, XL, Unstitched..."
                className="w-full h-10 px-3 rounded-lg border border-slate-300"
              />
            </label>

            {mode === 'advanced' && (
              <>
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">Purchase Cost (PKR)</span>
                  <input
                    type="number"
                    min={0}
                    value={purchasePrice}
                    onChange={(e) => setPurchasePrice(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">Fabric / Material</span>
                  <input
                    type="text"
                    value={fabric}
                    onChange={(e) => setFabric(e.target.value)}
                    placeholder="Lawn, Cotton, Chiffon..."
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">Design / Pattern</span>
                  <input
                    type="text"
                    value={design}
                    onChange={(e) => setDesign(e.target.value)}
                    placeholder="Embroidered, Floral, Plain..."
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">Brand Name</span>
                  <input
                    type="text"
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">Low Stock Alert Level</span>
                  <input
                    type="number"
                    min={0}
                    value={minStockLevel}
                    onChange={(e) => setMinStockLevel(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">Product Code / SKU</span>
                  <input
                    type="text"
                    value={skuCode}
                    onChange={(e) => setSkuCode(e.target.value)}
                    placeholder="Auto if blank"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2 lg:col-span-3">
                  <span className="font-bold text-slate-700">Description</span>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </label>
              </>
            )}
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#10182D] hover:bg-[#182342] text-[#D6AF37] text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Saving Stock...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" /> Confirm & Save Stock
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
