import { useCallback, useEffect, useState, type DragEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  History,
  Lock,
  Pin,
  PinOff,
  RefreshCw,
  Star,
  Store,
} from 'lucide-react';
import {
  fetchAllMarketplaceShopsAdmin,
  fetchPinHistory,
  isShopPubliclyEligible,
  pinShopAsFeatured,
  reorderPinnedShops,
  unpinShopFromFeatured,
  updatePinnedShopLabel,
} from '../lib/feedbackAndPins';
import { isPrimarySuperAdminUser } from '../lib/firebaseAuthShop';
import { formatUtcToKarachi } from '../lib/timePkt';
import type { MarketplaceShopProfile, ShopPinHistoryEvent, User } from '../types';

interface SuperAdminFeaturedShopsPanelProps {
  user: User;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SuperAdminFeaturedShopsPanel({
  user,
  onNotify,
}: SuperAdminFeaturedShopsPanelProps) {
  const isPrimary = isPrimarySuperAdminUser(user);
  const [shops, setShops] = useState<MarketplaceShopProfile[]>([]);
  const [history, setHistory] = useState<ShopPinHistoryEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [labelDrafts, setLabelDrafts] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    if (!isPrimary) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [allShops, pinHist] = await Promise.all([
        fetchAllMarketplaceShopsAdmin(),
        fetchPinHistory(),
      ]);
      setShops(allShops);
      setHistory(pinHist);
      const drafts: Record<string, string> = {};
      for (const s of allShops) {
        drafts[s.shopId] = s.featuredLabel || 'Featured Shop';
      }
      setLabelDrafts(drafts);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load shops.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isPrimary, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!isPrimary) {
    return (
      <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-700 flex items-center gap-2.5">
        <Lock className="w-5 h-5 text-slate-500" />
        <span>Featured / Pinned Shops management is restricted exclusively to the Primary Super Admin.</span>
      </div>
    );
  }

  const pinnedEligible = shops
    .filter((s) => s.isPinned === true && isShopPubliclyEligible(s))
    .sort((a, b) => (Number(a.pinOrder ?? 9999) - Number(b.pinOrder ?? 9999)));

  const pinnedIneligible = shops.filter(
    (s) => s.isPinned === true && !isShopPubliclyEligible(s)
  );

  const unpinnedEligible = shops
    .filter((s) => s.isPinned !== true && isShopPubliclyEligible(s))
    .sort((a, b) => a.name.localeCompare(b.name));

