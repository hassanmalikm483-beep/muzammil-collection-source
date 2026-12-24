import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Filter,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_STATUSES,
  appendComplaintUserInfo,
  buildComplaintCsv,
  fetchAllComplaintsForSuperAdmin,
  fetchMyComplaints,
  recordAdminComplaintDecision,
  submitComplaintTicket,
} from '../lib/complaints';
import {
  DEFAULT_STORAGE_SETTINGS,
  fetchPlatformStorageSettings,
  type PlatformStorageSettings,
} from './BismillahDuroodBanner';
import { exportToExcel } from '../lib/exportUtils';
import { formatUtcToKarachi } from '../lib/timePkt';
import { auth } from '../lib/firebase';
import { compressImageAdaptive } from '../lib/mediaCompression';
import type {
  ComplaintCategory,
  ComplaintEvidenceAttachment,
  ComplaintStatus,
  ComplaintTicket,
  User,
} from '../types';

interface ComplaintsViewProps {
  user: User;
  mode?: 'user' | 'admin';
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const STATUS_BADGE_MAP: Record<ComplaintStatus, string> = {
  Pending: 'bg-amber-100 text-amber-900',
  'Under Review': 'bg-blue-100 text-blue-900',
  'Information Required': 'bg-orange-100 text-orange-900',
  Approved: 'bg-emerald-100 text-emerald-900',
  Rejected: 'bg-rose-100 text-rose-900',
  Resolved: 'bg-teal-100 text-teal-900',
  Closed: 'bg-slate-200 text-slate-800',
};

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read attached evidence file.'));
    reader.readAsDataURL(file);
  });
}

function isSafeExternalOrDataUrl(url: string): boolean {
  const lower = String(url || '').trim().toLowerCase();
  return (
    lower.startsWith('https://') ||
    lower.startsWith('data:image/jpeg;') ||
    lower.startsWith('data:image/jpg;') ||
    lower.startsWith('data:image/png;') ||
    lower.startsWith('data:image/webp;') ||
    lower.startsWith('data:application/pdf;')
  );
}

