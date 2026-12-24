import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Lock,
  MessageSquareHeart,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import {
  fetchAllPrivateFeedbackPrimaryAdmin,
  replyToPrivateFeedback,
  updateFeedbackStatusOrNotes,
} from '../lib/feedbackAndPins';
import { isPrimarySuperAdminUser } from '../lib/firebaseAuthShop';
import { formatUtcToKarachi } from '../lib/timePkt';
import type {
  PrivateFeedbackRecord,
  PrivateFeedbackStatus,
  User,
} from '../types';

const STATUS_LIST: readonly PrivateFeedbackStatus[] = [
  'New',
  'Under Review',
  'Accepted',
  'Rejected',
  'In Progress',
  'Implemented',
  'Completed',
  'Archived',
] as const;

interface SuperAdminPrivateFeedbackPanelProps {
  user: User;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SuperAdminPrivateFeedbackPanel({
  user,
  onNotify,
}: SuperAdminPrivateFeedbackPanelProps) {
  const isPrimary = isPrimarySuperAdminUser(user);
  const [items, setItems] = useState<PrivateFeedbackRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PrivateFeedbackStatus>('ALL');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadFeedback = useCallback(async () => {
    if (!isPrimary) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const rows = await fetchAllPrivateFeedbackPrimaryAdmin();
      setItems(rows);
      const notes: Record<string, string> = {};
      for (const r of rows) {
        notes[r.id] = r.internalNotes || '';
      }
      setNoteDrafts(notes);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load private feedback.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isPrimary, onNotify]);

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (statusFilter !== 'ALL' && it.status !== statusFilter) return false;
      if (!q) return true;
      return `${it.senderName} ${it.senderRole} ${it.senderShopName || ''} ${it.category} ${it.message}`
        .toLowerCase()
        .includes(q);
    });
  }, [items, search, statusFilter]);

  if (!isPrimary) {
    return (
      <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-700 flex items-center gap-2.5">
        <Lock className="w-5 h-5 text-slate-500" />
        <span>Private Feedback &amp; Suggestions inbox is restricted exclusively to the Primary Super Admin.</span>
      </div>
    );
  }

  const handleReply = async (item: PrivateFeedbackRecord) => {
    const text = (replyDrafts[item.id] || '').trim();
    if (!text) return;
    setBusyId(item.id);
    try {
      await replyToPrivateFeedback(user, item, text);
      setReplyDrafts((p) => ({ ...p, [item.id]: '' }));
      onNotify('Private reply sent with bilingual notification.', 'success');
      await loadFeedback();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to send reply.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (
    item: PrivateFeedbackRecord,
    nextStatus: PrivateFeedbackStatus
  ) => {
    setBusyId(item.id);
    try {
      await updateFeedbackStatusOrNotes(user, item, { status: nextStatus });
      onNotify(`Status updated to ${nextStatus}.`, 'success');
      await loadFeedback();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveNotes = async (item: PrivateFeedbackRecord) => {
    setBusyId(item.id);
    try {
      await updateFeedbackStatusOrNotes(user, item, {
        internalNotes: noteDrafts[item.id] || '',
      });
      onNotify('Private internal note saved.', 'success');
      await loadFeedback();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save note.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-[#0B1220] via-[#131C30] to-[#0B1220] text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <MessageSquareHeart className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h2 className="text-base font-extrabold">
                Private Feedback &amp; Suggestions — صارفین کی آراء
              </h2>
              <p className="text-[11px] text-[#F6E27A]/90">
                Primary Super Admin Exclusive Inbox ({items.length} total submissions)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadFeedback()}
            className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#F6E27A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex flex-wrap gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search feedback, sender, role, or shop..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | PrivateFeedbackStatus)}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
            >
              <option value="ALL">All Statuses</option>
              {STATUS_LIST.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>

          {filtered.length === 0 ? (
            <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
              No private feedback entries match the current filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-extrabold text-[#0B1220]">
                        {item.senderName}{' '}
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 capitalize ml-1">
                          {item.senderRole}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {item.senderShopName ? `${item.senderShopName} · ` : ''}
                        {item.category.replace('_', ' ')} · {formatUtcToKarachi(item.createdAtUtc).pktDisplay}
                      </div>
                    </div>
                    <select
                      disabled={busyId === item.id}
                      value={item.status}
                      onChange={(e) =>
                        void handleStatusChange(item, e.target.value as PrivateFeedbackStatus)
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#0B1220] text-[#F6E27A] text-xs font-bold cursor-pointer"
                    >
                      {STATUS_LIST.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>

                  <p className="text-sm text-slate-900 whitespace-pre-wrap bg-white p-3 rounded-lg border border-slate-200">
                    {item.message}
                  </p>

                  {item.photoDataUrl && (
                    <img
                      src={item.photoDataUrl}
                      alt="Submitted feedback photo"
                      className="w-40 h-40 object-cover rounded-xl border border-slate-300"
                    />
                  )}

                  {/* Internal Private Notes */}
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={noteDrafts[item.id] ?? ''}
                      onChange={(e) =>
                        setNoteDrafts((p) => ({ ...p, [item.id]: e.target.value }))
                      }
                      placeholder="Private internal admin note (never shown to sender)..."
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void handleSaveNotes(item)}
                      className="px-3 py-2 rounded-lg bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      Save Note
                    </button>
                  </div>

                  {/* Reply Thread */}
                  {item.replies && item.replies.length > 0 && (
                    <div className="space-y-1.5">
                      {item.replies.map((rep) => (
                        <div key={rep.id} className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-950">
                          <div className="font-bold text-[10px] text-emerald-800">
                            Super Admin Reply · {formatUtcToKarachi(rep.createdAtUtc).pktDisplay}
                          </div>
                          <p className="mt-0.5 whitespace-pre-wrap">{rep.message}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Send Private Reply */}
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={replyDrafts[item.id] ?? ''}
                      onChange={(e) =>
                        setReplyDrafts((p) => ({ ...p, [item.id]: e.target.value }))
                      }
                      placeholder="Write a private reply to this user (sends bilingual notification)..."
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-[#D4AF37]/60 bg-white text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      disabled={busyId === item.id || !(replyDrafts[item.id] || '').trim()}
                      onClick={() => void handleReply(item)}
                      className="px-3.5 py-2 rounded-lg bg-[#D4AF37] text-[#050608] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" /> Reply
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
