import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  formatBytesUrdu,
  formatDurationUrdu,
  type CompressedMediaResult,
  type CompressionProgressEvent,
} from '../lib/mediaCompression';

interface MediaCompressionPreviewModalProps {
  isOpen: boolean;
  progress: CompressionProgressEvent | null;
  result: CompressedMediaResult | null;
  errorMessageUr?: string;
  alternativeGuideUr?: string;
  uploadPercent?: number | null;
  isUploading?: boolean;
  allowExternalVideoLink?: boolean;
  onConfirmUpload: (result: CompressedMediaResult) => void;
  onSubmitExternalVideoUrl?: (url: string) => void;
  onCancel: () => void;
}

/**
 * Interactive Urdu-only compression progress, before/after comparison, and full media preview modal.
 * Preserves the original file untouched until upload is explicitly confirmed and succeeds.
 */
export function MediaCompressionPreviewModal({
  isOpen,
  progress,
  result,
  errorMessageUr,
  alternativeGuideUr,
  uploadPercent,
  isUploading = false,
  allowExternalVideoLink = false,
  onConfirmUpload,
  onSubmitExternalVideoUrl,
  onCancel,
}: MediaCompressionPreviewModalProps) {
  const [externalUrl, setExternalUrl] = useState('');

  if (!isOpen) return null;

  const isCompressing =
    progress && (progress.stage === 'preparing' || progress.stage === 'compressing' || progress.stage === 'verifying');
  const activePct = isUploading ? (uploadPercent ?? 5) : progress?.percent ?? 0;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => {
        if (!isUploading && !isCompressing) onCancel();
      }}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white border border-[#D4AF37]/50 shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#080A0F] px-5 py-4 text-white flex items-center justify-between border-b border-[#D4AF37]/30">
          <div className="flex items-center gap-2.5">
            {result?.kind === 'video' ? (
              <Film className="w-5 h-5 text-[#D4AF37]" />
            ) : (
              <ImageIcon className="w-5 h-5 text-[#D4AF37]" />
            )}
            <div>
              <h3 className="text-sm font-bold text-[#D4AF37]">
                خودکار میڈیا کمپریشن اور پریویو
              </h3>
              <p className="text-[11px] text-slate-300">
                اپ لوڈ کرنے سے پہلے کمپریس شدہ تصویر یا مکمل ویڈیو کا معائنہ کریں
              </p>
            </div>
          </div>
          {!isUploading && !isCompressing && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="بند کریں"
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Compression / Upload Progress */}
          {(isCompressing || isUploading) && (
            <div className="rounded-xl bg-[#F4F6F9] border border-slate-200 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-[#10182D]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#A8821A]" />
                  <span>
                    {isUploading
                      ? `سرور پر اپ لوڈ جاری ہے (${activePct}%)...`
                      : progress?.messageUr || 'کمپریشن جاری ہے...'}
                  </span>
                </div>
                <span className="font-mono font-extrabold text-[#10182D] tabular-nums">
                  {activePct}%
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-[#D4AF37] transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.max(4, activePct))}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-600">
                جب تک اپ لوڈ کی تصدیق نہ ہو جائے آپ کی اصل فائل بالکل محفوظ رہے گی۔
              </p>
            </div>
          )}

          {/* Error Banner (Urdu) + Alternative Upload Method */}
          {errorMessageUr && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 space-y-3 text-rose-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold text-sm">کمپریشن یا اپ لوڈ مکمل نہیں ہو سکا</div>
                  <p className="leading-relaxed">{errorMessageUr}</p>
                  {alternativeGuideUr && (
                    <p className="text-[11px] text-rose-800 bg-white/70 border border-rose-200 rounded-lg p-2.5 mt-1 leading-relaxed">
                      {alternativeGuideUr}
                    </p>
                  )}
                </div>
              </div>

              {allowExternalVideoLink && onSubmitExternalVideoUrl && (
                <div className="pt-2 border-t border-rose-200 space-y-2">
                  <label className="font-bold text-[#10182D] flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#A8821A]" />
                    <span>متبادل طریقہ: مکمل ویڈیو لنک شامل کریں (YouTube / Google Drive)</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      dir="ltr"
                      value={externalUrl}
                      onChange={(e) => setExternalUrl(e.target.value)}
                      placeholder="https://..."
                      className="flex-1 h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      disabled={!externalUrl.trim().startsWith('https://')}
                      onClick={() => {
                        onSubmitExternalVideoUrl(externalUrl.trim());
                        setExternalUrl('');
                      }}
                      className="h-9 px-3.5 rounded-lg bg-[#10182D] text-[#D4AF37] font-bold disabled:opacity-50 cursor-pointer"
                    >
                      لنک محفوظ کریں
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Full Compressed Preview */}
          {result && !errorMessageUr && (
            <div className="space-y-3">
              <div className="rounded-xl overflow-hidden border border-slate-200 bg-black flex items-center justify-center max-h-[300px]">
                {result.kind === 'image' ? (
                  <img
                    src={result.previewUrl}
                    alt="کمپریس شدہ تصویر کا پریویو"
                    className="max-h-[290px] w-auto object-contain"
                  />
                ) : (
                  <video
                    src={result.previewUrl}
                    controls
                    playsInline
                    className="max-h-[290px] w-full bg-black"
                  />
                )}
              </div>

              {/* Before / After Stats */}
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                  <div className="text-[10px] text-slate-500">اصل سائز</div>
                  <div className="font-bold text-[#10182D] tabular-nums mt-0.5">
                    {formatBytesUrdu(result.originalBytes)}
                  </div>
                </div>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5">
                  <div className="text-[10px] text-emerald-700">نیا کمپریس شدہ سائز</div>
                  <div className="font-extrabold text-emerald-900 tabular-nums mt-0.5">
                    {formatBytesUrdu(result.compressedBytes)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#FFFBEB] border border-[#D4AF37]/50 p-2.5">
                  <div className="text-[10px] text-[#854D0E]">بچت</div>
                  <div className="font-extrabold text-[#10182D] tabular-nums mt-0.5">
                    {result.savingsPct}%
                  </div>
                </div>
              </div>

              {/* Quality & Duration Assurance */}
              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 space-y-1 text-[11px] text-emerald-950">
                <div className="flex items-center gap-1.5 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {result.kind === 'video'
                      ? `مکمل ویڈیو محفوظ ہے — دورانیہ: ${formatDurationUrdu(result.compressedDurationSec)} (کوئی حصہ کاٹا نہیں گیا، ${result.audioPreserved ? 'آواز اور ہم آہنگی برقرار' : 'بغیر آواز'})`
                      : `تصویر واضح اور پڑھنے کے قابل ہے — ${result.settingsSummaryUr}`}
                  </span>
                </div>
                {result.kind === 'video' && (
                  <p className="text-emerald-800">{result.settingsSummaryUr}</p>
                )}
              </div>

              <div className="flex items-center gap-2 text-[11px] text-slate-600">
                <ShieldCheck className="w-4 h-4 text-[#A8821A] shrink-0" />
                <span>
                  آپ کی اصل فائل اس وقت تک محفوظ رہے گی جب تک کامیاب اپ لوڈ کی تصدیق نہ ہو جائے۔
                </span>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button
              type="button"
              disabled={isUploading}
              onClick={onCancel}
              className="h-10 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700 cursor-pointer disabled:opacity-50"
            >
              منسوخ کریں
            </button>
            {result && !errorMessageUr && (
              <button
                type="button"
                disabled={isUploading || Boolean(isCompressing)}
                onClick={() => onConfirmUpload(result)}
                className="h-10 px-5 rounded-xl bg-[#D4AF37] hover:brightness-95 text-[#080A0F] font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-4 h-4" />
                <span>{isUploading ? 'اپ لوڈ جاری ہے...' : 'کمپریس شدہ فائل اپ لوڈ کریں'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
