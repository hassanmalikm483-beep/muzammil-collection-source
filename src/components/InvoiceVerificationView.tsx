import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileText,
  RefreshCw,
  ShieldCheck,
  Store,
  XCircle,
} from 'lucide-react';
import { verifyInvoiceByRef } from '../lib/invoiceVerification';
import { formatDDMMYYYY } from '../lib/dateUtils';
import { formatMoneyWithCurrency } from '../lib/printSystem';
import type { InvoiceVerificationSnapshot } from '../types';

interface InvoiceVerificationViewProps {
  verificationRef: string;
  invoiceHint?: string;
  onBack?: () => void;
}

export function InvoiceVerificationView({
  verificationRef,
  invoiceHint,
  onBack,
}: InvoiceVerificationViewProps) {
  const [loading, setLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<InvoiceVerificationSnapshot | null>(null);
  const [source, setSource] = useState<'backend_verified' | 'firestore_verified' | 'not_found'>('not_found');
  const [integrityCode, setIntegrityCode] = useState('');
  const [error, setError] = useState('');

  const runCheck = async () => {
    setLoading(true);
    setError('');
    const res = await verifyInvoiceByRef(verificationRef);
    setSnapshot(res.snapshot);
    setSource(res.source);
    setIntegrityCode(res.integrityCode || '');
    if (!res.ok) {
      setError(res.error || 'Could not verify this invoice.');
    }
    setLoading(false);
  };

  useEffect(() => {
    void runCheck();
  }, [verificationRef]);

  const statusConfig =
    snapshot?.status === 'cancelled'
      ? {
          bg: 'bg-rose-50 border-rose-300 text-rose-800',
          icon: XCircle,
          title: 'CANCELLED INVOICE / منسوخ شدہ انوائس',
          desc: 'This invoice has been marked as cancelled by the shop owner.',
        }
      : snapshot?.status === 'corrected'
        ? {
            bg: 'bg-amber-50 border-amber-300 text-amber-900',
            icon: AlertTriangle,
            title: 'CORRECTED INVOICE / تصحیح شدہ انوائس',
            desc: 'This invoice reflects the latest owner-approved correction.',
          }
        : {
            bg: 'bg-emerald-50 border-emerald-300 text-emerald-800',
            icon: CheckCircle2,
            title: 'VERIFIED VALID INVOICE / تصدیق شدہ درست انوائس',
            desc: 'Verified directly against the official Muzammil Collection record.',
          };

  const StatusIcon = statusConfig.icon;

  return (
    <div className="min-h-screen bg-[#080A0F] py-8 px-4 flex items-center justify-center">
      <div className="w-full max-w-xl bg-white rounded-2xl border border-[#D4AF37]/50 shadow-2xl overflow-hidden">
        <div className="bg-[#10182D] text-white p-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#D6AF37]/20 border border-[#D6AF37]/50 flex items-center justify-center text-[#D6AF37]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display font-bold text-base text-[#F6E27A]">
                Invoice Verification
              </h1>
              <p className="text-[11px] text-slate-300">
                MUZAMMIL COLLECTION · Official Receipt Check
              </p>
            </div>
          </div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
          )}
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">
                Verification Reference
              </div>
              <div className="font-mono font-bold text-slate-900 text-xs break-all">
                {verificationRef || '—'}
              </div>
              {invoiceHint && (
                <div className="text-[11px] text-slate-600">Invoice Hint: {invoiceHint}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void runCheck()}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Re-verify
            </button>
          </div>

          {loading && (
            <div className="py-10 text-center text-slate-600 space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#A8821A]" />
              <div>Verifying invoice from backend...</div>
            </div>
          )}

          {!loading && error && !snapshot && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 space-y-1.5">
              <div className="font-bold flex items-center gap-1.5">
                <XCircle className="w-4 h-4" />
                Verification Failed
              </div>
              <p>{error}</p>
              <p className="text-[11px] text-rose-700" dir="rtl">
                یہ انوائس تصدیق نہیں ہو سکی۔ براہِ کرم متعلقہ دکان سے رابطہ کریں۔
              </p>
            </div>
          )}

          {!loading && snapshot && (
            <div className="space-y-4">
              <div className={`p-3.5 rounded-xl border flex items-start gap-2.5 ${statusConfig.bg}`}>
                <StatusIcon className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-xs">{statusConfig.title}</div>
                  <div className="text-[11px] opacity-90">{statusConfig.desc}</div>
                  <div className="text-[10px] opacity-75 mt-1 font-mono">
                    Source: {source === 'backend_verified' ? 'Backend Ledger Verified' : 'Cloud Record Verified'}
                    {integrityCode ? ` · Seal: ${integrityCode}` : ''}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                    <Store className="w-3 h-3" /> Shop
                  </div>
                  <div className="font-bold text-slate-900">{snapshot.shopName}</div>
                  {snapshot.shopCode && (
                    <div className="font-mono text-[10px] text-slate-600">{snapshot.shopCode}</div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center justify-end gap-1">
                    <FileText className="w-3 h-3" /> Invoice #
                  </div>
                  <div className="font-mono font-bold text-slate-900">{snapshot.invoiceNumber}</div>
                  <div className="text-[10px] text-slate-600">
                    {snapshot.txDate ? formatDDMMYYYY(snapshot.txDate) : '—'}
                    {snapshot.txTime ? ` · ${snapshot.txTime} PKT` : ''}
                  </div>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#10182D] text-[#F6E27A] text-[10px] uppercase">
                    <tr>
                      <th className="py-2 px-3">Product</th>
                      <th className="py-2 px-2 text-right">Qty</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snapshot.items.map((it, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 font-medium text-slate-900">{it.productName}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{it.quantity}</td>
                        <td className="py-2 px-3 text-right tabular-nums font-semibold">
                          {formatMoneyWithCurrency(it.lineTotal, snapshot.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 space-y-1">
                <div className="flex justify-between font-bold text-slate-900 text-sm">
                  <span>Total Bill Amount</span>
                  <span className="tabular-nums">
                    {formatMoneyWithCurrency(snapshot.finalPayable, snapshot.currency)}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-800 font-semibold">
                  <span>Paid Amount</span>
                  <span className="tabular-nums">
                    {formatMoneyWithCurrency(snapshot.amountReceived, snapshot.currency)}
                  </span>
                </div>
                <div
                  className={`flex justify-between font-bold ${
                    snapshot.remainingBalance > 0 ? 'text-rose-700' : 'text-slate-700'
                  }`}
                >
                  <span>Remaining Balance</span>
                  <span className="tabular-nums">
                    {formatMoneyWithCurrency(snapshot.remainingBalance, snapshot.currency)}
                  </span>
                </div>
              </div>

              <p className="text-[10px] text-slate-500 text-center">
                Privacy notice: Personal contact numbers, employee emails, and internal credentials are never included in QR codes or public verification pages.
              </p>
            </div>
          )}

          <div className="border-t border-slate-200 pt-3 text-center space-y-0.5">
            <div className="font-display font-bold text-[#10182D] tracking-wide">
              MUZAMMIL COLLECTION
            </div>
            <div className="text-[10px] text-slate-500">Official Verified Invoice Portal</div>
          </div>
        </div>
      </div>
    </div>
  );
}
