import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  Trash2,
  UserCircle2,
  X,
} from 'lucide-react';
import {
  changeCurrentUserPassword,
  getCurrentAuthProviderInfo,
  isSyntheticAuthEmail,
  sendPasswordResetEmailForUser,
  validatePasswordStrength,
} from '../lib/firebaseAuthShop';
import {
  getAccountSaveDecision,
  isPasswordCredentialApiSupported,
  preventAutoSilentSignIn,
  readSavedAccountHints,
  removeSavedAccountHint,
  saveCredentialsWithConsent,
  setAccountSaveDecision,
  upsertSavedAccountHint,
  type SavedAccountHint,
} from '../lib/credentialManager';
import { DEFAULT_COUNTRY } from '../lib/worldCountries';
import { t } from '../i18n';
import type { Language, User } from '../types';
import { CountrySelector } from './CountrySelector';
import { LanguageSelector } from './LanguageSelector';

interface UserProfileModalProps {
  isOpen: boolean;
  user: User;
  shopTitle: string;
  lang: Language;
  onSelectLanguage: (nextLang: Language) => void | Promise<void>;
  onUpdateCountry: (countryIso: string) => void | Promise<void>;
  onUpdateSavePreference: (enabled: boolean) => Promise<void>;
  onClose: () => void;
  onLogout: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type ProfileSectionTab = 'overview' | 'password' | 'forgot' | 'preferences';

function getPasswordChecks(pw: string) {
  return {
    length: pw.length >= 8,
    lower: /[a-z]/.test(pw),
    upper: /[A-Z]/.test(pw),
    digit: /[0-9]/.test(pw),
  };
}

export function UserProfileModal({
  isOpen,
  user,
  shopTitle,
  lang,
  onSelectLanguage,
  onUpdateCountry,
  onUpdateSavePreference,
  onClose,
  onLogout,
  onNotify,
}: UserProfileModalProps) {
  const [section, setSection] = useState<ProfileSectionTab>('overview');
  const [pwdForm, setPwdForm] = useState({ current: '', next: '', confirm: '' });
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [changingPwd, setChangingPwd] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');

  const registeredEmail =
    user.contactEmail || (!isSyntheticAuthEmail(user.email) ? user.email : '') || '';
  const loginHintIdentifier = registeredEmail || user.phone || user.id;

  const [resetEmailInput, setResetEmailInput] = useState(registeredEmail);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetSuccess, setResetSuccess] = useState('');