export function ComplaintsView({ user, mode = 'user', onNotify }: ComplaintsViewProps) {
  const isAdminMode = mode === 'admin';
  const [tickets, setTickets] = useState<ComplaintTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [storageLimits, setStorageLimits] = useState<PlatformStorageSettings>(DEFAULT_STORAGE_SETTINGS);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  // New Ticket Form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newCategory, setNewCategory] = useState<ComplaintCategory>('Order complaint');
  const [newOrderNumber, setNewOrderNumber] = useState('');
  const [newShopName, setNewShopName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newEvidence, setNewEvidence] = useState<ComplaintEvidenceAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Selected Ticket Detail Drawer
  const [selected, setSelected] = useState<ComplaintTicket | null>(null);
  const [followUpMsg, setFollowUpMsg] = useState('');
  const [reopenMode, setReopenMode] = useState(false);
  const [adminStatus, setAdminStatus] = useState<ComplaintStatus>('Under Review');
  const [adminReason, setAdminReason] = useState('');
  const [adminResponse, setAdminResponse] = useState('');
  const [adminRefundPkr, setAdminRefundPkr] = useState('');
  const [savingAction, setSavingAction] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const [rows, cfg] = await Promise.all([
        isAdminMode ? fetchAllComplaintsForSuperAdmin() : fetchMyComplaints(user),
        fetchPlatformStorageSettings(),
      ]);
      setTickets(rows);
      setStorageLimits(cfg);
      setSelected((curr) => (curr ? rows.find((r) => r.id === curr.id) || null : null));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load complaint tickets.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isAdminMode, user, onNotify]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.userName.toLowerCase().includes(q) ||
        (t.shopName || '').toLowerCase().includes(q) ||
        (t.orderNumber || '').toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
      );
    });
  }, [tickets, search, statusFilter, categoryFilter]);

  const handleAttachEvidence = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const maxBytes = (storageLimits.maxDocumentMb || 5) * 1024 * 1024;
    const nextList: ComplaintEvidenceAttachment[] = [];
    const token = await auth.currentUser?.getIdToken().catch(() => '');

    for (const file of Array.from(files).slice(0, 4)) {
      if (!/^image\/(jpeg|jpg|png|webp)$|^application\/pdf$/.test(file.type)) {
        onNotify(
          `Only JPG, PNG, WebP images or PDF files are allowed ("${file.name}").\nصرف JPG، PNG، WebP تصاویر یا PDF فائلیں منسلک کی جا سکتی ہیں۔`,
          'error'
        );
        continue;
      }
      if (file.size > maxBytes) {
        onNotify(
          `"${file.name}" exceeds the ${storageLimits.maxDocumentMb} MB limit.\nفائل "${file.name}" ${storageLimits.maxDocumentMb} MB کی حد سے بڑی ہے۔`,
          'error'
        );
        continue;
      }

      let uploadDataUrl = '';
      let uploadMime = file.type;
      let uploadSize = file.size;

      if (file.type.startsWith('image/')) {
        try {
          const compressed = await compressImageAdaptive(file, undefined, {
            maxOutputBytes: 2 * 1024 * 1024,
          });
          uploadDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('read_failed'));
            reader.readAsDataURL(compressed.compressedBlob);
          });
          uploadMime = compressed.mimeType;
          uploadSize = compressed.compressedBytes;
        } catch {
          uploadDataUrl = await fileToDataUrl(file);
        }
      } else {
        uploadDataUrl = await fileToDataUrl(file);
      }

      // 1. Prefer Multi-Cloud Storage endpoint (avoids Firestore 1 MB document limit)
      let storedUrl = '';
      if (token) {
        try {
          const resp = await fetch('/api/storage/upload', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              filename: file.name,
              mimeType: uploadMime,
              dataBase64: uploadDataUrl,
              category: 'complaint_evidence',
              shopId: user.role === 'owner' || user.role === 'employee' ? user.shopId : 'PLATFORM',
              visibility: 'private',
            }),
          });
          if (resp.ok) {
            const json = (await resp.json()) as { file?: { downloadUrl?: string } };
            if (json.file?.downloadUrl) {
              storedUrl = json.file.downloadUrl;
            }
          }
        } catch {
          storedUrl = '';
        }
      }

      // 2. Safe compact fallback only when attachment fits well inside Firestore's 1 MB document limit
      if (!storedUrl) {
        if (uploadDataUrl.length <= 220_000) {
          storedUrl = uploadDataUrl;
        } else {
          onNotify(
            `Cloud storage is not active yet, and "${file.name}" is too large to embed safely.\nکلاؤڈ اسٹوریج ابھی فعال نہیں ہے اور یہ فائل براہِ راست محفوظ کرنے کے لیے بہت بڑی ہے۔ براہِ کرم چھوٹی تصویر منتخب کریں۔`,
            'error'
          );
          continue;
        }
      }

      nextList.push({
        id: `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        url: storedUrl,
        mimeType: uploadMime,
        sizeBytes: uploadSize,
        uploadedByUid: user.id,
        uploadedByRole: user.role,
        uploadedAtUtc: new Date().toISOString(),
      });
    }
    if (nextList.length > 0) {
      setNewEvidence((prev) => [...prev, ...nextList].slice(0, 6));
    }
  };

  const handleSubmitNew = async (e: FormEvent) => {
    e.preventDefault();
    if (!newDescription.trim()) {
      onNotify('Please describe your complaint or dispute clearly.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const created = await submitComplaintTicket({
        user,
        category: newCategory,
        description: newDescription,
        orderNumber: newOrderNumber.trim() || undefined,
        shopName: newShopName.trim() || user.shopName || undefined,
        shopId: user.role === 'owner' || user.role === 'employee' ? user.shopId : undefined,
        evidence: newEvidence,
      });
      onNotify(
        `Complaint ticket ${created.ticketNumber} submitted.\nشکایت ٹکٹ نمبر ${created.ticketNumber} کامیابی سے جمع ہو گیا ہے۔`
      );
      setShowNewForm(false);
      setNewOrderNumber('');
      setNewShopName('');
      setNewDescription('');
      setNewEvidence([]);
      await loadTickets();
      setSelected(created);
    } catch (err) {
      onNotify(
        `${err instanceof Error ? err.message : 'Failed to submit complaint ticket.'}\nشکایت جمع کرانے میں ناکامی ہوئی۔`,
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleUserFollowUp = async () => {
    if (!selected || !followUpMsg.trim()) return;
    setSavingAction(true);
    try {
      await appendComplaintUserInfo({
        ticket: selected,
        user,
        message: followUpMsg,
        reopen: reopenMode,
      });
      onNotify(
        reopenMode
          ? 'Ticket reopened for review.\nٹکٹ دوبارہ جائزے کے لیے کھول دیا گیا ہے۔'
          : 'Additional information submitted.\nاضافی معلومات کامیابی سے جمع ہو گئیں۔'
      );
      setFollowUpMsg('');
      setReopenMode(false);
      await loadTickets();
    } catch (err) {
      onNotify(
        `${err instanceof Error ? err.message : 'Could not update ticket.'}\nٹکٹ اپڈیٹ نہیں ہو سکا۔`,
        'error'
      );
    } finally {
      setSavingAction(false);
    }
  };

  const handleAdminDecision = async () => {
    if (!selected || !isAdminMode) return;
    if (!adminReason.trim()) {
      onNotify(
        'Mandatory decision reason is required for the audit log.\nآڈٹ لاگ کے لیے فیصلے کی وجہ درج کرنا لازمی ہے۔',
        'error'
      );
      return;
    }
    setSavingAction(true);
    try {
      const parsedRefund = adminRefundPkr.trim() ? Number(adminRefundPkr) : undefined;
      await recordAdminComplaintDecision({
        ticket: selected,
        admin: user,
        newStatus: adminStatus,
        reason: adminReason,
        officialResponse: adminResponse,
        refundAuthorizedPkr: parsedRefund && parsedRefund > 0 ? parsedRefund : undefined,
      });
      onNotify(
        `Ticket ${selected.ticketNumber} updated to ${adminStatus}.\nٹکٹ نمبر ${selected.ticketNumber} کی حیثیت اپڈیٹ کر دی گئی ہے۔`
      );
      setAdminReason('');
      setAdminResponse('');
      setAdminRefundPkr('');
      await loadTickets();
    } catch (err) {
      onNotify(
        `${err instanceof Error ? err.message : 'Could not save decision.'}\nفیصلہ محفوظ نہیں ہو سکا۔`,
        'error'
      );
    } finally {
      setSavingAction(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildComplaintCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `muzammil-complaints-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = () => {
    exportToExcel(
      [
        {
          name: 'Complaints',
          data: filtered.map((t) => ({
            TicketNumber: t.ticketNumber,
            SubmittedPKT: formatUtcToKarachi(t.submittedAtUtc).pktDisplay,
            Status: t.status,
            Category: t.category,
            UserName: t.userName,
            UserRole: t.userRole,
            ShopName: t.shopName || '',
            OrderNumber: t.orderNumber || '',
            Description: t.description,
            RefundAuthorizedPKR: t.refundAuthorizedPkr || 0,
          })),
        },
      ],
      `muzammil-complaints-${new Date().toISOString().slice(0, 10)}`
    );
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-[#090B10] border border-[#D4AF37]/35 p-5 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center text-[#F6E27A]">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-[#F6E27A]">
              {isAdminMode
                ? 'Official Complaints & Disputes Center'
                : 'My Complaints & Dispute Tickets'}
            </h1>
            <p className="text-xs text-slate-300">
              {isAdminMode
                ? 'Review evidence, record audited decisions, authorize refunds, and export complaint reports.'
                : 'Formal ticketed dispute resolution — separate from Contact Admin and never a private chat.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdminMode && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> Excel
              </button>
            </>
          )}
          {!isAdminMode && (
            <button
              type="button"
              onClick={() => setShowNewForm(true)}
              className="h-9 px-3.5 rounded-lg bg-[#D4AF37] text-[#050608] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Submit Complaint
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadTickets()}
            className="h-9 px-3 rounded-lg border border-white/20 text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ticket #, order #, user, shop..."
            className="w-full h-9 ps-8 pe-3 rounded-lg border border-slate-300"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <Filter className="w-3.5 h-3.5 text-slate-500" />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
          >
            <option value="ALL">All Statuses</option>
            {COMPLAINT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
          >
            <option value="ALL">All Categories</option>
            {COMPLAINT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Ticket List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-900 text-[#F6E27A] uppercase text-[11px]">
              <tr>
                <th className="py-2.5 px-3">Ticket #</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Submitted By</th>
                <th className="py-2.5 px-3">Order / Shop</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Date (PKT)</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    {loading ? 'Loading complaint tickets...' : 'No complaint tickets found.'}
                  </td>
                </tr>
              ) : (
                filtered.map((tk) => (
                  <tr key={tk.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{tk.ticketNumber}</td>
                    <td className="py-2.5 px-3">{tk.category}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{tk.userName}</div>
                      <div className="text-[10px] uppercase text-slate-500">{tk.userRole}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-mono text-[11px]">{tk.orderNumber || '—'}</div>
                      <div className="text-[10px] text-slate-500">{tk.shopName || 'Platform'}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${STATUS_BADGE_MAP[tk.status]}`}>
                        {tk.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 tabular-nums">
                      {formatUtcToKarachi(tk.submittedAtUtc).pktDisplay}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setSelected(tk);
                          setAdminStatus(tk.status);
                          setReopenMode(false);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#10182D] text-[#F6E27A] font-semibold cursor-pointer"
                      >
                        {isAdminMode ? 'Review' : 'View'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* New Complaint Modal */}
      {showNewForm && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitNew}
            className="bg-white rounded-2xl border border-[#D4AF37]/40 max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="font-display text-base font-bold text-slate-900">
                Submit Formal Complaint / Dispute
              </h2>
              <button type="button" onClick={() => setShowNewForm(false)} className="p-1 text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Complaint Category *</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as ComplaintCategory)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  {COMPLAINT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Related Order # (optional)</label>
                  <input
                    value={newOrderNumber}
                    onChange={(e) => setNewOrderNumber(e.target.value)}
                    placeholder="e.g. MC-2026-123456"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Shop Name (optional)</label>
                  <input
                    value={newShopName}
                    onChange={(e) => setNewShopName(e.target.value)}
                    placeholder="Shop involved"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Description *</label>
                <textarea
                  required
                  rows={4}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Explain the issue, payment reference, or product concern clearly..."
                  className="w-full p-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Evidence Attachments (Images/PDF, max {storageLimits.maxDocumentMb} MB each)
                </label>
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer font-semibold">
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Attach Files</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,application/pdf"
                    onChange={(e) => void handleAttachEvidence(e.target.files)}
                    className="hidden"
                  />
                </label>
                {newEvidence.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {newEvidence.map((ev) => (
                      <span key={ev.id} className="px-2 py-1 rounded bg-slate-100 text-[11px] flex items-center gap-1">
                        {ev.name}
                        <button
                          type="button"
                          onClick={() => setNewEvidence((prev) => prev.filter((x) => x.id !== ev.id))}
                          className="text-rose-600 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowNewForm(false)}
                className="h-9 px-4 rounded-lg border border-slate-300 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-9 px-4 rounded-lg bg-[#10182D] text-[#F6E27A] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Submitting...' : 'Submit Ticket'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Selected Ticket Detail & Decision Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#D4AF37]/40 max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="font-mono font-bold text-[#A8821A]">{selected.ticketNumber}</div>
                <h2 className="font-display text-base font-bold text-slate-900">{selected.category}</h2>
                <p className="text-[11px] text-slate-500">
                  {selected.userName} ({selected.userRole}) · Submitted {formatUtcToKarachi(selected.submittedAtUtc).pktDisplay}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`px-2 py-1 rounded font-bold text-[10px] ${STATUS_BADGE_MAP[selected.status]}`}>
                  {selected.status}
                </span>
                <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-400 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="font-semibold text-slate-800">Description</div>
              <p className="text-slate-700 whitespace-pre-wrap">{selected.description}</p>
              {selected.orderNumber && (
                <div className="text-[11px] font-mono text-slate-600">Order Ref: {selected.orderNumber}</div>
              )}
              {typeof selected.refundAuthorizedPkr === 'number' && selected.refundAuthorizedPkr > 0 && (
                <div className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Authorized Refund: Rs. {selected.refundAuthorizedPkr.toLocaleString('en-PK')}
                </div>
              )}
            </div>

            {selected.evidence && selected.evidence.length > 0 && (
              <div className="space-y-2">
                <div className="font-semibold text-slate-800">Attached Evidence ({selected.evidence.length})</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {selected.evidence.map((ev) => {
                    const isPrivateApi = String(ev.url || '').startsWith('/api/storage/files/');
                    if (isPrivateApi) {
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={async () => {
                            try {
                              const token = await auth.currentUser?.getIdToken();
                              if (!token) {
                                onNotify(
                                  'Please sign in again to download private evidence.\nنجی ثبوت ڈاؤن لوڈ کرنے کے لیے دوبارہ سائن ان کریں۔',
                                  'error',
                                );
                                return;
                              }
                              const resp = await fetch(ev.url, {
                                headers: { Authorization: `Bearer ${token}` },
                              });
                              if (!resp.ok) {
                                throw new Error(`HTTP ${resp.status}`);
                              }
                              const blob = await resp.blob();
                              const objectUrl = URL.createObjectURL(blob);
                              const link = document.createElement('a');
                              link.href = objectUrl;
                              link.download = ev.name || 'evidence';
                              document.body.appendChild(link);
                              link.click();
                              link.remove();
                              setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
                            } catch {
                              onNotify(
                                'Could not download evidence file securely.\nثبوت کی فائل محفوظ طریقے سے ڈاؤن لوڈ نہیں ہو سکی۔',
                                'error',
                              );
                            }
                          }}
                          className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center gap-1.5 truncate text-left cursor-pointer"
                        >
                          <Paperclip className="w-3.5 h-3.5 text-[#A8821A] shrink-0" />
                          <span className="truncate">{ev.name}</span>
                        </button>
                      );
                    }
                    if (!isSafeExternalOrDataUrl(ev.url)) {
                      return (
                        <div
                          key={ev.id}
                          className="p-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 flex items-center gap-1.5 truncate"
                        >
                          <Paperclip className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{ev.name} (blocked)</span>
                        </div>
                      );
                    }
                    return (
                      <a
                        key={ev.id}
                        href={ev.url}
                        download={ev.name}
                        rel="noopener noreferrer"
                        className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center gap-1.5 truncate"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-[#A8821A] shrink-0" />
                        <span className="truncate">{ev.name}</span>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Official Responses & Info Log */}
            {selected.responses && selected.responses.length > 0 && (
              <div className="space-y-2">
                <div className="font-semibold text-slate-800">Official Ticket Log</div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {selected.responses.map((r) => (
                    <div
                      key={r.id}
                      className={`p-2.5 rounded-lg border ${
                        r.authorRole === 'super_admin'
                          ? 'bg-amber-50 border-amber-200'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex justify-between text-[10px] font-bold text-slate-600 mb-1">
                        <span>{r.authorName} ({r.authorRole === 'super_admin' ? 'Official Admin' : r.authorRole})</span>
                        <span>{formatUtcToKarachi(r.createdAtUtc).pktDisplay}</span>
                      </div>
                      <p className="text-slate-800">{r.message}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Admin Decision History */}
            {selected.decisionHistory && selected.decisionHistory.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-800">Audit Decision History</div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {selected.decisionHistory.map((d) => (
                    <div key={d.id} className="p-2 text-[11px]">
                      <span className="font-bold">{d.previousStatus} → {d.newStatus}</span> by {d.adminName} ·{' '}
                      <span className="text-slate-500">{formatUtcToKarachi(d.timestampUtc).pktDisplay}</span>
                      <div className="text-slate-700">Reason: {d.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* User Follow-up or Reopen */}
            {!isAdminMode && (
              <div className="border-t border-slate-200 pt-3 space-y-2">
                {['Resolved', 'Closed', 'Rejected'].includes(selected.status) && !reopenMode && (
                  <button
                    type="button"
                    onClick={() => setReopenMode(true)}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reopen Ticket
                  </button>
                )}
                {(selected.status === 'Information Required' || reopenMode) && (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      value={followUpMsg}
                      onChange={(e) => setFollowUpMsg(e.target.value)}
                      placeholder={
                        reopenMode
                          ? 'State why this ticket should be reopened...'
                          : 'Provide the requested additional information...'
                      }
                      className="w-full p-2.5 rounded-lg border border-slate-300"
                    />
                    <button
                      type="button"
                      disabled={savingAction}
                      onClick={() => void handleUserFollowUp()}
                      className="h-8 px-3.5 rounded-lg bg-[#10182D] text-[#F6E27A] font-bold cursor-pointer disabled:opacity-60"
                    >
                      {reopenMode ? 'Confirm Reopen' : 'Send Information'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Super Admin Decision Panel */}
            {isAdminMode && (
              <div className="border-t border-slate-200 pt-3 space-y-3 bg-slate-50 p-3 rounded-xl">
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-[#A8821A]" />
                  <span>Record Official Super Admin Decision (Audited)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Next Status</label>
                    <select
                      value={adminStatus}
                      onChange={(e) => setAdminStatus(e.target.value as ComplaintStatus)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                    >
                      {COMPLAINT_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Authorized Refund PKR (optional)</label>
                    <input
                      type="number"
                      min="0"
                      value={adminRefundPkr}
                      onChange={(e) => setAdminRefundPkr(e.target.value)}
                      placeholder="0"
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                    />
                  </div>
                </div>
                <input
                  value={adminReason}
                  onChange={(e) => setAdminReason(e.target.value)}
                  placeholder="Mandatory audit reason *"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
                <textarea
                  rows={2}
                  value={adminResponse}
                  onChange={(e) => setAdminResponse(e.target.value)}
                  placeholder="Official response visible to the customer/shopkeeper..."
                  className="w-full p-2.5 rounded-lg border border-slate-300"
                />
                <button
                  type="button"
                  disabled={savingAction}
                  onClick={() => void handleAdminDecision()}
                  className="h-9 px-4 rounded-lg bg-[#10182D] text-[#F6E27A] font-bold cursor-pointer disabled:opacity-60"
                >
                  {savingAction ? 'Saving Decision...' : 'Save Audited Decision'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
