import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  MousePointerClick,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  fetchAllReferralsAndEventsForAdmin,
  formatRoleLabel,
  reviewReferralAsAdmin,
  type AdminReferralDashboardData,
} from '../lib/referrals';
import type { ReferralStatus, User, UserReferralRecord } from '../types';

interface SuperAdminReferralsPanelProps {
  adminUser: User;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const STATUS_BADGE: Record<ReferralStatus, { label: string; cls: string }> = {
  registered: { label: 'Registered', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
  verified: { label: 'Verified', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  suspicious: { label: 'Suspicious', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  reward_approved: { label: 'Reward Approved', cls: 'bg-[#FEF9C3] text-[#854D0E] border-[#EAB308]' },
  blocked: { label: 'Blocked', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
};

export function SuperAdminReferralsPanel({ adminUser, onNotify }: SuperAdminReferralsPanelProps) {
  const [data, setData] = useState<AdminReferralDashboardData>({
    totalShares: 0,
    totalClicks: 0,
    totalRegistrations: 0,
    referrals: [],
    events: [],
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ReferralStatus>('all');
  const [reviewTarget, setReviewTarget] = useState<UserReferralRecord | null>(null);
  const [nextStatus, setNextStatus] = useState<ReferralStatus>('verified');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const loadReferrals = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAllReferralsAndEventsForAdmin();
      setData(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load referral records.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadReferrals();
  }, [loadReferrals]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.referrals.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.referralCode.toLowerCase().includes(q) ||
        r.referrerName.toLowerCase().includes(q) ||
        r.referrerUid.toLowerCase().includes(q) ||
        r.referredName.toLowerCase().includes(q) ||
        r.referredUid.toLowerCase().includes(q) ||
        r.referredRole.toLowerCase().includes(q)
      );
    });
  }, [data.referrals, search, statusFilter]);

  const handleConfirmReview = async () => {
    if (!reviewTarget) return;
    if (!reason.trim()) {
      onNotify('Please enter an audit reason for this referral status update.', 'error');
      return;
    }
    setBusy(true);
    try {
      await reviewReferralAsAdmin({
        admin: adminUser,
        referral: reviewTarget,
        nextStatus,
        reason,
      });
      onNotify(`Referral status updated to ${nextStatus.replace('_', ' ')}.`);
      setReviewTarget(null);
      setReason('');
      await loadReferrals();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update referral record.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-[#080A0F] border border-[#D4AF37]/40 p-5 text-white flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#D4AF37]">
            Universal Referral &amp; App Sharing Management
          </h2>
          <p className="text-xs text-slate-300" dir="ltr">
            Live Firestore analytics for shares, clicks, registrations, and audited anti-abuse review.
          </p>
          <p className="text-xs text-[#F6E27A] mt-0.5" dir="rtl">
            ایپ شیئرنگ، لنک کلکس، ریفرل رجسٹریشنز اور مشکوک سرگرمیوں کا لائیو ریکارڈ اور آڈٹ کنٹرول
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReferrals()}
          disabled={loading}
          className="h-9 px-3.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#10182D] text-[#D4AF37] flex items-center justify-center shrink-0">
            <Share2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total App Shares
            </div>
            <div className="text-2xl font-black text-[#10182D] tabular-nums">
              {data.totalShares.toLocaleString()}
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sky-100 text-sky-800 flex items-center justify-center shrink-0">
            <MousePointerClick className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Referral Clicks
            </div>
            <div className="text-2xl font-black text-[#10182D] tabular-nums">
              {data.totalClicks.toLocaleString()}
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
            <UserPlus className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Registrations via Referrals
            </div>
            <div className="text-2xl font-black text-[#10182D] tabular-nums">
              {data.totalRegistrations.toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center gap-3 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search referrer, new user, UID, role, or referral code..."
            className="w-full h-10 ps-9 pe-3 rounded-xl border border-slate-300 text-xs"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | ReferralStatus)}
          className="h-10 px-3 rounded-xl border border-slate-300 bg-white font-semibold text-[#10182D]"
        >
          <option value="all">All Statuses</option>
          <option value="registered">Registered</option>
          <option value="verified">Verified</option>
          <option value="suspicious">Suspicious</option>
          <option value="reward_approved">Reward Approved</option>
          <option value="blocked">Blocked</option>
        </select>
      </div>

      {/* Referral Registrations Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="bg-[#10182D] text-white text-[11px] uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 text-start">Referrer (Name &amp; UID)</th>
                <th className="px-4 py-3 text-start">New Registered User (Name &amp; UID)</th>
                <th className="px-4 py-3 text-start">Role</th>
                <th className="px-4 py-3 text-start">Code</th>
                <th className="px-4 py-3 text-start">Date / Time (PKT)</th>
                <th className="px-4 py-3 text-start">Status</th>
                <th className="px-4 py-3 text-end">Audit Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Loading referral records from Firestore...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No referral registrations found matching this filter.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const badge = STATUS_BADGE[r.status] || STATUS_BADGE.registered;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <div className="font-bold text-[#10182D]">{r.referrerName}</div>
                        <div className="font-mono text-[10px] text-slate-500">{r.referrerUid}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-[#10182D]">{r.referredName}</div>
                        <div className="font-mono text-[10px] text-slate-500">{r.referredUid}</div>
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-700">
                        {formatRoleLabel(r.referredRole)}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] font-bold text-[#A8821A]">
                        {r.referralCode}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-600">
                        {r.createdAtPkt}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {r.reviewReason && (
                          <div className="text-[10px] text-slate-500 mt-1 max-w-[180px] truncate" title={r.reviewReason}>
                            {r.reviewReason}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-end">
                        <button
                          type="button"
                          onClick={() => {
                            setReviewTarget(r);
                            setNextStatus(r.status === 'suspicious' ? 'blocked' : 'verified');
                            setReason('');
                          }}
                          className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-bold text-[#10182D] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-[#A8821A]" />
                          <span>Review</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audited Referral Review Modal */}
      {reviewTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setReviewTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 space-y-4 text-xs shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#10182D]">Review Referral Record</h3>
                <p className="text-[11px] text-slate-500 font-mono">{reviewTarget.referralCode}</p>
              </div>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
              <div>
                <span className="text-slate-500">Referrer:</span>{' '}
                <strong>{reviewTarget.referrerName}</strong>{' '}
                <span className="font-mono text-[10px] text-slate-500">({reviewTarget.referrerUid})</span>
              </div>
              <div>
                <span className="text-slate-500">Registered User:</span>{' '}
                <strong>{reviewTarget.referredName}</strong>{' '}
                <span className="font-mono text-[10px] text-slate-500">({reviewTarget.referredUid})</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'verified', label: 'Verify', icon: CheckCircle2 },
                  { id: 'reward_approved', label: 'Approve Reward', icon: ShieldCheck },
                  { id: 'suspicious', label: 'Flag Suspicious', icon: AlertTriangle },
                  { id: 'blocked', label: 'Block Referral', icon: Ban },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = nextStatus === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setNextStatus(opt.id)}
                    className={`h-10 px-3 rounded-xl border font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      active
                        ? 'bg-[#10182D] border-[#10182D] text-[#D4AF37]'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1">
              <label className="font-bold text-[#10182D]">Mandatory Audit Reason</label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain why this referral is being verified, flagged suspicious, rewarded, or blocked..."
                className="w-full p-2.5 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="h-9 px-4 rounded-xl border border-slate-300 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmReview()}
                className="h-9 px-4 rounded-xl bg-[#D4AF37] text-[#080A0F] font-extrabold cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Saving...' : 'Save Audit Decision'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
