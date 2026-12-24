import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Phone,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  isSyntheticAuthEmail,
  markUserNotificationRead,
  resolveCurrentUserSession,
  searchRegisteredShops,
  sendPasswordResetEmailForUser,
  signInWithEmail,
  signInWithGooglePopup,
  signOutFirebase,
  submitEmployeeJoinRequest,
  subscribeUserNotifications,
  verifyRegisteredShop,
  verifyShopConnectionCode,
  type PendingApprovalState,
} from '../lib/firebaseAuthShop';
import {
  isPasswordCredentialApiSupported,
  queuePendingSaveLoginPrompt,
  readSavedAccountHints,
  removeSavedAccountHint,
  requestSavedCredentialFromDevice,
  saveCredentialsWithConsent,
  setAccountSaveDecision,
  shouldOfferSaveLoginPrompt,
  upsertSavedAccountHint,
  type SavedAccountHint,
} from '../lib/credentialManager';
import { BrandMark } from './BrandMark';
import { LanguageSelector } from './LanguageSelector';
import { PWAInstallButton } from './PWAComponents';
import { VoiceToggleButton } from './SmartVoiceAssistantWidget';
import { speakBilingualGuidance } from '../lib/voiceAssistant';
import {
  RATE_LIMIT_ERROR_MESSAGE,
  checkLoginPreflight,
  reportLoginFailure,
  reportLoginSuccess,
  verifyLoginCaptcha,
  type LoginPreflightState,
} from '../lib/loginSecurity';
import { getLanguageDirection } from '../lib/worldLanguages';
import { t } from '../i18n';
import type {
  Language,
  ShopDirectoryEntry,
  ShopDocument,
  ShopSettings,
  User,
  UserNotification,
} from '../types';

interface EmployeeLoginViewProps {
  shopName: string;
  designerName: string;
  logoUrl?: string;
  lang: Language;
  pendingApproval?: PendingApprovalState | null;
  pendingFirebaseUser?: FirebaseUser | null;
  onToggleLang: (lang: Language) => void;
  onBackToOwnerLogin: () => void;
  onAuthenticated: (user: User, shop: ShopDocument | null, settings: ShopSettings | null) => void;
  onRefreshSession: (fbUser: FirebaseUser) => Promise<void>;
}

type EmployeeTab = 'join-code' | 'sign-in' | 'forgot';

function formatAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password')) {
    return 'Incorrect mobile number / email or password. If a saved password is outdated, re-enter it or tap Forgot Password. (غلط ای میل/موبائل یا پاس ورڈ۔ اگر محفوظ پاس ورڈ پرانا ہو تو نیا لکھیں یا پاس ورڈ ری سیٹ کریں۔)';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Too many failed attempts. Please wait a few minutes or use Forgot Password. (بہت زیادہ غلط کوششیں۔ چند منٹ انتظار کریں یا پاس ورڈ ری سیٹ کریں۔)';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'An account with this email or mobile already exists. Switch to Approved Staff Sign In. (یہ اکاؤنٹ پہلے سے موجود ہے۔)';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before finishing.';
  }
  return msg;
}

function getPasswordChecks(pw: string) {
  return {
    length: pw.length >= 8,
    lower: /[a-z]/.test(pw),
    upper: /[A-Z]/.test(pw),
    digit: /[0-9]/.test(pw),
  };
}

