import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  ImagePlus,
  Loader2,
  Lock,
  MessageSquareHeart,
  Send,
  X,
} from 'lucide-react';
import { fetchMyPrivateFeedback, submitPrivateFeedback } from '../lib/feedbackAndPins';
import { compressImageAdaptive } from '../lib/mediaCompression';
import type {
  PrivateFeedbackCategory,
  PrivateFeedbackRecord,
  User,
} from '../types';

const INVITATION_UR =
  'کیا آپ موزمل کلیکشن ایپ میں کوئی بہتری چاہتے ہیں؟ اپنی رائے اور تجویز ہمیں بھیجیں۔ آپ کی رائے صرف سپر ایڈمن دیکھ سکے گا۔';

const CATEGORY_OPTIONS: Array<{
  id: PrivateFeedbackCategory;
  labelUr: string;
  labelEn: string;
}> = [
  { id: 'feedback', labelUr: 'اپنی رائے لکھیں', labelEn: 'General Feedback' },
  { id: 'feature_request', labelUr: 'نیا فیچر تجویز کریں', labelEn: 'Suggest a New Feature' },
  { id: 'bug_report', labelUr: 'مسئلہ بتائیں', labelEn: 'Report an Issue' },
  { id: 'improvement', labelUr: 'بہتری کی تجویز دیں', labelEn: 'Suggest an Improvement' },
];

interface PrivateFeedbackModalProps {
  user: User;
  open: boolean;
  onClose: () => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export function PrivateFeedbackModal({
  user,
  open,
  onClose,
  onNotify,
}: PrivateFeedbackModalProps) {
  const [category, setCategory] = useState<PrivateFeedbackCategory>('feedback');
  const [message, setMessage] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [photoName, setPhotoName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [myItems, setMyItems] = useState<PrivateFeedbackRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [submittedOk, setSubmittedOk] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const items = await fetchMyPrivateFeedback(user.id);
      setMyItems(items);
    } catch {
      setMyItems([]);
    } finally {
      setLoadingHistory(false);
    }
  }, [user.id]);

  useEffect(() => {
    if (open) {
      setSubmittedOk(false);
      void loadHistory();
    }
  }, [open, loadHistory]);

  if (!open) return null;

  const handlePhotoPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageAdaptive(file, undefined, {
        maxOutputBytes: 240_000,
      });
      const blob = compressed.compressedBlob;
      if (blob.size > 240_000) {
        onNotify?.('Image is still too large after compression. Please pick a smaller photo.', 'error');
        return;
      }
      if (compressed.dataUrl && compressed.dataUrl.length <= 350_000) {
        setPhotoDataUrl(compressed.dataUrl);
        setPhotoName(file.name);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setPhotoDataUrl(reader.result);
          setPhotoName(file.name);
        }
      };
      reader.readAsDataURL(blob);
    } catch {
      onNotify?.('Unable to process selected image.', 'error');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setSubmitting(true);
    try {
      await submitPrivateFeedback(user, {
        category,
        message: message.trim(),
        ...(photoDataUrl ? { photoDataUrl } : {}),
      });
      setMessage('');
      setPhotoDataUrl('');
      setPhotoName('');
      setSubmittedOk(true);
      onNotify?.('Your private feedback was sent securely to the Primary Super Admin.', 'success');
      await loadHistory();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to send feedback.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-[#D4AF37]/40 shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#0B1220] via-[#131C30] to-[#0B1220] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <MessageSquareHeart className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h2 className="text-base font-extrabold">اپنی رائے دیں — Give Your Feedback</h2>
              <p className="text-[11px] text-[#F6E27A]/90 inline-flex items-center gap-1">
                <Lock className="w-3 h-3" /> Private — Visible only to you &amp; Primary Super Admin
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label="Close Feedback Modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          <div
            dir="rtl"
            className="p-4 rounded-xl bg-[#FDFBF3] border border-[#D4AF37]/45 text-[#0B1220] text-sm font-semibold leading-relaxed text-center"
          >
            {INVITATION_UR}
          </div>

          {submittedOk && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>آپ کی رائے محفوظ طریقے سے سپر ایڈمن کو بھیج دی گئی ہے۔ شکریہ!</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                Select Category / قسم منتخب کریں
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCategory(opt.id)}
                    className={`px-3 py-2.5 rounded-xl border text-left transition cursor-pointer ${
                      category === opt.id
                        ? 'bg-[#0B1220] border-[#D4AF37] text-[#F6E27A]'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-xs font-bold" dir="rtl">{opt.labelUr}</div>
                    <div className="text-[10px] opacity-80">{opt.labelEn}</div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Your Message / اپنی رائے یا تجویز لکھیں
              </label>
              <textarea
                required
                minLength={3}
                maxLength={3000}
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write your suggestion, feedback, or issue in Urdu or English..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-2 cursor-pointer">
                <ImagePlus className="w-4 h-4 text-[#7A5E14]" />
                <span>{photoName ? `Attached: ${photoName}` : 'Optional Photo / تصویر منسلک کریں'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => void handlePhotoPick(e)}
                />
              </label>
              {photoDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setPhotoDataUrl('');
                    setPhotoName('');
                  }}
                  className="text-xs text-rose-600 font-semibold hover:underline cursor-pointer"
                >
                  Remove Photo
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || !message.trim()}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-[#F6E27A] via-[#D4AF37] to-[#B8891B] text-[#050608] text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>{submitting ? 'Sending...' : 'Submit Feedback / رائے بھیجیں'}</span>
            </button>
          </form>

          {/* Sender-Only Feedback History & Private Replies */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-extrabold text-[#0B1220] uppercase tracking-wide">
              Your Private Feedback History ({myItems.length})
            </h3>
            {loadingHistory ? (
              <div className="text-xs text-slate-500 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading...
              </div>
            ) : myItems.length === 0 ? (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                You have not submitted any feedback yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {myItems.map((it) => (
                  <div key={it.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#0B1220] capitalize">
                        {it.category.replace('_', ' ')}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#0B1220] text-[#F6E27A] font-bold">
                        {it.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-800 whitespace-pre-wrap">{it.message}</p>
                    {it.photoDataUrl && (
                      <img
                        src={it.photoDataUrl}
                        alt="Feedback attachment"
                        className="w-28 h-28 object-cover rounded-lg border border-slate-300"
                      />
                    )}
                    {it.replies && it.replies.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-slate-200">
                        {it.replies.map((rep) => (
                          <div key={rep.id} className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-950">
                            <div className="font-bold text-[10px] text-emerald-800">
                              Private Reply from Super Admin · {rep.createdAtUtc.slice(0, 10)}
                            </div>
                            <p className="mt-0.5 whitespace-pre-wrap">{rep.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
