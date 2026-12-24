import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  Eye,
  EyeOff,
  FileText,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  Star,
  Trash2,
  Upload,
  Video,
  X,
  ZoomIn,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { upsertProductInShop } from '../lib/firebaseStoreOps';
import { compressImageFileToDataUrl, logMediaAuditEvent, uploadMediaWithProgress } from '../lib/mediaUpload';
import {
  MediaCompressionError,
  compressImageAdaptive,
  compressVideoComplete,
  revokeCompressionPreview,
  type CompressedMediaResult,
  type CompressionProgressEvent,
} from '../lib/mediaCompression';
import { MediaCompressionPreviewModal } from './MediaCompressionPreviewModal';
import type {
  MarketplaceMediaFile,
  MarketplaceMediaPhoto,
  MarketplaceMediaVideo,
  MediaAuditLog,
  Product,
  ProductVariant,
  User,
} from '../types';

interface ProductMediaManagerModalProps {
  product: Product | null;
  user: User;
  onClose: () => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export const ProductMediaManagerModal: React.FC<ProductMediaManagerModalProps> = ({
  product,
  user,
  onClose,
  onNotify,
}) => {
  const [tab, setTab] = useState<'photos' | 'videos' | 'files' | 'variants'>('photos');
  const [photos, setPhotos] = useState<MarketplaceMediaPhoto[]>([]);
  const [videos, setVideos] = useState<MarketplaceMediaVideo[]>([]);
  const [files, setFiles] = useState<MarketplaceMediaFile[]>([]);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [marketplaceListed, setMarketplaceListed] = useState(true);
  const [auditLogs, setAuditLogs] = useState<MediaAuditLog[]>([]);

  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [zoomPhotoUrl, setZoomPhotoUrl] = useState('');

  // Automatic Compression & Urdu Preview Modal State
  const [compModalOpen, setCompModalOpen] = useState(false);
  const [compProgress, setCompProgress] = useState<CompressionProgressEvent | null>(null);
  const [compResult, setCompResult] = useState<CompressedMediaResult | null>(null);
  const [compErrorUr, setCompErrorUr] = useState('');
  const [compAltGuideUr, setCompAltGuideUr] = useState('');
  const [compUploading, setCompUploading] = useState(false);
  const [compUploadPct, setCompUploadPct] = useState<number | null>(null);
  const [compQueue, setCompQueue] = useState<Array<{ file: File; kind: 'image' | 'video' }>>([]);

  // Variant form
  const [vColor, setVColor] = useState('');
  const [vSize, setVSize] = useState('');
  const [vDesign, setVDesign] = useState('');
  const [vQty, setVQty] = useState('5');
  const [vPrice, setVPrice] = useState('');

  const photoCameraRef = useRef<HTMLInputElement | null>(null);
  const photoGalleryRef = useRef<HTMLInputElement | null>(null);
  const videoCameraRef = useRef<HTMLInputElement | null>(null);
  const videoGalleryRef = useRef<HTMLInputElement | null>(null);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!product) return;
    const initPhotos = [...(product.photos || [])];
    if (initPhotos.length === 0 && product.image_url) {
      initPhotos.push({
        id: `legacy_${product.id}`,
        url: product.image_url,
        isCover: true,
        isPublic: true,
        order: 0,
        createdAtUtc: product.created_at || new Date().toISOString(),
      });
    }
    setPhotos(initPhotos);
    setVideos(product.videos || []);
    setFiles(product.files || []);
    setVariants(product.variants || []);
    setMarketplaceListed(product.marketplace_listed !== false);
    setUploadError('');