export function EmployeeLoginView({
  shopName,
  logoUrl,
  lang,
  pendingApproval = null,
  pendingFirebaseUser = null,
  onToggleLang,
  onBackToOwnerLogin,
  onAuthenticated,
  onRefreshSession,
}: EmployeeLoginViewProps) {
  const [tab, setTab] = useState<EmployeeTab>('join-code');
  const [heroError, setHeroError] = useState(false);

  // Registered Shop Search & Verification state
  const [connectionCode, setConnectionCode] = useState('');
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [shopSearchQuery, setShopSearchQuery] = useState('');
  const [shopResults, setShopResults] = useState<ShopDirectoryEntry[]>([]);
  const [searchingShops, setSearchingShops] = useState(false);
  const [verifiedShop, setVerifiedShop] = useState<ShopDirectoryEntry | null>(null);
  const [shopConfirmed, setShopConfirmed] = useState(false);

  // Employee joining / sign-in fields
  const [googleEmployeeUser, setGoogleEmployeeUser] = useState<FirebaseUser | null>(pendingFirebaseUser);
  const [name, setName] = useState(pendingFirebaseUser?.displayName || pendingApproval?.name || '');
  const [phone, setPhone] = useState(pendingApproval?.phone || '');
  const [email, setEmail] = useState(
    pendingFirebaseUser?.email || pendingApproval?.contactEmail || ''
  );
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [saveLoginConsent, setSaveLoginConsent] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountHint[]>(() => readSavedAccountHints('employee'));
  const [autofillingDevice, setAutofillingDevice] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [localPending, setLocalPending] = useState<PendingApprovalState | null>(pendingApproval);
  const [userNotifications, setUserNotifications] = useState<UserNotification[]>([]);
  const [retryingRejected, setRetryingRejected] = useState(false);
  const [securityState, setSecurityState] = useState<LoginPreflightState | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaPassed, setCaptchaPassed] = useState(false);

  const handleSelectSavedHint = async (hint: SavedAccountHint) => {
    setError('');
    setLoginIdentifier(hint.email || hint.identifier);
    if (isPasswordCredentialApiSupported()) {
      setAutofillingDevice(true);
      try {
        const cred = await requestSavedCredentialFromDevice();
        if (cred) {
          setLoginIdentifier(cred.id);
          if (cred.password) setPassword(cred.password);
        }
      } finally {
        setAutofillingDevice(false);
      }
    }
  };

  const handleRequestDeviceAutofill = async () => {
    setError('');
    setAutofillingDevice(true);
    try {
      const cred = await requestSavedCredentialFromDevice();
      if (cred) {
        setLoginIdentifier(cred.id);
        if (cred.password) setPassword(cred.password);
        setInfoMsg('Saved credentials filled from your device password manager.');
      } else {
        setInfoMsg('No saved password returned. Tap the email or password field to use system autofill.');
      }
    } finally {
      setAutofillingDevice(false);
    }
  };

  const handleEmployeeForgotPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    if (!forgotEmail.trim() || !forgotEmail.trim().includes('@')) {
      setError('Please enter your registered email address to receive a password reset link.');
      return;
    }
    setLoading(true);
    try {
      const sentTo = await sendPasswordResetEmailForUser(forgotEmail);
      setInfoMsg(
        `Password reset link sent to ${sentTo}. Check Inbox & Spam to set a new password — your account, UID, and role remain unchanged. (پاس ورڈ ری سیٹ لنک ${sentTo} پر بھیج دیا گیا ہے۔)`
      );
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLocalPending(pendingApproval);
    if (pendingFirebaseUser) {
      setGoogleEmployeeUser(pendingFirebaseUser);
      setName(pendingFirebaseUser.displayName || pendingApproval?.name || '');
      if (pendingFirebaseUser.email && !isSyntheticAuthEmail(pendingFirebaseUser.email)) {
        setEmail(pendingFirebaseUser.email);
      }
    }
  }, [pendingApproval, pendingFirebaseUser]);

  // Search registered shops directory live
  useEffect(() => {
    if (tab !== 'join-code' || localPending) return;
    let active = true;
    const timer = window.setTimeout(() => {
      setSearchingShops(true);
      void searchRegisteredShops(shopSearchQuery)
        .then((rows) => {
          if (active) setShopResults(rows);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setSearchingShops(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [shopSearchQuery, tab, localPending]);

  // Subscribe to employee account notifications (Approval / Rejection alerts)
  useEffect(() => {
    if (!localPending?.uid) {
      setUserNotifications([]);
      return;
    }
    return subscribeUserNotifications(localPending.uid, setUserNotifications);
  }, [localPending?.uid]);

  const pendingUid = localPending?.uid ?? '';
  const pendingStatus = localPending?.status ?? '';
  const activeApprovalFbUser = pendingFirebaseUser || googleEmployeeUser;
  const activeApprovalFbUid = activeApprovalFbUser?.uid ?? '';

  // Real-time listener while waiting for Shop Owner Approval!
  useEffect(() => {
    if (!pendingUid || pendingStatus !== 'pending_approval' || !activeApprovalFbUser) return;

    const unsub = onSnapshot(
      doc(db, 'users', pendingUid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as { status?: string; rejectionReason?: string };
        if (data.status === 'active' || data.status === 'rejected') {
          void onRefreshSession(activeApprovalFbUser);
        }
      },
      () => {}
    );
    return () => unsub();
  }, [pendingUid, pendingStatus, activeApprovalFbUid, activeApprovalFbUser, onRefreshSession]);

  const handleSelectShopEntry = (entry: ShopDirectoryEntry) => {
    setError('');
    setVerifiedShop(entry);
    setShopConfirmed(false);
    setConnectionCode(entry.inviteCode || entry.shopCode);
    setInfoMsg(`Shop verified: ${entry.name} (${entry.shopCode}) · Owner: ${entry.ownerName}`);
  };

  const handleVerifyCode = async () => {
    setError('');
    setInfoMsg('');
    setVerifiedShop(null);
    setShopConfirmed(false);
    if (!connectionCode.trim()) {
      setError('Please enter a Shop Name, Shop ID (MC-SHOP-...), or Owner Connection Code first.');
      return;
    }
    setVerifyingCode(true);
    try {
      const lookup = await verifyShopConnectionCode(connectionCode);
      const entry = await verifyRegisteredShop(lookup.shopId).catch(
        (): ShopDirectoryEntry => ({
          shopId: lookup.shopId,
          shopCode: lookup.shopCode || lookup.inviteCode,
          name: lookup.shopName,
          nameLower: lookup.shopName.toLowerCase(),
          ownerId: lookup.ownerId || 'MC-OWNER-1001',
          ownerName: lookup.ownerName || 'Shop Owner',
          inviteCode: lookup.inviteCode,
          inviteCodeStatus: 'active',
          status: 'active',
          updatedAtUtc: '',
        })
      );
      setVerifiedShop(entry);
      setConnectionCode(entry.inviteCode || entry.shopCode);
      setInfoMsg(`Shop verified! ${entry.name} (${entry.shopCode}) — Owner: ${entry.ownerName}`);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setVerifyingCode(false);
    }
  };

  const handleEmployeeGoogleSignIn = async () => {
    setError('');
    setInfoMsg('');
    setLoading(true);
    try {
      const fbUser = await signInWithGooglePopup();
      const res = await resolveCurrentUserSession(fbUser);
      if (res.user) {
        speakBilingualGuidance('login_success', { bypassAutoGuide: true, cooldownMs: 5000 });
        onAuthenticated(res.user, res.shop, res.settings);
        return;
      }
      if (res.pendingApproval) {
        setGoogleEmployeeUser(fbUser);
        setLocalPending(res.pendingApproval);
        return;
      }
      setGoogleEmployeeUser(fbUser);
      setName(fbUser.displayName || '');
      if (fbUser.email && !isSyntheticAuthEmail(fbUser.email)) {
        setEmail(fbUser.email);
      }
      setTab('join-code');
      setInfoMsg('Google account verified. Now search/verify your Shop and submit your joining request.');
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitJoinRequest = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    if (!verifiedShop) {
      setError('Please select or verify your registered Shop before submitting.');
      return;
    }

    if (!shopConfirmed) {
      setError('Please confirm that you work at the verified shop before submitting.');
      return;
    }

    if (!phone.trim()) {
      setError('Mobile Number is required.');
      return;
    }

    if (!googleEmployeeUser) {
      if (password !== confirmPassword) {
        setError('Password and Confirm Password do not match.');
        return;
      }
      const c = getPasswordChecks(password);
      if (!(c.length && c.lower && c.upper && c.digit)) {
        setError(t(lang, 'passwordStrengthHint'));
        return;
      }
    }

    setLoading(true);
    try {
      const activeFbUser = pendingFirebaseUser || googleEmployeeUser;
      const result = await submitEmployeeJoinRequest({
        existingFbUser: activeFbUser,
        name,
        email: email.trim() || undefined,
        password,
        phone,
        shopId: verifiedShop.shopId,
        connectionCode: verifiedShop.inviteCode || verifiedShop.shopCode,
      });
      if (!activeFbUser && password) {
        const empLoginKey = email.trim() || phone.trim();
        if (saveLoginConsent) {
          await saveCredentialsWithConsent({
            id: empLoginKey,
            password,
            name: name.trim(),
          });
          upsertSavedAccountHint({
            uid: result.uid,
            identifier: empLoginKey,
            email: email.trim() || undefined,
            displayName: name.trim(),
            roleLabel: 'Employee',
            portal: 'employee',
            autoFillApproved: true,
          });
          setAccountSaveDecision(empLoginKey, 'saved');
          setAccountSaveDecision(result.uid, 'saved');
        } else {
          setAccountSaveDecision(empLoginKey, 'not_now');
          setAccountSaveDecision(result.uid, 'not_now');
        }
      }
      setRetryingRejected(false);
      setLocalPending({
        status: 'pending_approval',
        uid: result.uid,
        employeeCode: result.employeeCode,
        name: name.trim(),
        email: (activeFbUser?.email || email.trim() || '').toLowerCase(),
        contactEmail: email.trim().toLowerCase() || (!isSyntheticAuthEmail(activeFbUser?.email || '') ? activeFbUser?.email || '' : ''),
        phone: phone.trim(),
        shopId: result.shopId,
        shopCode: result.shopCode,
        shopName: result.shopName,
        ownerId: result.ownerId,
        ownerName: result.ownerName,
        connectionCode: result.connectionCode,
      });
      if (activeFbUser) {
        await onRefreshSession(activeFbUser);
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmployeeEmailLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setLoading(true);
    try {
      const preflight = await checkLoginPreflight(loginIdentifier);
      setSecurityState(preflight);
      if (preflight.blocked) {
        setError(RATE_LIMIT_ERROR_MESSAGE);
        setLoading(false);
        return;
      }
      if (preflight.requiresCaptcha && !captchaPassed) {
        if (!captchaAnswer.trim()) {
          setError('Please complete the security verification challenge below before signing in.');
          setLoading(false);
          return;
        }
        const activeChallenge = securityState?.captchaToken || securityState?.localAnswer !== undefined
          ? securityState
          : preflight;
        const capRes = await verifyLoginCaptcha({
          identifier: loginIdentifier,
          answer: captchaAnswer,
          captchaToken: activeChallenge.captchaToken,
          localAnswer: activeChallenge.localAnswer,
        });
        if (!capRes.verified) {
          setCaptchaAnswer('');
          setSecurityState((prev) => ({
            ...(prev || preflight),
            requiresCaptcha: true,
            captchaQuestion: capRes.captchaQuestion || preflight.captchaQuestion,
            captchaToken: capRes.captchaToken,
            localAnswer: capRes.localAnswer,
          }));
          setError(capRes.error || 'Incorrect verification answer. Please try again.');
          setLoading(false);
          return;
        }
        setCaptchaPassed(true);
      }

      const fbUser = await signInWithEmail(loginIdentifier, password);
      const idToken = await fbUser.getIdToken().catch(() => '');
      await reportLoginSuccess(loginIdentifier, idToken);
      setSecurityState(null);
      setCaptchaAnswer('');
      setCaptchaPassed(false);

      const res = await resolveCurrentUserSession(fbUser);
      if (res.user) {
        const fbCleanEmail =
          res.user.contactEmail ||
          (fbUser.email && !isSyntheticAuthEmail(fbUser.email) ? fbUser.email : '');
        const credKey = fbCleanEmail || loginIdentifier.trim();
        if (saveLoginConsent) {
          await saveCredentialsWithConsent({
            id: credKey,
            password,
            name: res.user.name,
          });
          upsertSavedAccountHint({
            uid: res.user.id,
            identifier: credKey,
            email: fbCleanEmail || undefined,
            displayName: res.user.name,
            roleLabel: 'Employee',
            portal: 'employee',
            autoFillApproved: true,
          });
          setAccountSaveDecision(credKey, 'saved');
          setAccountSaveDecision(res.user.id, 'saved');
        } else if (shouldOfferSaveLoginPrompt([credKey, loginIdentifier.trim(), res.user.id])) {
          queuePendingSaveLoginPrompt({
            id: credKey,
            password,
            uid: res.user.id,
            displayEmail: fbCleanEmail || loginIdentifier.trim(),
            name: res.user.name,
            roleLabel: 'Employee',
            portal: 'employee',
          });
        }
        speakBilingualGuidance('login_success', { bypassAutoGuide: true, cooldownMs: 5000 });
        onAuthenticated(res.user, res.shop, res.settings);
        return;
      }
      if (res.pendingApproval) {
        setGoogleEmployeeUser(fbUser);
        setLocalPending(res.pendingApproval);
        return;
      }
      if (res.needsOnboarding) {
        setGoogleEmployeeUser(fbUser);
        setTab('join-code');
        setInfoMsg('No shop linked yet. Please search and verify your registered Shop below.');
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : String(err);
      const failState = await reportLoginFailure(loginIdentifier, code);
      setSecurityState(failState);
      setCaptchaAnswer('');
      setCaptchaPassed(false);
      if (failState.blocked) {
        setError(RATE_LIMIT_ERROR_MESSAGE);
      } else {
        const left = Math.max(0, 5 - failState.failedCount);
        setError(
          `${formatAuthError(err)}${
            left > 0 && left < 5 ? ` (${left} attempt${left === 1 ? '' : 's'} remaining)` : ''
          }`
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSignOutPending = async () => {
    await signOutFirebase().catch(() => {});
    setGoogleEmployeeUser(null);
    setLocalPending(null);
    setVerifiedShop(null);
    setShopConfirmed(false);
    setRetryingRejected(false);
    setError('');
    setInfoMsg('');
  };

  const pwChecks = getPasswordChecks(password);
  const showPendingCard = Boolean(localPending) && !retryingRejected;

  return (
    <div dir={getLanguageDirection(lang)} className="min-h-[100dvh] bg-[#090B10] flex flex-col lg:flex-row">
      {/* Left Luxury Employee Portal Showcase */}
      <div className="relative lg:w-1/2 min-h-[220px] lg:min-h-[100dvh] overflow-hidden bg-[#0F172A] flex flex-col justify-between px-5 pb-6 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:p-10">
        {!heroError ? (
          <img
            src="/src/assets/images/atelier_login_hero_1796542937500.jpg"
            alt="MUZAMMIL COLLECTION Employee Portal"
            referrerPolicy="no-referrer"
            onError={() => setHeroError(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-40"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#090B10] via-[#0F172A] to-[#1E293B]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#090B10] via-[#090B10]/70 to-[#090B10]/50" />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandMark logoUrl={logoUrl} size="lg" />
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-wider bg-gradient-to-r from-[#FFF2B2] via-[#D4AF37] to-[#B08314] bg-clip-text text-transparent">
                {shopName}
              </h1>
              <p className="text-xs font-semibold text-[#F6E27A]">Created by Malik Hassan Ayub</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <VoiceToggleButton compact darkSurface />
            <PWAInstallButton lang={lang} compact />
            <LanguageSelector
              compact
              darkButton
              selectedLanguage={lang}
              onSelectLanguage={onToggleLang}
            />
          </div>
        </div>

        <div className="relative z-10 mt-8 max-w-lg">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#F6E27A] text-xs font-semibold mb-3">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>EMPLOYEE PORTAL · 100% FREE EMPLOYEE ACCESS</span>
          </div>
          <h2 className="font-display text-2xl sm:text-4xl font-semibold text-white leading-tight">
            Connect to Your Registered Shop Safely
          </h2>
          <p className="mt-3 text-sm text-slate-300 leading-relaxed">
            Search your shop by Shop Name, Shop ID, or Owner Connection Code. Employees NEVER pay for subscriptions — your access unlocks automatically once the Shop Owner approves your request.
          </p>
        </div>
      </div>

      {/* Right Employee Login & Code Verification Panel */}
      <div className="lg:w-1/2 bg-white flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold uppercase tracking-[0.16em] text-[#A8821A]">
                MUZAMMIL COLLECTION
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#090B10]">
                EMPLOYEE LOGIN
              </h2>
            </div>

            {!localPending && (
              <button
                type="button"
                onClick={onBackToOwnerLogin}
                className="h-9 px-3 rounded-lg border border-slate-200 hover:border-amber-400 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Account Type</span>
              </button>
            )}
          </div>

          {error && (
            <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-red-800 text-xs font-medium">
              {error}
            </div>
          )}

          {infoMsg && (
            <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {showPendingCard && localPending ? (
            <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/60 p-5 space-y-4">
              <div className="flex items-start gap-3">
                {localPending.status === 'rejected' ? (
                  <XCircle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
                ) : (
                  <Clock className="w-6 h-6 text-amber-700 shrink-0 mt-0.5 animate-pulse" />
                )}
                <div className="space-y-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-amber-900">
                    {localPending.status === 'rejected'
                      ? 'REJECTED — Joining Request Declined'
                      : 'PENDING APPROVAL — Waiting for Shop Owner'}
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#090B10]">
                    {localPending.shopName}
                  </h3>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {localPending.status === 'rejected'
                      ? localPending.rejectionReason ||
                        'The Shop Owner did not approve this connection request. You can select/verify a Shop and re-submit.'
                      : 'Your joining request has been sent to the Shop Owner. Access will unlock automatically as soon as the Shop Owner approves your request.'}
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-white border border-amber-200 text-xs space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Employee Name:</span>
                  <strong className="text-[#090B10]">{localPending.name}</strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Employee Code:</span>
                  <strong className="font-mono text-[#A8821A]">
                    {localPending.employeeCode || 'Assigned'}
                  </strong>
                </div>
                {localPending.phone && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Mobile Number:</span>
                    <strong className="font-mono text-[#090B10]">{localPending.phone}</strong>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Email:</span>
                  <strong className="text-[#090B10]">
                    {localPending.contactEmail ||
                      (!isSyntheticAuthEmail(localPending.email) ? localPending.email : 'Not provided')}
                  </strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Requested Shop &amp; ID:</span>
                  <strong className="text-[#090B10]">
                    {localPending.shopName} ({localPending.shopCode || localPending.shopId})
                  </strong>
                </div>
                {(localPending.ownerName || localPending.ownerId) && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Shop Owner:</span>
                    <strong className="text-[#090B10]">
                      {localPending.ownerName || 'Owner'}
                      {localPending.ownerId ? ` (${localPending.ownerId})` : ''}
                    </strong>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Approval Status:</span>
                  <strong
                    className={
                      localPending.status === 'rejected' ? 'text-rose-700' : 'text-amber-800'
                    }
                  >
                    {localPending.status === 'rejected' ? 'REJECTED' : 'PENDING APPROVAL'}
                  </strong>
                </div>
              </div>

              {userNotifications.length > 0 && (
                <div className="space-y-2">
                  {userNotifications.slice(0, 3).map((n) => (
                    <div
                      key={n.id}
                      className="p-3 rounded-xl bg-white border border-slate-200 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#090B10]">{n.titleEn}</span>
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() => void markUserNotificationRead(localPending.uid, n.id)}
                            className="text-[11px] font-semibold text-[#A8821A] hover:underline cursor-pointer"
                          >
                            Mark Read
                          </button>
                        )}
                      </div>
                      <p className="text-slate-700">{n.messageEn}</p>
                      <p className="text-slate-700" dir="rtl">
                        {n.messageUr}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                {(pendingFirebaseUser || googleEmployeeUser) && (
                  <button
                    type="button"
                    onClick={() => void onRefreshSession((pendingFirebaseUser || googleEmployeeUser)!)}
                    className="h-10 px-4 rounded-lg bg-[#0F172A] text-[#D4AF37] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Check Approval Status</span>
                  </button>
                )}

                {localPending.status === 'rejected' && (
                  <button
                    type="button"
                    onClick={() => {
                      setRetryingRejected(true);
                      setVerifiedShop(null);
                      setShopConfirmed(false);
                      setTab('join-code');
                    }}
                    className="h-10 px-4 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Verify Another Shop
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleSignOutPending()}
                  className="h-10 px-3.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Employee Mode Tabs */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setTab('join-code');
                    setError('');
                    setInfoMsg('');
                    setShowPw(false);
                    setShowConfirmPw(false);
                    setSaveLoginConsent(false);
                  }}
                  className={`py-2.5 px-3 rounded-lg cursor-pointer transition-colors ${
                    tab === 'join-code' ? 'bg-[#090B10] text-[#D4AF37]' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Register / Join a Shop
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('sign-in');
                    setError('');
                    setInfoMsg('');
                    setShowPw(false);
                    setShowConfirmPw(false);
                    setSaveLoginConsent(false);
                    setSavedAccounts(readSavedAccountHints('employee'));
                  }}
                  className={`py-2.5 px-3 rounded-lg cursor-pointer transition-colors ${
                    tab === 'sign-in' || tab === 'forgot'
                      ? 'bg-[#090B10] text-[#D4AF37]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Approved Staff Sign In
                </button>
              </div>

              {tab === 'join-code' ? (
                <form method="post" action="#" onSubmit={handleSubmitJoinRequest} className="space-y-4">
                  {/* Step 1: Urdu Prompt + Search/Verify Registered Shop */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div
                      dir="rtl"
                      className="p-2.5 rounded-lg bg-[#090B10] text-[#F6E27A] text-xs font-bold text-center"
                    >
                      آپ کس دکان پر ملازمت کرتے ہیں؟
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-700 mb-1">
                        Search Registered Shop (Shop Name, Shop ID, or Owner)
                      </label>
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute top-3 start-3" />
                        <input
                          type="text"
                          value={shopSearchQuery}
                          onChange={(e) => setShopSearchQuery(e.target.value)}
                          placeholder="Search by Shop Name, MC-SHOP-1001, or Owner..."
                          className="w-full h-10 ps-9 pe-3 rounded-lg border border-slate-300 bg-white text-xs"
                        />
                      </div>

                      {searchingShops ? (
                        <div className="mt-1.5 text-[11px] text-slate-500">Searching registered shops...</div>
                      ) : shopResults.length > 0 ? (
                        <div className="mt-2 max-h-36 overflow-y-auto border border-slate-200 rounded-lg bg-white divide-y divide-slate-100">
                          {shopResults.map((s) => {
                            const selected = verifiedShop?.shopId === s.shopId;
                            return (
                              <button
                                key={s.shopId}
                                type="button"
                                onClick={() => handleSelectShopEntry(s)}
                                className={`w-full px-3 py-2 text-start text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                  selected ? 'bg-emerald-50' : 'hover:bg-slate-50'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-[#090B10] truncate">{s.name}</div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    Owner: {s.ownerName} ({s.ownerId})
                                  </div>
                                </div>
                                <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#090B10] text-[#D4AF37] shrink-0">
                                  {s.shopCode}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="mt-1.5 text-[11px] text-slate-500">
                          No matching shops found in search. Try entering Shop ID or Owner Connection Code below.
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200 space-y-2">
                      <label className="block text-[11px] font-bold uppercase tracking-wide text-[#090B10]">
                        ENTER OWNER / SHOP CONNECTION CODE *
                      </label>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <KeyRound className="w-4 h-4 text-amber-600 absolute top-3.5 start-3" />
                          <input
                            type="text"
                            required
                            value={connectionCode}
                            onChange={(e) => {
                              setConnectionCode(e.target.value.toUpperCase());
                              if (verifiedShop) {
                                setVerifiedShop(null);
                                setShopConfirmed(false);
                              }
                            }}
                            placeholder="Shop ID (MC-SHOP-1001) or Connection Code"
                            className="w-full h-11 ps-9 pe-3 rounded-lg border border-amber-300 bg-white font-mono text-xs uppercase tracking-wider"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={verifyingCode}
                          onClick={() => void handleVerifyCode()}
                          className="h-11 px-4 rounded-lg bg-[#0F172A] hover:bg-[#162038] text-[#D4AF37] text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
                        >
                          <Search className="w-3.5 h-3.5" />
                          <span>{verifyingCode ? 'Checking...' : 'Verify Shop'}</span>
                        </button>
                      </div>
                    </div>

                    {verifiedShop && (
                      <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 space-y-2.5">
                        <div className="flex items-start gap-2.5">
                          <Building2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                          <div className="min-w-0 text-xs space-y-0.5">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                              Verified Shop &amp; Owner Details
                            </div>
                            <div className="text-sm font-bold text-[#090B10] truncate">
                              {verifiedShop.name}
                            </div>
                            <div className="text-[11px] text-slate-700 font-mono">
                              Shop ID: <strong>{verifiedShop.shopCode}</strong>
                            </div>
                            <div className="text-[11px] text-slate-700">
                              Owner: <strong>{verifiedShop.ownerName}</strong> ·{' '}
                              <span className="font-mono">{verifiedShop.ownerId}</span>
                            </div>
                          </div>
                        </div>

                        <label className="flex items-start gap-2 pt-2 border-t border-emerald-200 text-xs text-[#090B10] font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={shopConfirmed}
                            onChange={(e) => setShopConfirmed(e.target.checked)}
                            className="mt-0.5 w-4 h-4 accent-[#090B10]"
                          />
                          <span>
                            I confirm I work at <strong>{verifiedShop.name}</strong> ({verifiedShop.shopCode}) and want to join this shop.
                          </span>
                        </label>
                      </div>
                    )}
                  </div>

                  {googleEmployeeUser && (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-2">
                      <span>
                        Signed in as <strong>{googleEmployeeUser.email}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleSignOutPending()}
                        className="text-rose-600 font-semibold hover:underline cursor-pointer"
                      >
                        Switch Account
                      </button>
                    </div>
                  )}

                  {/* Step 2: Employee Details */}
                  <div className={`space-y-3 ${!verifiedShop ? 'opacity-65' : ''}`}>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Employee Full Name *
                      </label>
                      <div className="relative">
                        <UserIcon className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Your Full Name"
                          className="w-full h-11 ps-10 pe-3.5 rounded-lg border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Mobile Number *
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                        <input
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="e.g. 03001234567"
                          className="w-full h-11 ps-10 pe-3.5 rounded-lg border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    {!googleEmployeeUser && (
                      <>
                        <div>
                          <label htmlFor="emp-reg-email" className="block text-xs font-medium text-slate-700 mb-1">
                            Email Address (Recommended for Password Reset)
                          </label>
                          <div className="relative">
                            <Mail className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                            <input
                              id="emp-reg-email"
                              name="email"
                              type="email"
                              autoComplete="email"
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              placeholder="employee@example.com (optional)"
                              className="w-full h-11 ps-10 pe-3.5 rounded-lg border border-slate-300 text-sm"
                            />
                          </div>
                        </div>

                        <div>
                          <label htmlFor="emp-reg-password" className="block text-xs font-medium text-slate-700 mb-1">
                            {t(lang, 'password')} *
                          </label>
                          <div className="relative">
                            <Lock className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                            <input
                              id="emp-reg-password"
                              name="password"
                              type={showPw ? 'text' : 'password'}
                              autoComplete="new-password"
                              required
                              minLength={8}
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="••••••••"
                              className="w-full h-11 ps-10 pe-11 rounded-lg border border-slate-300 text-sm"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPw((v) => !v)}
                              aria-label={showPw ? 'Hide password' : 'Show password'}
                              className="absolute top-1.5 end-1.5 w-8 h-8 flex items-center justify-center text-slate-500 cursor-pointer"
                            >
                              {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                          {password && (
                            <div className="mt-2 grid grid-cols-2 gap-1 text-[11px]">
                              <span className={pwChecks.length ? 'text-emerald-700' : 'text-slate-400'}>• 8+ chars</span>
                              <span className={pwChecks.upper ? 'text-emerald-700' : 'text-slate-400'}>• Uppercase A-Z</span>
                              <span className={pwChecks.lower ? 'text-emerald-700' : 'text-slate-400'}>• Lowercase a-z</span>
                              <span className={pwChecks.digit ? 'text-emerald-700' : 'text-slate-400'}>• Number 0-9</span>
                            </div>
                          )}
                        </div>

                        <div>
                          <label htmlFor="emp-reg-confirm-password" className="block text-xs font-medium text-slate-700 mb-1">
                            {t(lang, 'confirmPassword')} *
                          </label>
                          <div className="relative">
                            <Lock className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                            <input
                              id="emp-reg-confirm-password"
                              name="confirm-password"
                              type={showConfirmPw ? 'text' : 'password'}
                              autoComplete="new-password"
                              required
                              minLength={8}
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              placeholder="••••••••"
                              className="w-full h-11 ps-10 pe-11 rounded-lg border border-slate-300 text-sm"
                            />
                            <button
                              type="button"
                              onClick={() => setShowConfirmPw((v) => !v)}
                              aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                              className="absolute top-1.5 end-1.5 w-8 h-8 flex items-center justify-center text-slate-500 cursor-pointer"
                            >
                              {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>

                        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/60 space-y-2">
                          <div className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                            <KeyRound className="w-3.5 h-3.5 text-[#A8821A]" />
                            <span>Save Login Details?</span>
                          </div>
                          <p className="text-[11px] text-slate-600 leading-snug">
                            Ask your browser or device&apos;s password manager to remember your employee email and password?
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setSaveLoginConsent(false)}
                              className={`h-9 rounded-lg text-xs font-semibold border cursor-pointer ${
                                !saveLoginConsent
                                  ? 'bg-white border-slate-400 text-slate-900 shadow-xs'
                                  : 'bg-white/60 border-slate-200 text-slate-600'
                              }`}
                            >
                              Not Now
                            </button>
                            <button
                              type="button"
                              onClick={() => setSaveLoginConsent(true)}
                              className={`h-9 rounded-lg text-xs font-bold border cursor-pointer ${
                                saveLoginConsent
                                  ? 'bg-[#0F172A] border-[#0F172A] text-[#D4AF37]'
                                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                              }`}
                            >
                              Save Login Details
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={loading || !verifiedShop || !shopConfirmed}
                    className="w-full h-11 rounded-lg bg-[#0F172A] hover:bg-[#162038] text-[#D4AF37] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {loading
                        ? t(lang, 'loading')
                        : verifiedShop
                          ? `Submit Joining Request to ${verifiedShop.name}`
                          : 'Select or Verify Shop First'}
                    </span>
                  </button>

                  {!googleEmployeeUser && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleEmployeeGoogleSignIn()}
                      className="w-full h-10 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span className="w-4 h-4 rounded-full bg-slate-900 text-[#D4AF37] text-[10px] font-bold flex items-center justify-center">
                        G
                      </span>
                      <span>Use Google Account for Employee Request</span>
                    </button>
                  )}
                </form>
              ) : tab === 'forgot' ? (
                <form onSubmit={handleEmployeeForgotPassword} className="space-y-3.5">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="text-xs font-bold text-[#090B10]">Reset Employee Password</div>
                    <p className="text-[11px] text-slate-600">
                      For security, old passwords are never displayed. Enter your registered email address to receive a secure password-reset link.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="emp-forgot-email" className="block text-xs font-medium text-slate-700 mb-1">
                      {t(lang, 'emailAddress')} *
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                      <input
                        id="emp-forgot-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        required
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        placeholder="employee@example.com"
                        className="w-full h-11 ps-10 pe-3.5 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-lg bg-[#0F172A] hover:bg-[#162038] text-[#D4AF37] font-semibold text-sm cursor-pointer disabled:opacity-60"
                  >
                    {loading ? t(lang, 'loading') : t(lang, 'sendResetLink')}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setInfoMsg('');
                      setTab('sign-in');
                    }}
                    className="w-full text-center text-xs font-semibold text-[#0F172A] hover:text-[#A8821A] cursor-pointer"
                  >
                    ← {t(lang, 'backToLogin')}
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleEmployeeGoogleSignIn()}
                    className="w-full h-11 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 font-semibold text-sm flex items-center justify-center gap-2.5 cursor-pointer"
                  >
                    <span className="w-5 h-5 rounded-full bg-slate-900 text-[#D4AF37] text-xs font-bold flex items-center justify-center">
                      G
                    </span>
                    <span>Sign In with Google</span>
                  </button>

                  <div className="flex items-center gap-3 text-[11px] text-slate-400">
                    <span className="h-px flex-1 bg-slate-200" />
                    <span>OR MOBILE NUMBER / EMAIL</span>
                    <span className="h-px flex-1 bg-slate-200" />
                  </div>

                  {savedAccounts.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#0F172A] flex items-center gap-1">
                          <KeyRound className="w-3.5 h-3.5 text-[#A8821A]" />
                          Saved Employee Accounts
                        </span>
                        {isPasswordCredentialApiSupported() && (
                          <button
                            type="button"
                            disabled={autofillingDevice}
                            onClick={() => void handleRequestDeviceAutofill()}
                            className="text-[11px] font-semibold text-[#A8821A] hover:underline cursor-pointer"
                          >
                            {autofillingDevice ? 'Checking...' : 'Autofill Saved Login'}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {savedAccounts.map((hint) => (
                          <div
                            key={hint.identifier}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white pl-2.5 pr-1 py-1 text-[11px]"
                          >
                            <button
                              type="button"
                              onClick={() => void handleSelectSavedHint(hint)}
                              className="text-left font-semibold text-[#0F172A] hover:text-[#A8821A] cursor-pointer"
                            >
                              {hint.email || hint.identifier}
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove saved employee account ${hint.identifier}`}
                              onClick={() => setSavedAccounts(removeSavedAccountHint(hint.uid || hint.identifier))}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <form method="post" action="#" onSubmit={handleEmployeeEmailLogin} className="space-y-3.5">
                    <div>
                      <label htmlFor="emp-login-username" className="block text-xs font-medium text-slate-700 mb-1">
                        Mobile Number or Email Address *
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                        <input
                          id="emp-login-username"
                          name="username"
                          type="text"
                          autoComplete="username"
                          required
                          value={loginIdentifier}
                          onFocus={() => speakBilingualGuidance('login_email', { eventKey: 'emp:focus:email', cooldownMs: 25000 })}
                          onChange={(e) => setLoginIdentifier(e.target.value)}
                          placeholder="03001234567 or employee@example.com"
                          className="w-full h-11 ps-10 pe-3.5 rounded-lg border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="emp-login-password" className="block text-xs font-medium text-slate-700">
                          {t(lang, 'password')} *
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setError('');
                            setInfoMsg('');
                            if (loginIdentifier.includes('@')) setForgotEmail(loginIdentifier.trim());
                            setTab('forgot');
                          }}
                          className="text-xs font-medium text-[#A8821A] hover:underline cursor-pointer"
                        >
                          {t(lang, 'forgotPassword')}
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                        <input
                          id="emp-login-password"
                          name="password"
                          type={showPw ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          value={password}
                          onFocus={() => speakBilingualGuidance('login_password', { eventKey: 'emp:focus:pw', cooldownMs: 25000 })}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full h-11 ps-10 pe-11 rounded-lg border border-slate-300 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPw((v) => !v)}
                          aria-label={showPw ? 'Hide password' : 'Show password'}
                          className="absolute top-1.5 end-1.5 w-8 h-8 flex items-center justify-center text-slate-500 cursor-pointer"
                        >
                          {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={saveLoginConsent}
                        onChange={(e) => setSaveLoginConsent(e.target.checked)}
                        className="mt-0.5 accent-[#0F172A]"
                      />
                      <span>
                        Remember my email &amp; password with my device&apos;s password manager (Autofill)
                      </span>
                    </label>

                    {securityState?.blocked && (
                      <div className="p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs space-y-1">
                        <div className="font-bold">{RATE_LIMIT_ERROR_MESSAGE}</div>
                        <div>
                          Temporary security lock active ({Math.max(1, Math.ceil((securityState.retryAfterSeconds || 60) / 60))} minute(s) remaining).
                        </div>
                      </div>
                    )}

                    {!securityState?.blocked && securityState?.requiresCaptcha && !captchaPassed && (
                      <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 text-xs space-y-2">
                        <div className="font-bold flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-amber-700" />
                          <span>{securityState.captchaQuestion || 'Security Verification Challenge'}</span>
                        </div>
                        <input
                          type="number"
                          required
                          value={captchaAnswer}
                          onChange={(e) => setCaptchaAnswer(e.target.value)}
                          placeholder="Enter answer"
                          className="w-full h-9 px-3 rounded-lg border border-amber-300 bg-white text-xs font-mono"
                        />
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading || Boolean(securityState?.blocked)}
                      className="w-full h-11 rounded-lg bg-[#0F172A] hover:bg-[#162038] text-[#D4AF37] font-semibold text-sm cursor-pointer disabled:opacity-60"
                    >
                      {loading ? t(lang, 'loading') : 'Sign In as Employee'}
                    </button>
                  </form>
                </div>
              )}
            </>
          )}

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-500 flex items-start gap-2">
            <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Employees connect to a shop only after Shop Owner approval and never pay subscription fees. Support: <strong className="text-slate-700">03028808901</strong>
            </span>
          </div>

          <div className="pt-3 border-t border-slate-200 text-center space-y-0.5">
            <p className="text-xs font-bold text-[#090B10] tracking-wide">MUZAMMIL COLLECTION</p>
            <p className="text-xs font-semibold text-[#A8821A]">Created by Malik Hassan Ayub</p>
          </div>
        </div>
      </div>
    </div>
  );
}