  const [saveLoginEnabled, setSaveLoginEnabled] = useState<boolean>(() => {
    const decision = getAccountSaveDecision(loginHintIdentifier);
    if (decision === 'saved') return true;
    if (decision === 'not_now') return false;
    return Boolean(user.saveLoginPreference);
  });
  const [savedHints, setSavedHints] = useState<SavedAccountHint[]>(() => readSavedAccountHints());
  const [prefFeedback, setPrefFeedback] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setResetEmailInput(registeredEmail);
    setPwdError('');
    setPwdSuccess('');
    setResetError('');
    setResetSuccess('');
    setPrefFeedback('');
    setSavedHints(readSavedAccountHints());
    const decision = getAccountSaveDecision(loginHintIdentifier);
    if (decision === 'saved') {
      setSaveLoginEnabled(true);
    } else if (decision === 'not_now') {
      setSaveLoginEnabled(false);
    } else {
      setSaveLoginEnabled(Boolean(user.saveLoginPreference));
    }
  }, [isOpen, registeredEmail, loginHintIdentifier, user.saveLoginPreference]);

  if (!isOpen) return null;

  const providerInfo = getCurrentAuthProviderInfo();
  const pwChecks = getPasswordChecks(pwdForm.next);
  const confirmMatches = Boolean(pwdForm.confirm) && pwdForm.next === pwdForm.confirm;

  const handleChangePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');

    if (!pwdForm.current) {
      setPwdError('Please enter your current password.');
      return;
    }
    const policy = validatePasswordStrength(pwdForm.next);
    if (!policy.valid) {
      setPwdError(policy.message || t(lang, 'passwordStrengthHint'));
      return;
    }
    if (pwdForm.next !== pwdForm.confirm) {
      setPwdError('New Password and Confirm New Password do not match.');
      return;
    }

    setChangingPwd(true);
    try {
      await changeCurrentUserPassword(pwdForm.current, pwdForm.next);
      if (saveLoginEnabled) {
        await saveCredentialsWithConsent({
          id: loginHintIdentifier,
          password: pwdForm.next,
          name: user.name,
        });
      }
      setPwdForm({ current: '', next: '', confirm: '' });
      setShowCurrentPw(false);
      setShowNewPw(false);
      setShowConfirmPw(false);
      const okMsg = 'Your password has been changed successfully.';
      setPwdSuccess(okMsg);
      onNotify(okMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update password.';
      setPwdError(msg);
      onNotify(msg, 'error');
    } finally {
      setChangingPwd(false);
    }
  };

  const handleSendResetEmail = async (e: FormEvent) => {
    e.preventDefault();
    setResetError('');
    setResetSuccess('');

    const target = (resetEmailInput || registeredEmail).trim();
    if (!target || !target.includes('@')) {
      setResetError('Please enter a valid registered email address to receive a password reset link.');
      return;
    }

    setSendingReset(true);
    try {
      const sentTo = await sendPasswordResetEmailForUser(target);
      const okMsg = `Password reset link sent to ${sentTo}. Check your Inbox and Spam folder to set a new password.`;
      setResetSuccess(okMsg);
      onNotify('Password reset email sent.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send password reset email.';
      setResetError(msg);
      onNotify(msg, 'error');
    } finally {
      setSendingReset(false);
    }
  };

  const handleToggleSaveLogin = async (nextEnabled: boolean) => {
    setSaveLoginEnabled(nextEnabled);
    setPrefFeedback('');
    if (nextEnabled) {
      setAccountSaveDecision(loginHintIdentifier, 'saved');
      setAccountSaveDecision(user.id, 'saved');
      upsertSavedAccountHint({
        uid: user.id,
        identifier: loginHintIdentifier,
        email: registeredEmail || undefined,
        displayName: user.name,
        roleLabel:
          user.role === 'super_admin'
            ? 'Super Admin'
            : user.role === 'owner'
              ? 'Shop Owner'
              : 'Employee',
        portal: user.role === 'employee' ? 'employee' : 'owner',
        autoFillApproved: true,
      });
      setPrefFeedback(
        'Save Login Details enabled. Your browser or Android password manager can remember future logins after confirmation.'
      );
    } else {
      setAccountSaveDecision(loginHintIdentifier, 'not_now');
      setAccountSaveDecision(user.id, 'not_now');
      removeSavedAccountHint(loginHintIdentifier);
      removeSavedAccountHint(user.id);
      await preventAutoSilentSignIn();
      setPrefFeedback('Auto-save & remembered login details removed for this account on this device.');
    }
    setSavedHints(readSavedAccountHints());
    await onUpdateSavePreference(nextEnabled);
    onNotify(nextEnabled ? 'Save Login Details enabled.' : 'Saved login preference turned off.');
  };

  const handleRemoveDeviceHint = async (hint: SavedAccountHint) => {
    const nextList = removeSavedAccountHint(hint.uid || hint.identifier);
    setSavedHints(nextList);
    if (hint.uid === user.id || hint.identifier.toLowerCase() === loginHintIdentifier.toLowerCase()) {
      setSaveLoginEnabled(false);
      await onUpdateSavePreference(false);
    }
    setPrefFeedback(`Removed saved device login hint for ${hint.displayName}.`);
    onNotify(`Removed saved hint for ${hint.displayName}.`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
      <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full max-h-[92vh] overflow-y-auto p-5 space-y-4 text-xs shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#10182D] text-[#D6AF37] flex items-center justify-center shrink-0">
              <UserCircle2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-[#10182D] truncate">
                {t(lang, 'navMyProfile')}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {registeredEmail || user.phone || user.role.replace('_', ' ').toUpperCase()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Profile"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-100 p-1 rounded-xl">
          {(
            [
              { id: 'overview', label: 'Account Info' },
              { id: 'password', label: 'Change Password' },
              { id: 'forgot', label: 'Forgot Password' },
              { id: 'preferences', label: 'Login Prefs' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`py-2 px-2 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                section === tab.id
                  ? 'bg-[#10182D] text-[#D6AF37] shadow-xs'
                  : 'text-slate-600 hover:text-[#10182D]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* 1. Overview & Language */}
        {section === 'overview' && (
          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-[#F4F6F9] border border-slate-200 space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Registered Email:</span>
                <strong className="text-[#10182D] break-all text-end">
                  {registeredEmail || 'Not linked (Mobile Login)'}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Full Name:</span>
                <strong className="text-[#10182D]">{user.name}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Account Role:</span>
                <strong className="text-[#10182D] uppercase">
                  {user.accountType || (user.role === 'owner' ? 'SHOP_OWNER' : user.role)}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Approval Status:</span>
                <strong className="text-emerald-700 uppercase">
                  {user.approvalStatus || 'APPROVED'}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Mobile Number:</span>
                <strong className="font-mono text-[#10182D]">{user.phone || '—'}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Sign-In Method:</span>
                <strong className="text-[#10182D]">
                  {[
                    providerInfo.hasPasswordProvider ? 'Password' : '',
                    providerInfo.hasGoogleProvider ? 'Google' : '',
                  ]
                    .filter(Boolean)
                    .join(' + ') || 'Active Session'}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{t(lang, 'country')}:</span>
                <strong className="text-[#10182D]">
                  {user.countryFlag || DEFAULT_COUNTRY.flag}{' '}
                  {user.countryName || DEFAULT_COUNTRY.name} (
                  {user.countryCode || DEFAULT_COUNTRY.callingCode})
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Shop:</span>
                <strong className="text-[#10182D]">{user.shopName || shopTitle}</strong>
              </div>
              {user.shopCode && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Shop ID:</span>
                  <strong className="font-mono text-[#10182D]">{user.shopCode}</strong>
                </div>
              )}
              {user.ownerId && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Owner ID:</span>
                  <strong className="font-mono text-[#10182D]">{user.ownerId}</strong>
                </div>
              )}
              {user.employeeCode && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Employee Code:</span>
                  <strong className="font-mono text-[#10182D]">{user.employeeCode}</strong>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setSection('password')}
                className="p-2.5 rounded-xl border border-slate-200 hover:border-[#D6AF37] bg-white text-center space-y-1 cursor-pointer"
              >
                <KeyRound className="w-4 h-4 mx-auto text-[#A8821A]" />
                <div className="text-[11px] font-semibold text-[#10182D]">Change Password</div>
              </button>
              <button
                type="button"
                onClick={() => setSection('forgot')}
                className="p-2.5 rounded-xl border border-slate-200 hover:border-[#D6AF37] bg-white text-center space-y-1 cursor-pointer"
              >
                <Mail className="w-4 h-4 mx-auto text-[#10182D]" />
                <div className="text-[11px] font-semibold text-[#10182D]">Forgot Password</div>
              </button>
              <button
                type="button"
                onClick={() => setSection('preferences')}
                className="p-2.5 rounded-xl border border-slate-200 hover:border-[#D6AF37] bg-white text-center space-y-1 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 mx-auto text-emerald-700" />
                <div className="text-[11px] font-semibold text-[#10182D]">Login Preferences</div>
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-3">
              <div className="font-bold text-[#10182D]">{t(lang, 'languageAndCountry')}</div>
              <CountrySelector
                compact
                selectedIso={user.countryIso || DEFAULT_COUNTRY.iso2}
                onSelectCountry={(c) => void onUpdateCountry(c.iso2)}
                lang={lang}
                label={t(lang, 'country')}
                showSuggestedLanguages
                currentLanguage={lang}
                onSelectLanguage={(nextLang) => void onSelectLanguage(nextLang)}
              />
              <LanguageSelector
                selectedLanguage={lang}
                onSelectLanguage={(nextLang) => void onSelectLanguage(nextLang)}
                countryIso={user.countryIso}
                label={t(lang, 'selectLanguage')}
                showPersonalHint
              />
            </div>

            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>Private profile: Only you can view or update your own credentials and preferences.</span>
            </p>
          </div>
        )}

        {/* 2. Change Password */}
        {section === 'password' && (
          <form method="post" action="#" onSubmit={handleChangePasswordSubmit} className="space-y-3">
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={loginHintIdentifier}
              readOnly
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
            />

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-[#10182D] flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-[#A8821A]" />
                <span>{t(lang, 'changeMyPassword')}</span>
              </div>
              <p className="text-[11px] text-slate-600">
                Verify your current password to set a new strong password for your account.
              </p>
            </div>

            {!providerInfo.hasPasswordProvider && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[11px] space-y-1.5">
                <div className="font-bold">Google Sign-In Account Detected</div>
                <p>
                  This account currently signs in with Google. To create an email password as well, use{' '}
                  <button
                    type="button"
                    onClick={() => setSection('forgot')}
                    className="font-bold underline text-[#10182D] cursor-pointer"
                  >
                    Forgot Password
                  </button>{' '}
                  to send a verification reset link to your email.
                </p>
              </div>
            )}

            {pwdError && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-800 text-xs font-medium">
                {pwdError}
              </div>
            )}
            {pwdSuccess && (
              <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs flex items-center gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{pwdSuccess}</span>
              </div>
            )}

            <div>
              <label htmlFor="profile-current-password" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Current Password *
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute top-3 start-3" />
                <input
                  id="profile-current-password"
                  name="current-password"
                  type={showCurrentPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={pwdForm.current}
                  onChange={(e) => setPwdForm({ ...pwdForm, current: e.target.value })}
                  placeholder="Enter current password"
                  className="w-full h-10 ps-9 pe-10 rounded-lg border border-slate-300 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPw((v) => !v)}
                  aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                  className="absolute top-1 end-1 w-8 h-8 flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="profile-new-password" className="block text-[11px] font-semibold text-slate-700 mb-1">
                New Password *
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute top-3 start-3" />
                <input
                  id="profile-new-password"
                  name="new-password"
                  type={showNewPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={pwdForm.next}
                  onChange={(e) => setPwdForm({ ...pwdForm, next: e.target.value })}
                  placeholder="Min 8 chars, A-Z, a-z, 0-9"
                  className="w-full h-10 ps-9 pe-10 rounded-lg border border-slate-300 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw((v) => !v)}
                  aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                  className="absolute top-1 end-1 w-8 h-8 flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {pwdForm.next && (
                <div className="mt-1.5 grid grid-cols-2 gap-1 text-[11px]">
                  <span className={pwChecks.length ? 'text-emerald-700 font-medium' : 'text-slate-400'}>• 8+ chars</span>
                  <span className={pwChecks.upper ? 'text-emerald-700 font-medium' : 'text-slate-400'}>• Uppercase A-Z</span>
                  <span className={pwChecks.lower ? 'text-emerald-700 font-medium' : 'text-slate-400'}>• Lowercase a-z</span>
                  <span className={pwChecks.digit ? 'text-emerald-700 font-medium' : 'text-slate-400'}>• Number 0-9</span>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="profile-confirm-password" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Confirm New Password *
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute top-3 start-3" />
                <input
                  id="profile-confirm-password"
                  name="confirm-new-password"
                  type={showConfirmPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={pwdForm.confirm}
                  onChange={(e) => setPwdForm({ ...pwdForm, confirm: e.target.value })}
                  placeholder="Re-enter new password"
                  className="w-full h-10 ps-9 pe-10 rounded-lg border border-slate-300 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPw((v) => !v)}
                  aria-label={showConfirmPw ? 'Hide confirm new password' : 'Show confirm new password'}
                  className="absolute top-1 end-1 w-8 h-8 flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {pwdForm.confirm && (
                <p className={`mt-1 text-[11px] font-medium ${confirmMatches ? 'text-emerald-700' : 'text-rose-600'}`}>
                  {confirmMatches ? '✓ Passwords match' : 'Passwords do not match yet'}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={changingPwd}
              className="w-full h-10 rounded-lg bg-[#10182D] hover:bg-[#192442] text-[#D6AF37] font-semibold cursor-pointer disabled:opacity-60"
            >
              {changingPwd ? 'Verifying & Updating Password...' : 'Save New Password'}
            </button>
          </form>
        )}

        {/* 3. Forgot Password (Self Reset Link) */}
        {section === 'forgot' && (
          <form onSubmit={handleSendResetEmail} className="space-y-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-[#10182D] flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-[#A8821A]" />
                <span>Reset Password via Secure Email Link</span>
              </div>
              <p className="text-[11px] text-slate-600">
                For your security, old passwords are never displayed or sent. We will send a verified password-reset link so you can create a new password safely.
              </p>
            </div>

            {resetError && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-800 text-xs font-medium">
                {resetError}
              </div>
            )}
            {resetSuccess && (
              <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs flex items-start gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{resetSuccess}</span>
              </div>
            )}

            <div>
              <label htmlFor="profile-reset-email" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Registered Email Address *
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute top-3 start-3" />
                <input
                  id="profile-reset-email"
                  type="email"
                  required
                  readOnly={Boolean(registeredEmail)}
                  value={resetEmailInput}
                  onChange={(e) => setResetEmailInput(e.target.value)}
                  placeholder="your-email@example.com"
                  className={`w-full h-10 ps-9 pe-3 rounded-lg border border-slate-300 text-xs ${
                    registeredEmail ? 'bg-slate-50 text-slate-700' : 'bg-white'
                  }`}
                />
              </div>
              {!registeredEmail && (
                <p className="mt-1 text-[11px] text-amber-800">
                  Mobile-only account detected. Enter your verified email address or contact Support (03028808901).
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={sendingReset}
              className="w-full h-10 rounded-lg bg-[#10182D] hover:bg-[#192442] text-[#D6AF37] font-semibold cursor-pointer disabled:opacity-60"
            >
              {sendingReset ? 'Sending Reset Link...' : 'Send Password Reset Email'}
            </button>
          </form>
        )}

        {/* 4. Login Preferences & Saved Device Hints */}
        {section === 'preferences' && (
          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-bold text-[#10182D]">Save Login Details / Remember Me</div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Allow your browser or Android Password Manager to offer saved email &amp; password autofill on this device.
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                    saveLoginEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {saveLoginEnabled ? 'Saved' : 'Not Saved'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleToggleSaveLogin(true)}
                  className={`h-9 rounded-lg font-semibold border cursor-pointer ${
                    saveLoginEnabled
                      ? 'bg-[#10182D] border-[#10182D] text-[#D6AF37]'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Save Login Details
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleSaveLogin(false)}
                  className={`h-9 rounded-lg font-semibold border cursor-pointer ${
                    !saveLoginEnabled
                      ? 'bg-rose-50 border-rose-300 text-rose-800'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Not Now / Remove
                </button>
              </div>

              <p className="text-[11px] text-slate-500">
                Security Notice: Passwords are never saved in plaintext inside the app or database.{' '}
                {isPasswordCredentialApiSupported()
                  ? 'Browser Credential Manager & OS Autofill are active on this device.'
                  : 'Standard OS / Android AutofillManager handles saved credentials securely.'}
              </p>
            </div>

            {prefFeedback && (
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px]">
                {prefFeedback}
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#10182D]">Saved Accounts on This Device ({savedHints.length})</span>
              </div>
              {savedHints.length === 0 ? (
                <div className="p-3 rounded-lg border border-dashed border-slate-300 text-[11px] text-slate-500 text-center">
                  No remembered account hints on this device. Ideal for shared devices.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {savedHints.map((hint) => (
                    <div
                      key={`${hint.portal}_${hint.identifier}`}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-white"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#10182D] truncate">
                          {hint.displayName}{' '}
                          <span className="text-[10px] font-normal text-slate-500">({hint.roleLabel})</span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{hint.email || hint.identifier}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRemoveDeviceHint(hint)}
                        className="h-7 px-2.5 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer Sign Out */}
        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200">
          <button
            type="button"
            onClick={onLogout}
            className="h-9 px-3.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t(lang, 'logout')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
          >
            {t(lang, 'close')}
          </button>
        </div>
      </div>
    </div>
  );
}