    void getDocs(
      query(
        collection(db, 'shops', user.shopId, 'media_audit_logs'),
        where('productId', '==', product.id),
        orderBy('createdAtUtc', 'desc'),
        limit(20)
      )
    )
      .then((snap) => setAuditLogs(snap.docs.map((d) => d.data() as MediaAuditLog)))
      .catch(() => setAuditLogs([]));
  }, [product?.id, user.shopId]);

  if (!product) return null;

  const startCompressionItem = async (file: File, kind: 'image' | 'video') => {
    setCompModalOpen(true);
    setCompErrorUr('');
    setCompAltGuideUr('');
    setCompUploadPct(null);
    setCompResult((prev) => {
      revokeCompressionPreview(prev);
      return null;
    });
    setCompProgress({
      stage: 'preparing',
      percent: 5,
      messageUr: kind === 'video' ? 'مکمل ویڈیو کا جائزہ لیا جا رہا ہے...' : 'تصویر کا جائزہ لیا جا رہا ہے...',
    });

    try {
      const res =
        kind === 'video'
          ? await compressVideoComplete(file, setCompProgress)
          : await compressImageAdaptive(file, setCompProgress);
      setCompResult(res);
    } catch (err) {
      if (err instanceof MediaCompressionError) {
        setCompErrorUr(err.message);
        setCompAltGuideUr(err.alternativeGuideUr || '');
      } else {
        setCompErrorUr('فائل کمپریس کرنے میں ناکامی ہوئی۔ آپ کی اصل فائل محفوظ ہے۔');
      }
      setCompProgress({
        stage: 'error',
        percent: 0,
        messageUr: 'کمپریشن ناکام ہو گئی۔',
      });
    }
  };

  const closeCompressionModalAndContinue = (advanceQueue: boolean) => {
    setCompResult((prev) => {
      revokeCompressionPreview(prev);
      return null;
    });
    setCompErrorUr('');
    setCompAltGuideUr('');
    setCompUploadPct(null);
    setCompUploading(false);

    if (advanceQueue && compQueue.length > 0) {
      const [next, ...rest] = compQueue;
      setCompQueue(rest);
      void startCompressionItem(next.file, next.kind);
    } else {
      setCompQueue([]);
      setCompProgress(null);
      setCompModalOpen(false);
    }
  };

  const handleConfirmCompressedUpload = async (result: CompressedMediaResult) => {
    setCompUploading(true);
    setCompUploadPct(5);
    setCompErrorUr('');
    try {
      const safeBase = result.originalFile.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'media';
      if (result.kind === 'image') {
        const res = await uploadMediaWithProgress({
          fileOrBlob: result.compressedBlob,
          contentType: result.mimeType,
          storagePath: `shops/${user.shopId}/products/${product.id}/photos/${Date.now()}_${safeBase}.${result.extension}`,
          fallbackCompressedDataUrl: result.dataUrl || undefined,
          onProgress: (p) => setCompUploadPct(p.percent),
        });
        const newPhoto: MarketplaceMediaPhoto = {
          id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          url: res.url,
          thumbnailUrl: result.thumbnailDataUrl || undefined,
          sizeBytes: result.compressedBytes,
          isCover: photos.length === 0,
          isPublic: true,
          order: photos.length,
          createdAtUtc: new Date().toISOString(),
        };
        setPhotos((prev) => [...prev, newPhoto]);
        await logMediaAuditEvent(user.shopId, user, {
          productId: product.id,
          productName: product.name,
          action: 'photo_added',
          mediaType: 'photo',
          summary: `Uploaded compressed photo ${result.originalFile.name} (${result.savingsPct}% saved)`,
        });
        onNotify?.(`تصویر کامیابی سے اپ لوڈ ہو گئی ہے (${result.savingsPct}% بچت)۔`);
      } else {
        const res = await uploadMediaWithProgress({
          fileOrBlob: result.compressedBlob,
          contentType: result.mimeType,
          storagePath: `shops/${user.shopId}/products/${product.id}/videos/${Date.now()}_${safeBase}.${result.extension}`,
          onProgress: (p) => setCompUploadPct(p.percent),
        });
        const newVid: MarketplaceMediaVideo = {
          id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          url: res.url,
          durationSec: Math.round(result.compressedDurationSec),
          sizeBytes: result.compressedBytes,
          isPromoMain: videos.length === 0,
          isPublic: true,
          createdAtUtc: new Date().toISOString(),
        };
        setVideos((prev) => [...prev, newVid]);
        await logMediaAuditEvent(user.shopId, user, {
          productId: product.id,
          productName: product.name,
          action: 'video_added',
          mediaType: 'video',
          summary: `Uploaded complete compressed video ${result.originalFile.name} (${Math.round(result.compressedDurationSec)}s, ${result.savingsPct}% saved)`,
        });
        onNotify?.(`مکمل ویڈیو کامیابی سے اپ لوڈ ہو گئی ہے (${result.savingsPct}% بچت)۔`);
      }
      closeCompressionModalAndContinue(true);
    } catch (err) {
      setCompErrorUr(
        err instanceof Error
          ? err.message
          : 'سرور پر اپ لوڈ ناکام ہو گیا۔ آپ کی اصل فائل بالکل محفوظ ہے، براہِ کرم دوبارہ کوشش کریں۔'
      );
      setCompUploading(false);
    }
  };

  const handleUploadPhotos = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError('');
    const arr = Array.from(fileList);
    const [first, ...rest] = arr;
    setCompQueue(rest.map((f) => ({ file: f, kind: 'image' as const })));
    void startCompressionItem(first, 'image');
  };

  const handleUploadVideos = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError('');
    const arr = Array.from(fileList);
    const [first, ...rest] = arr;
    setCompQueue(rest.map((f) => ({ file: f, kind: 'video' as const })));
    void startCompressionItem(first, 'video');
  };

  const handleAddExternalVideoUrl = (url: string) => {
    const newVid: MarketplaceMediaVideo = {
      id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      url,
      isPromoMain: videos.length === 0,
      isPublic: true,
      createdAtUtc: new Date().toISOString(),
    };
    setVideos((prev) => [...prev, newVid]);
    onNotify?.('متبادل بیرونی ویڈیو لنک کامیابی سے شامل کر دیا گیا ہے۔');
    closeCompressionModalAndContinue(true);
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError('');
    try {
      for (const file of Array.from(fileList)) {
        setUploadProgress(5);
        let fileOrBlob: File | Blob = file;
        let contentType = file.type || 'application/octet-stream';
        let fallbackDataUrl: string | undefined;
        if (file.type.startsWith('image/')) {
          const compressed = await compressImageFileToDataUrl(file, 1280, 0.84);
          fileOrBlob = compressed.blob;
          contentType = 'image/jpeg';
          fallbackDataUrl = compressed.dataUrl;
        }
        const res = await uploadMediaWithProgress({
          fileOrBlob,
          contentType,
          storagePath: `shops/${user.shopId}/products/${product.id}/files/${Date.now()}_${file.name}`,
          fallbackCompressedDataUrl: fallbackDataUrl,
          onProgress: (p) => setUploadProgress(p.percent),
        });
        const newFile: MarketplaceMediaFile = {
          id: `fil_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          url: res.url,
          mimeType: contentType,
          sizeBytes: file.size,
          category: 'catalog_sheet',
          isPrivate: true,
          createdAtUtc: new Date().toISOString(),
        };
        setFiles((prev) => [...prev, newFile]);
        await logMediaAuditEvent(user.shopId, user, {
          productId: product.id,
          productName: product.name,
          action: 'file_added',
          mediaType: 'file',
          summary: `Attached file ${file.name}`,
        });
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadProgress(null);
    }
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const coverUrl = photos.find((p) => p.isCover)?.url || photos[0]?.url || product.image_url || '';
      const totalVariantQty =
        variants.length > 0
          ? variants.reduce((s, v) => s + Math.max(0, Number(v.quantity || 0)), 0)
          : product.quantity;

      await upsertProductInShop(
        user.shopId,
        user,
        {
          name: product.name,
          urdu_name: product.urdu_name,
          category: product.category,
          subcategory: product.subcategory,
          material: product.material,
          brand_name: product.brand_name,
          quality: product.quality,
          product_code: product.product_code,
          barcode: product.barcode,
          color: product.color,
          size: product.size,
          design: product.design,
          season: product.season,
          unit: product.unit,
          description: product.description,
          quantity: totalVariantQty,
          min_stock_level: product.min_stock_level,
          regular_selling_price: product.regular_selling_price,
          discount_type: product.discount_type,
          discount_amount: product.discount_amount,
          image_url: coverUrl,
          photos,
          videos,
          files,
          variants,
          marketplace_listed: marketplaceListed,
          adjustment_note: 'Updated Product Photos, Videos & Variants',
        },
        product
      );

      onNotify?.('Product media & variants updated cleanly!', 'success');
      onClose();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to save product media.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overflow-y-auto p-3 sm:p-6 flex items-start justify-center">
      <div className="bg-white text-[#10182D] border border-slate-200 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden my-4">
        <div className="bg-[#10182D] text-white px-5 py-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-black text-[#F5D77F]">
              PRODUCT PHOTOS & VIDEOS — {product.name}
            </h2>
            <p className="text-[11px] text-slate-300">
              Capture photos, record showcase videos, attach spec files & manage color/size variants
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs & Marketplace Listing Toggle */}
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['photos', `Photos (${photos.length})`],
                ['videos', `Videos (${videos.length})`],
                ['files', `Files (${files.length})`],
                ['variants', `Designs & Variants (${variants.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-3 py-1.5 rounded-lg font-bold ${
                  tab === id ? 'bg-[#10182D] text-[#D6AF37]' : 'bg-white border border-slate-200 text-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={marketplaceListed}
              onChange={(e) => setMarketplaceListed(e.target.checked)}
              className="accent-[#10182D]"
            />
            Visible on Public Marketplace
          </label>
        </div>

        {uploadProgress !== null && (
          <div className="px-5 py-2 bg-amber-50 border-b border-amber-200 text-xs font-bold text-amber-900">
            Uploading media... {uploadProgress}%
          </div>
        )}
        {uploadError && (
          <div className="mx-5 mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold">
            {uploadError}
          </div>
        )}

        <div className="p-5 space-y-4">
          {/* PHOTOS TAB */}
          {tab === 'photos' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => photoCameraRef.current?.click()}
                  className="px-4 py-2 rounded-xl bg-[#D6AF37] text-black font-extrabold text-xs flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4" /> Take Camera Photo
                </button>
                <button
                  type="button"
                  onClick={() => photoGalleryRef.current?.click()}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-300 font-bold text-xs flex items-center gap-1.5"
                >
                  <ImagePlus className="w-4 h-4" /> Select Multiple Photos
                </button>
              </div>
              <input
                ref={photoCameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handleUploadPhotos(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={photoGalleryRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleUploadPhotos(e.target.files);
                  e.target.value = '';
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {photos.map((ph, idx) => (
                  <div
                    key={ph.id}
                    className={`border rounded-xl overflow-hidden bg-slate-50 ${
                      ph.isCover ? 'border-[#D6AF37] ring-2 ring-[#D6AF37]/30' : 'border-slate-200'
                    }`}
                  >
                    <div className="relative h-44 bg-slate-100">
                      <img src={ph.url} alt="" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setZoomPhotoUrl(ph.url)}
                        className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 text-white"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      {ph.isCover && (
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#D6AF37] text-black text-[10px] font-black">
                          COVER PHOTO
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 space-y-2 text-xs">
                      <input
                        type="text"
                        placeholder="Photo caption..."
                        value={ph.caption || ''}
                        onChange={(e) =>
                          setPhotos((prev) =>
                            prev.map((x) => (x.id === ph.id ? { ...x, caption: e.target.value } : x))
                          )
                        }
                        className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1"
                      />
                      <div className="flex items-center justify-between gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setPhotos((prev) =>
                              prev.map((x) => ({ ...x, isCover: x.id === ph.id }))
                            )
                          }
                          className="px-2 py-1 rounded bg-white border border-slate-200 font-semibold flex items-center gap-1"
                        >
                          <Star className="w-3 h-3 text-[#D6AF37]" /> Cover
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPhotos((prev) =>
                              prev.map((x) => (x.id === ph.id ? { ...x, isPublic: !x.isPublic } : x))
                            )
                          }
                          className="px-2 py-1 rounded bg-white border border-slate-200 flex items-center gap-1"
                        >
                          {ph.isPublic ? <Eye className="w-3 h-3 text-emerald-600" /> : <EyeOff className="w-3 h-3" />}
                          {ph.isPublic ? 'Public' : 'Private'}
                        </button>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => {
                              const next = [...photos];
                              [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                              setPhotos(next);
                            }}
                            className="p-1 rounded hover:bg-slate-200 disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === photos.length - 1}
                            onClick={() => {
                              const next = [...photos];
                              [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                              setPhotos(next);
                            }}
                            className="p-1 rounded hover:bg-slate-200 disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPhotos((prev) => prev.filter((x) => x.id !== ph.id));
                              void logMediaAuditEvent(user.shopId, user, {
                                productId: product.id,
                                productName: product.name,
                                action: 'photo_deleted',
                                mediaType: 'photo',
                                summary: 'Deleted product photo',
                              });
                            }}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* VIDEOS TAB */}
          {tab === 'videos' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => videoCameraRef.current?.click()}
                  className="px-4 py-2 rounded-xl bg-[#D6AF37] text-black font-extrabold text-xs flex items-center gap-1.5"
                >
                  <Video className="w-4 h-4" /> Record Video
                </button>
                <button
                  type="button"
                  onClick={() => videoGalleryRef.current?.click()}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-300 font-bold text-xs flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4" /> Upload Video from Gallery
                </button>
              </div>
              <input
                ref={videoCameraRef}
                type="file"
                accept="video/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handleUploadVideos(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={videoGalleryRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  void handleUploadVideos(e.target.files);
                  e.target.value = '';
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {videos.map((v) => (
                  <div key={v.id} className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2 text-xs">
                    <video src={v.url} controls playsInline className="w-full h-48 rounded-lg bg-black" />
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        placeholder="Video caption..."
                        value={v.caption || ''}
                        onChange={(e) =>
                          setVideos((prev) =>
                            prev.map((x) => (x.id === v.id ? { ...x, caption: e.target.value } : x))
                          )
                        }
                        className="flex-1 bg-white border border-slate-200 rounded-lg px-2 py-1"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setVideos((prev) =>
                            prev.map((x) => (x.id === v.id ? { ...x, isPublic: !x.isPublic } : x))
                          )
                        }
                        className="px-2 py-1 rounded bg-white border border-slate-200"
                      >
                        {v.isPublic ? 'Public' : 'Internal'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setVideos((prev) => prev.filter((x) => x.id !== v.id))}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* FILES TAB */}
          {tab === 'files' && (
            <div className="space-y-4 text-xs">
              <button
                type="button"
                onClick={() => fileUploadRef.current?.click()}
                className="px-4 py-2 rounded-xl bg-[#10182D] text-[#D6AF37] font-extrabold flex items-center gap-1.5"
              >
                <FileText className="w-4 h-4" /> Attach Spec / Supplier PDF or Document
              </button>
              <input
                ref={fileUploadRef}
                type="file"
                accept=".pdf,.doc,.docx,image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleUploadFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              {files.map((f) => (
                <div key={f.id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <a
                      href={f.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-[#10182D] hover:underline"
                    >
                      {f.name}
                    </a>
                    <p className="text-[11px] text-slate-500">
                      {((f.sizeBytes || 0) / 1024).toFixed(1)} KB • {f.mimeType}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                    className="p-1.5 text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* VARIANTS TAB */}
          {tab === 'variants' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <input
                  type="text"
                  placeholder="Color *"
                  value={vColor}
                  onChange={(e) => setVColor(e.target.value)}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-2"
                />
                <input
                  type="text"
                  placeholder="Size *"
                  value={vSize}
                  onChange={(e) => setVSize(e.target.value)}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-2"
                />
                <input
                  type="text"
                  placeholder="Design"
                  value={vDesign}
                  onChange={(e) => setVDesign(e.target.value)}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-2"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Qty *"
                  value={vQty}
                  onChange={(e) => setVQty(e.target.value)}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-2"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Price Override"
                  value={vPrice}
                  onChange={(e) => setVPrice(e.target.value)}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-2"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!vColor.trim() || !vSize.trim()) return;
                    const sku = `${product.product_code}-${vColor.slice(0, 3).toUpperCase()}-${vSize.toUpperCase()}`;
                    const basePrice = Number(product.final_selling_price || product.regular_selling_price || 0);
                    const sellingPriceVal = vPrice ? Math.max(0, Number(vPrice)) : basePrice;
                    setVariants((prev) => [
                      ...prev,
                      {
                        id: `var_${Date.now()}`,
                        color: vColor.trim(),
                        size: vSize.trim(),
                        design: vDesign.trim() || undefined,
                        sku,
                        quantity: Math.max(0, Math.floor(Number(vQty) || 0)),
                        sellingPrice: sellingPriceVal,
                        discountedPrice: vPrice ? sellingPriceVal : undefined,
                      },
                    ]);
                    setVColor('');
                    setVSize('');
                    setVDesign('');
                    setVPrice('');
                  }}
                  className="rounded-lg bg-[#10182D] text-[#D6AF37] font-bold flex items-center justify-center gap-1"
                >
                  <Plus className="w-4 h-4" /> Add Variant
                </button>
              </div>

              {variants.map((v) => (
                <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <span className="font-bold text-[#10182D]">
                      <Layers className="w-3.5 h-3.5 inline mr-1 text-[#A8821A]" />
                      {v.color} • Size {v.size} {v.design ? `• ${v.design}` : ''}
                    </span>
                    <span className="ml-2 text-slate-500 font-mono">({v.sku})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1">
                      Qty:
                      <input
                        type="number"
                        min={0}
                        value={v.quantity}
                        onChange={(e) =>
                          setVariants((prev) =>
                            prev.map((x) =>
                              x.id === v.id
                                ? { ...x, quantity: Math.max(0, Number(e.target.value) || 0) }
                                : x
                            )
                          )
                        }
                        className="w-16 bg-white border border-slate-300 rounded px-2 py-1 font-bold"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setVariants((prev) => prev.filter((x) => x.id !== v.id))}
                      className="p-1.5 text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Recent Media Audit Log */}
          {auditLogs.length > 0 && (
            <div className="pt-3 border-t border-slate-200">
              <h4 className="text-[11px] font-bold uppercase text-slate-500 mb-1.5">
                Recent Media Activity
              </h4>
              <div className="max-h-24 overflow-y-auto text-[11px] text-slate-600 space-y-1">
                {auditLogs.map((log) => (
                  <div key={log.id} className="flex justify-between">
                    <span>
                      <strong>{log.actorName}</strong>: {log.summary}
                    </span>
                    <span>{log.createdAtUtc.slice(0, 16).replace('T', ' ')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveAll}
              className="px-5 py-2 rounded-xl bg-[#10182D] text-[#D6AF37] text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Save Media & Sync Marketplace
            </button>
          </div>
        </div>
      </div>

      {zoomPhotoUrl && (
        <div
          onClick={() => setZoomPhotoUrl('')}
          className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-4"
        >
          <img src={zoomPhotoUrl} alt="Zoomed" className="max-w-full max-h-full object-contain rounded-xl" />
        </div>
      )}

      <MediaCompressionPreviewModal
        isOpen={compModalOpen}
        progress={compProgress}
        result={compResult}
        errorMessageUr={compErrorUr}
        alternativeGuideUr={compAltGuideUr}
        uploadPercent={compUploadPct}
        isUploading={compUploading}
        allowExternalVideoLink={tab === 'videos' || compResult?.kind === 'video'}
        onConfirmUpload={(res) => void handleConfirmCompressedUpload(res)}
        onSubmitExternalVideoUrl={handleAddExternalVideoUrl}
        onCancel={() => closeCompressionModalAndContinue(false)}
      />
    </div>
  );
};
