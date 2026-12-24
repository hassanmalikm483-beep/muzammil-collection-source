import { useEffect, useState, type FormEvent } from 'react';
import { Banknote, CalendarCheck, Clock, Edit3, History, LogIn, LogOut as LogOutIcon, Plus, ShieldAlert } from 'lucide-react';
import {
  checkInAttendance,
  checkOutAttendance,
  fetchAttendanceAuditLogs,
  fetchShopMembers,
  ownerCorrectAttendance,
  recordEmployeeSalaryInShop,
  subscribeShopAttendance,
  subscribeShopSalaries,
} from '../lib/firebaseAuthShop';
import { getKarachiTodayISO } from '../lib/dateUtils';
import { formatPKR, t } from '../i18n';
import type { AttendanceAuditLog, AttendanceRecord, EmployeeSalaryRecord, Language, User } from '../types';

interface AttendanceViewProps {
  lang: Language;
  user: User;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const STATUS_BADGES: Record<AttendanceRecord['status'], string> = {
  present: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  late: 'bg-amber-50 text-amber-700 border-amber-200',
  half_day: 'bg-sky-50 text-sky-700 border-sky-200',
  leave: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  absent: 'bg-rose-50 text-rose-700 border-rose-200',
};

export function AttendanceView({ lang, user, onNotify }: AttendanceViewProps) {
  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const [subTab, setSubTab] = useState<'attendance' | 'salaries'>('attendance');
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [salaries, setSalaries] = useState<EmployeeSalaryRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AttendanceAuditLog[]>([]);
  const [members, setMembers] = useState<User[]>([]);
  const [busy, setBusy] = useState(false);

  // Salary Form State (Owner / Super Admin)
  const [salModalOpen, setSalModalOpen] = useState(false);
  const [salForm, setSalForm] = useState({
    employeeUid: '',
    employeeName: '',
    month: getKarachiTodayISO().slice(0, 7),
    baseSalary: 0,
    bonus: 0,
    deductions: 0,
    paymentMethod: 'Easypaisa',
    status: 'paid' as 'paid' | 'pending',
    paidDate: getKarachiTodayISO(),
    notes: '',
  });

  // Owner Correction Modal
  const [correctOpen, setCorrectOpen] = useState(false);
  const [targetUid, setTargetUid] = useState('');
  const [targetName, setTargetName] = useState('');
  const [corrDate, setCorrDate] = useState(getKarachiTodayISO());
  const [corrStatus, setCorrStatus] = useState<AttendanceRecord['status']>('present');
  const [corrReason, setCorrReason] = useState('');
  const [corrNotes, setCorrNotes] = useState('');

  useEffect(() => {
    const unsubAtt = subscribeShopAttendance(user.shopId, user.id, isOwner, setRecords);
    const unsubSal = subscribeShopSalaries(user.shopId, user.id, isOwner, setSalaries);
    if (isOwner) {
      fetchShopMembers(user.shopId).then(setMembers).catch(() => {});
      fetchAttendanceAuditLogs(user.shopId).then(setAuditLogs).catch(() => {});
    }
    return () => {
      unsubAtt();
      unsubSal();
    };
  }, [user.shopId, user.id, isOwner]);

  const todayIso = getKarachiTodayISO();
  const myToday = records.find((r) => r.uid === user.id && r.date === todayIso);

  const handleCheckIn = async () => {
    setBusy(true);
    try {
      await checkInAttendance(user.shopId, user);
      onNotify('Checked in successfully (Asia/Karachi time recorded).');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Check-in failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckOut = async () => {
    setBusy(true);
    try {
      await checkOutAttendance(user.shopId, user);
      onNotify('Checked out successfully.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Check-out failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCorrection = async (e: FormEvent) => {
    e.preventDefault();
    if (!targetUid || !corrReason.trim()) {
      onNotify('Select employee and provide a mandatory audit reason.', 'error');
      return;
    }
    setBusy(true);
    try {
      await ownerCorrectAttendance(user.shopId, user, {
        targetUid,
        targetName,
        date: corrDate,
        status: corrStatus,
        reason: corrReason.trim(),
        notes: corrNotes.trim(),
      });
      setCorrectOpen(false);
      setCorrReason('');
      setCorrNotes('');
      onNotify('Attendance updated & audit log recorded.');
      fetchAttendanceAuditLogs(user.shopId).then(setAuditLogs).catch(() => {});
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Correction failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordSalary = async (e: FormEvent) => {
    e.preventDefault();
    if (!salForm.employeeUid) {
      onNotify('Select an employee first.', 'error');
      return;
    }
    setBusy(true);
    try {
      await recordEmployeeSalaryInShop(user.shopId, user, salForm);
      setSalModalOpen(false);
      onNotify('Employee salary record saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save salary record.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#090B10] flex items-center gap-2">
            <CalendarCheck className="w-5 h-5 text-amber-600" />
            <span>{subTab === 'salaries' ? 'Employee Salaries & Payroll' : t(lang, 'navAttendance')}</span>
          </h2>
          <p className="text-xs text-slate-500">
            Real-time check-in/check-out &amp; payroll history synced cleanly across devices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
            <button
              type="button"
              onClick={() => setSubTab('attendance')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${subTab === 'attendance' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
            >
              Attendance
            </button>
            <button
              type="button"
              onClick={() => setSubTab('salaries')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${subTab === 'salaries' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
            >
              Salaries ({salaries.length})
            </button>
          </div>

          {isOwner && subTab === 'attendance' && (
            <button
              type="button"
              onClick={() => {
                const emp = members.find((m) => m.id !== user.id && m.status !== 'removed') || members[0];
                if (emp) {
                  setTargetUid(emp.id);
                  setTargetName(emp.name);
                }
                setCorrectOpen(true);
              }}
              className="h-10 px-4 rounded-lg bg-[#0F172A] text-[#D4AF37] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
              <span>Correct / Mark Attendance</span>
            </button>
          )}

          {isOwner && subTab === 'salaries' && (
            <button
              type="button"
              onClick={() => {
                const emp = members.find((m) => m.role === 'employee' && m.status !== 'removed') || members[0];
                setSalForm((prev) => ({
                  ...prev,
                  employeeUid: emp?.id || '',
                  employeeName: emp?.name || '',
                }));
                setSalModalOpen(true);
              }}
              className="h-10 px-4 rounded-lg bg-[#0F172A] text-[#D4AF37] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Record Salary</span>
            </button>
          )}
        </div>
      </div>

      {/* Self Check-In / Check-Out Card */}
      <div className="bg-[#090B10] text-white border border-[#D4AF37]/35 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-widest text-[#D4AF37]">Today (PKT): {todayIso}</div>
          <div className="text-lg font-bold mt-1">{user.name}</div>
          <div className="text-xs text-slate-300 mt-1 flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-emerald-400" />
              Check-In: {myToday?.checkInPkt || 'Not checked in yet'}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              Check-Out: {myToday?.checkOutPkt || 'Pending'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {!myToday?.checkInUtc && (
            <button
              type="button"
              disabled={busy}
              onClick={handleCheckIn}
              className="h-11 px-5 rounded-xl bg-gradient-to-r from-[#F6E27A] via-[#D4AF37] to-[#B8891B] text-[#050608] font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <LogIn className="w-4 h-4" />
              <span>Check In Now</span>
            </button>
          )}
          {myToday?.checkInUtc && !myToday?.checkOutUtc && (
            <button
              type="button"
              disabled={busy}
              onClick={handleCheckOut}
              className="h-11 px-5 rounded-xl bg-white/10 border border-[#D4AF37]/40 hover:bg-white/20 text-[#F6E27A] font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <LogOutIcon className="w-4 h-4" />
              <span>Check Out</span>
            </button>
          )}
          {myToday?.checkOutUtc && (
            <span className="px-3.5 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-semibold">
              Shift Completed
            </span>
          )}
        </div>
      </div>

      {subTab === 'attendance' && (
        <>
          {/* Attendance History Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">
                {isOwner ? 'Shop Attendance Register' : 'My Attendance History'} ({records.length})
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <tr>
                    <th className="py-3 px-4">Date (PKT)</th>
                    <th className="py-3 px-4">Staff Member</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Check-In (PKT)</th>
                    <th className="py-3 px-4">Check-Out (PKT)</th>
                    <th className="py-3 px-4">Notes / Correction</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {records.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400">
                        {t(lang, 'noRecords')}
                      </td>
                    </tr>
                  ) : (
                    records.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{r.date}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-800">{r.employeeName}</td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold uppercase ${
                              STATUS_BADGES[r.status] || STATUS_BADGES.present
                            }`}
                          >
                            {r.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 tabular-nums text-slate-600">{r.checkInPkt || '-'}</td>
                        <td className="py-2.5 px-4 tabular-nums text-slate-600">{r.checkOutPkt || '-'}</td>
                        <td className="py-2.5 px-4 text-slate-500">
                          {r.notes || '-'}
                          {r.correctedByName && (
                            <div className="text-[10px] text-amber-700 font-medium">
                              Corrected by {r.correctedByName}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Immutable Audit Trail (Owner Only) */}
          {isOwner && auditLogs.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <History className="w-4 h-4 text-amber-600" />
                <span>Attendance Correction Audit Trail</span>
              </div>
              <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                {auditLogs.map((log) => (
                  <div key={log.id} className="px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-900">{log.targetName}</span> ({log.date}):{' '}
                      <span className="text-slate-500">{log.previousStatus}</span> →{' '}
                      <span className="font-semibold text-amber-700">{log.newStatus}</span>
                      <div className="text-[11px] text-slate-500">Reason: {log.reason}</div>
                    </div>
                    <div className="text-[11px] text-slate-400">By {log.actorName}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {subTab === 'salaries' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Banknote className="w-4 h-4 text-amber-600" />
              {isOwner ? 'Shop Salary & Payroll Ledger (All Historical Staff Preserved)' : 'My Salary History'} ({salaries.length})
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Month</th>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4 text-right">Base Salary</th>
                  <th className="py-3 px-4 text-right">Bonus</th>
                  <th className="py-3 px-4 text-right">Deductions</th>
                  <th className="py-3 px-4 text-right">Net Payable</th>
                  <th className="py-3 px-4">Method &amp; Status</th>
                  <th className="py-3 px-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {salaries.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      {t(lang, 'noRecords')}
                    </td>
                  </tr>
                ) : (
                  salaries.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{s.salaryMonth}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-800">{s.employeeName}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{formatPKR(s.baseSalary)}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-emerald-700">{formatPKR(s.bonus)}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-rose-700">{formatPKR(s.deductions)}</td>
                      <td className="py-2.5 px-4 text-right font-bold text-slate-900 tabular-nums">{formatPKR(s.netPaid)}</td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            s.status === 'paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {s.status} · {s.paymentMethod}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">{s.notes || s.paidDate || '-'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Owner Correction Modal */}
      {correctOpen && isOwner && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <form onSubmit={handleCorrection} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3.5 shadow-2xl">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ShieldAlert className="w-5 h-5 text-amber-600" />
              <span>Audited Attendance Correction</span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Staff Member</label>
              <select
                value={targetUid}
                onChange={(e) => {
                  setTargetUid(e.target.value);
                  const found = members.find((m) => m.id === e.target.value);
                  setTargetName(found?.name || '');
                }}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                required
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.role})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Date</label>
                <input
                  type="date"
                  value={corrDate}
                  onChange={(e) => setCorrDate(e.target.value)}
                  className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Status</label>
                <select
                  value={corrStatus}
                  onChange={(e) => setCorrStatus(e.target.value as AttendanceRecord['status'])}
                  className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                >
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="half_day">Half Day</option>
                  <option value="leave">Leave</option>
                  <option value="absent">Absent</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Mandatory Audit Reason *</label>
              <input
                type="text"
                required
                value={corrReason}
                onChange={(e) => setCorrReason(e.target.value)}
                placeholder="e.g., Forgot to check in during morning rush"
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
              <input
                type="text"
                value={corrNotes}
                onChange={(e) => setCorrNotes(e.target.value)}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCorrectOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-lg bg-[#0F172A] text-[#D4AF37] text-xs font-bold disabled:opacity-60"
              >
                {busy ? 'Saving...' : 'Save Audited Correction'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Employee Salary Modal */}
      {salModalOpen && isOwner && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <form onSubmit={handleRecordSalary} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3.5 shadow-2xl">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Banknote className="w-5 h-5 text-amber-600" />
              <span>Record Employee Salary</span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Staff Member</label>
              <select
                value={salForm.employeeUid}
                onChange={(e) => {
                  const found = members.find((m) => m.id === e.target.value);
                  setSalForm((prev) => ({
                    ...prev,
                    employeeUid: e.target.value,
                    employeeName: found?.name || '',
                  }));
                }}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                required
              >
                <option value="">Select Employee</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.role} · {m.status})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Salary Month</label>
                <input
                  type="month"
                  value={salForm.month}
                  onChange={(e) => setSalForm({ ...salForm, month: e.target.value })}
                  className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Base Salary (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={salForm.baseSalary}
                  onChange={(e) => setSalForm({ ...salForm, baseSalary: Number(e.target.value) })}
                  className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Bonus (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={salForm.bonus}
                  onChange={(e) => setSalForm({ ...salForm, bonus: Number(e.target.value) })}
                  className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Deductions (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={salForm.deductions}
                  onChange={(e) => setSalForm({ ...salForm, deductions: Number(e.target.value) })}
                  className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
                <select
                  value="Easypaisa"
                  onChange={() => setSalForm({ ...salForm, paymentMethod: 'Easypaisa' })}
                  className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white font-semibold"
                >
                  <option value="Easypaisa">Easypaisa (03028808901 · Hassan Ayoub)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Status</label>
                <select
                  value={salForm.status}
                  onChange={(e) => setSalForm({ ...salForm, status: e.target.value as 'paid' | 'pending' })}
                  className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                >
                  <option value="paid">Paid</option>
                  <option value="pending">Pending</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
              <input
                type="text"
                value={salForm.notes}
                onChange={(e) => setSalForm({ ...salForm, notes: e.target.value })}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSalModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-lg bg-[#0F172A] text-[#D4AF37] text-xs font-bold disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Saving...' : 'Save Salary'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