  const handlePin = async (shop: MarketplaceShopProfile) => {
    setBusyId(shop.shopId);
    try {
      await pinShopAsFeatured(
        user,
        shop,
        pinnedEligible.length + 1,
        labelDrafts[shop.shopId] || 'Featured Shop'
      );
      onNotify(`Pinned "${shop.name}" to Featured Shops.`, 'success');
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to pin shop.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleUnpin = async (shop: MarketplaceShopProfile) => {
    setBusyId(shop.shopId);
    try {
      await unpinShopFromFeatured(user, shop);
      onNotify(`Unpinned "${shop.name}" (pin history preserved).`, 'success');
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to unpin shop.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveLabel = async (shop: MarketplaceShopProfile) => {
    setBusyId(shop.shopId);
    try {
      await updatePinnedShopLabel(user, shop, labelDrafts[shop.shopId] || 'Featured Shop');
      onNotify(`Updated featured label for "${shop.name}".`, 'success');
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update label.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const moveOrder = async (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= pinnedEligible.length || fromIdx === toIdx) return;
    const next = [...pinnedEligible];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setBusyId('reorder');
    try {
      await reorderPinnedShops(user, next);
      onNotify('Updated Featured Shop display order.', 'success');
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to reorder shops.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const onDropRow = (targetIdx: number) => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (dragIdx !== null && dragIdx !== targetIdx) {
      void moveOrder(dragIdx, targetIdx);
    }
    setDragIdx(null);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-[#0B1220] via-[#131C30] to-[#0B1220] text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Star className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h2 className="text-base font-extrabold">Featured / Pinned Shops — نمایاں دکانیں</h2>
              <p className="text-[11px] text-[#F6E27A]/90">
                Pin multiple approved active shops above ordinary listings (drag or use Up/Down arrows)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#F6E27A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Active Pinned Shops */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold text-[#0B1220] uppercase tracking-wide flex items-center gap-1.5">
              <Pin className="w-3.5 h-3.5 text-[#7A5E14]" />
              Active Pinned Shops Shown First ({pinnedEligible.length})
            </h3>
            {pinnedEligible.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                No active shops are pinned yet. Ordinary approved shops remain visible in the marketplace.
              </div>
            ) : (
              <div className="space-y-2">
                {pinnedEligible.map((s, idx) => (
                  <div
                    key={s.shopId}
                    draggable
                    onDragStart={() => setDragIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={onDropRow(idx)}
                    className="p-3.5 rounded-xl bg-[#FDFBF3] border border-[#D4AF37]/45 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <GripVertical className="w-4 h-4 text-[#7A5E14] shrink-0 cursor-grab" />
                      <span className="w-7 h-7 rounded-lg bg-[#0B1220] text-[#F6E27A] text-xs font-extrabold flex items-center justify-center tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#0B1220] truncate">{s.name}</div>
                        <div className="text-[11px] text-slate-600">
                          {s.city || 'Pakistan'} · {s.shopCode}
                          {s.shopCategory ? ` · ${s.shopCategory}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        maxLength={60}
                        value={labelDrafts[s.shopId] ?? 'Featured Shop'}
                        onChange={(e) =>
                          setLabelDrafts((p) => ({ ...p, [s.shopId]: e.target.value }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 w-36"
                        placeholder="Featured Label"
                      />
                      <button
                        type="button"
                        disabled={busyId === s.shopId}
                        onClick={() => void handleSaveLabel(s)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        Save Label
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0 || busyId === 'reorder'}
                        onClick={() => void moveOrder(idx, idx - 1)}
                        className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 cursor-pointer disabled:opacity-40"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pinnedEligible.length - 1 || busyId === 'reorder'}
                        onClick={() => void moveOrder(idx, idx + 1)}
                        className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 cursor-pointer disabled:opacity-40"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busyId === s.shopId}
                        onClick={() => void handleUnpin(s)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <PinOff className="w-3 h-3" /> Unpin
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {pinnedIneligible.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="text-xs font-bold text-amber-950">
                Auto-Hidden Pinned Shops (Suspended / Inactive / Hidden — {pinnedIneligible.length})
              </div>
              <p className="text-[11px] text-amber-900">
                These shops are automatically removed from the customer-facing Featured list while preserving pin history.
              </p>
              <div className="flex flex-wrap gap-2">
                {pinnedIneligible.map((s) => (
                  <button
                    key={s.shopId}
                    type="button"
                    onClick={() => void handleUnpin(s)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-xs font-semibold text-amber-950 cursor-pointer"
                  >
                    {s.name} ({s.status}/{s.approvalStatus}) — Unpin
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Available Approved Shops to Pin */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold text-[#0B1220] uppercase tracking-wide flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5 text-slate-600" />
              All Other Approved Active Shops ({unpinnedEligible.length})
            </h3>
            {unpinnedEligible.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                No additional approved active shops available to pin.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {unpinnedEligible.map((s) => (
                  <div
                    key={s.shopId}
                    className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0B1220] truncate">{s.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {s.city || 'Pakistan'} · {s.shopCode}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === s.shopId}
                      onClick={() => void handlePin(s)}
                      className="px-3 py-1.5 rounded-lg bg-[#0B1220] hover:bg-[#1A243A] text-[#F6E27A] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <Pin className="w-3 h-3" /> Pin
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pin Audit History */}
          <div className="space-y-2 pt-3 border-t border-slate-200">
            <h3 className="text-xs font-extrabold text-[#0B1220] uppercase tracking-wide flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[#7A5E14]" />
              Pin &amp; Reorder History ({history.length})
            </h3>
            {history.length === 0 ? (
              <div className="text-xs text-slate-500">No pin actions logged yet.</div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold">
                    <tr>
                      <th className="px-3 py-2">Action</th>
                      <th className="px-3 py-2">Shop</th>
                      <th className="px-3 py-2">Details</th>
                      <th className="px-3 py-2">Admin</th>
                      <th className="px-3 py-2">Time (PKT)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.map((h) => (
                      <tr key={h.id}>
                        <td className="px-3 py-2 font-bold capitalize">{h.action.replace('_', ' ')}</td>
                        <td className="px-3 py-2">{h.shopName}</td>
                        <td className="px-3 py-2 text-slate-600">
                          {h.notes || (h.featuredLabel ? `Label: ${h.featuredLabel}` : '—')}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{h.actorEmail || h.actorUid}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                          {formatUtcToKarachi(h.createdAtUtc).pktDisplay}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
