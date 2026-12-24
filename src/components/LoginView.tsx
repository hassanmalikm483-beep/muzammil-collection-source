import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  ShoppingBag,
  Store,
  Ticket,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { BrandMark } from './BrandMark';
import { CountrySelector } from './CountrySelector';
import { EmployeeLoginView } from './EmployeeLoginView';
import { LanguageSelector } from './LanguageSelector';
import { PWAInstallButton } from './PWAComponents';
import { VoiceToggleButton } from './SmartVoiceAssistantWidget';
import { speakBilingualGuidance } from '../lib/voiceAssistant';
import { WhatsAppOtpVerifier } from './WhatsAppOtpVerifier';
import { auth } from '../lib/firebase';
import {
  completeGoogleShopOnboarding,
  isSyntheticAuthEmail,
  resolveCurrentUserSession,
  sendPasswordResetEmailForUser,
  signInWithEmail,
  signInWithGooglePopup,
  signOutFirebase,
  signUpOwnerWithShop,
  type PendingApprovalState,
} from '../lib/firebaseAuthShop';
import { registerShopReferralByCode, signUpCustomerAccount } from '../lib/marketplaceOps';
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
import {
  DEFAULT_COUNTRY,
  formatInternationalWhatsAppWithCountry,
  getCountryByIso,
} from '../lib/worldCountries';
import {
  RATE_LIMIT_ERROR_MESSAGE,
  checkLoginPreflight,
  reportLoginFailure,
  reportLoginSuccess,
  verifyLoginCaptcha,
  type LoginPreflightState,
} from '../lib/loginSecurity';
import { getLanguageDirection, isRtlLanguage } from '../lib/worldLanguages';
import { t } from '../i18n';
import type { Language, ShopDocument, ShopSettings, User } from '../types';

type AuthMode =
  | 'login'
  | 'choose-account'
  | 'register-owner'
  | 'register-customer'
  | 'forgot'
  | 'google-onboarding'
  | 'employee-portal';

interface LoginViewProps {
  shopName: string;
  designerName: string;
  logoUrl?: string;
  lang: Language;
  pendingGoogleUser?: FirebaseUser | null;
  pendingApproval?: PendingApprovalState | null;
  pendingFirebaseUser?: FirebaseUser | null;
  initialPortal?: 'owner' | 'employee';
  initialAuthMode?: AuthMode;
  initialReferralCode?: string;
  onBrowseMarketplace?: () => void;
  onToggleLang: (lang: Language) => void;
  onAuthenticated: (user: User, shop: ShopDocument | null, settings: ShopSettings | null) => void;
  onRefreshSession?: (fbUser: FirebaseUser) => Promise<void>;
}

function getPasswordChecks(pw: string) {
  return {
    length: pw.length >= 8,
    lower: /[a-z]/.test(pw),
    upper: /[A-Z]/.test(pw),
    digit: /[0-9]/.test(pw),
  };
}

function formatFirebaseAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not yet enabled in Firebase Console -> Authentication -> Sign-in method. Please enable Email/Password or use Google Sign-In.';
  }
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password') || msg.includes('auth/user-not-found')) {
    return 'Incorrect mobile number / email or password. If you used a saved password, it may be outdated — re-enter it or tap Forgot Password. (غلط ای میل/موبائل یا پاس ورڈ۔ اگر محفوظ پاس ورڈ پرانا ہو تو نیا لکھیں یا پاس ورڈ بھول گئے استعمال کریں۔)';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Too many failed attempts. Please wait a few minutes or use Forgot Password. (بہت زیادہ غلط کوششیں۔ چند منٹ انتظار کریں یا پاس ورڈ ری سیٹ کریں۔)';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'An account with this email or mobile number already exists. Please Sign In instead. (یہ اکاؤنٹ پہلے سے موجود ہے، براہِ کرم سائن اِن کریں۔)';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before finishing.';
  }
  return msg;
}

export function LoginView({
  shopName,
  designerName,
  logoUrl,
  lang,
  pendingGoogleUser = null,
  pendingApproval = null,
  pendingFirebaseUser = null,
  initialPortal = 'owner',
  initialAuthMode,
  initialReferralCode = '',
  onBrowseMarketplace,
  onToggleLang,
  onAuthenticated,
  onRefreshSession,
}: LoginViewProps) {
  const [mode, setMode] = useState<AuthMode>(
    initialAuthMode
      ? initialAuthMode
      : pendingApproval || initialPortal === 'employee'
        ? 'employee-portal'
        : pendingGoogleUser
          ? 'google-onboarding'
          : 'login'
  );
  const [onboardRole, setOnboardRole] = useState<'owner' | 'employee'>('owner');
  const [referralCodeInput, setReferralCodeInput] = useState(initialReferralCode);

  const [name, setName] = useState(pendingGoogleUser?.displayName || '');
  const [email, setEmail] = useState(pendingGoogleUser?.email || '');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('');
  const [countryIso, setCountryIso] = useState(DEFAULT_COUNTRY.iso2);
  const [countryCode, setCountryCode] = useState(DEFAULT_COUNTRY.callingCode);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [whatsappVerified, setWhatsappVerified] = useState(false);
  const [whatsappOtpVerified, setWhatsappOtpVerified] = useState(false);
  const [alternativePhone, setAlternativePhone] = useState('');
  const [address, setAddress] = useState('');

  const [showPw, setShowPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [saveLoginConsent, setSaveLoginConsent] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountHint[]>(() => readSavedAccountHints('owner'));
  const [autofillingDevice, setAutofillingDevice] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [googleUser, setGoogleUser] = useState<FirebaseUser | null>(pendingGoogleUser);
  const [heroError, setHeroError] = useState(false);

  const [securityState, setSecurityState] = useState<LoginPreflightState | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaPassed, setCaptchaPassed] = useState(false);

  useEffect(() => {
    if (mode === 'login') {
      speakBilingualGuidance('login_open', { eventKey: 'auth:login', cooldownMs: 30000 });
    } else if (mode === 'register-owner' || mode === 'register-customer') {
      speakBilingualGuidance('register_open', { eventKey: `auth:${mode}`, cooldownMs: 30000 });
    }
  }, [mode]);

  const switchMode = (next: AuthMode) => {
    setError('');
    setInfoMsg('');
    setPassword('');
    setConfirmPassword('');
    setShowPw(false);
    setShowConfirmPw(false);
    setSaveLoginConsent(false);
    setSavedAccounts(readSavedAccountHints('owner'));
    setCaptchaAnswer('');
    setCaptchaPassed(false);
    setSecurityState(null);
    setMode(next);
  };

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

  const finalizeSession = async (fbUser: FirebaseUser) => {
    if (onRefreshSession) {
      await onRefreshSession(fbUser);
      return;
    }
    const res = await resolveCurrentUserSession(fbUser);
    if (res.pendingApproval) {
      setMode('employee-portal');
      return;
    }
    if (res.needsOnboarding) {
      setGoogleUser(fbUser);
      setName(fbUser.displayName || '');
      setEmail(fbUser.email || '');
      setMode('google-onboarding');
      return;
    }
    if (res.user) {
      speakBilingualGuidance('login_success', { bypassAutoGuide: true, cooldownMs: 5000 });
      onAuthenticated(res.user, res.shop, res.settings);
    }
  };

  if (mode === 'employee-portal' || pendingApproval) {
    return (
      <EmployeeLoginView
        shopName={shopName}
        designerName={designerName}
        logoUrl={logoUrl}
        lang={lang}
        pendingApproval={pendingApproval}
        pendingFirebaseUser={pendingFirebaseUser || googleUser}
        onToggleLang={onToggleLang}
        onBackToOwnerLogin={() => switchMode('login')}
        onAuthenticated={onAuthenticated}
        onRefreshSession={async (fbUser) => {
          await finalizeSession(fbUser);
        }}
      />
    );
  }

  const handleGoogleSignIn = async () => {
    setError('');
    setInfoMsg('');
    setLoading(true);
    try {
      const fbUser = await signInWithGooglePopup();
      await finalizeSession(fbUser);
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    if (mode === 'register-owner') {
      if (!phone.trim()) {
        setError('Owner Personal Mobile Number is required for Shop Owner registration.');
        return;
      }
      if (!whatsappNumber.trim()) {
        setError('Owner WhatsApp Number is mandatory. Please enter your active WhatsApp number.');
        return;
      }
      const waCheck = formatInternationalWhatsAppWithCountry(whatsappNumber, countryIso || countryCode);
      if (!waCheck.valid) {
        setError(
          waCheck.error ||
            'Please enter a valid Owner WhatsApp Number with your selected country code.'
        );
        return;
      }
      if (!whatsappVerified) {
        setError('Please confirm & verify the Original Shop Owner WhatsApp number before creating the account.');
        return;
      }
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

    if (mode === 'register-customer') {
      if (!name.trim()) {
        setError('Please enter your full name.');
        return;
      }
      if (!email.trim() || !email.includes('@')) {
        setError('Please enter a valid email address for your customer account.');
        return;
      }
      if (!phone.trim()) {
        setError('Please enter your mobile number for delivery updates.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Password and Confirm Password do not match.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
    }

    if (mode === 'google-onboarding' && onboardRole === 'owner') {
      if (!phone.trim()) {
        setError('Owner Personal Mobile Number is required to complete Shop Owner registration.');
        return;
      }
      if (!whatsappNumber.trim()) {
        setError('Owner WhatsApp Number is mandatory. Please enter your active WhatsApp number.');
        return;
      }
      const waCheck = formatInternationalWhatsAppWithCountry(whatsappNumber, countryIso || countryCode);
      if (!waCheck.valid) {
        setError(
          waCheck.error || 'Please enter a valid Owner WhatsApp Number with your selected country code.'
        );
        return;
      }
      if (!whatsappVerified) {
        setError('Please confirm & verify the Original Shop Owner WhatsApp number to proceed.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'login') {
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

        try {
          const fbUser = await signInWithEmail(loginIdentifier, password);
          const idToken = await fbUser.getIdToken().catch(() => '');
          await reportLoginSuccess(loginIdentifier, idToken);
          setSecurityState(null);
          setCaptchaAnswer('');
          setCaptchaPassed(false);

          const fbCleanEmail =
            fbUser.email && !isSyntheticAuthEmail(fbUser.email) ? fbUser.email : '';
          const credKey = fbCleanEmail || loginIdentifier.trim();

          if (saveLoginConsent) {
            await saveCredentialsWithConsent({
              id: credKey,
              password,
              name: fbUser.displayName || credKey,
            });
            upsertSavedAccountHint({
              uid: fbUser.uid,
              identifier: credKey,
              email: fbCleanEmail || undefined,
              displayName: fbUser.displayName || credKey,
              roleLabel: 'Shop Owner',
              portal: 'owner',
              autoFillApproved: true,
            });
            setAccountSaveDecision(credKey, 'saved');
            setAccountSaveDecision(fbUser.uid, 'saved');
          } else if (shouldOfferSaveLoginPrompt([credKey, loginIdentifier.trim(), fbUser.uid])) {
            queuePendingSaveLoginPrompt({
              id: credKey,
              password,
              uid: fbUser.uid,
              displayEmail: fbCleanEmail || loginIdentifier.trim(),
              name: fbUser.displayName || credKey,
              roleLabel: 'Shop Owner',
              portal: 'owner',
            });
          }

          await finalizeSession(fbUser);
        } catch (loginErr) {
          const code = loginErr instanceof Error ? loginErr.message : String(loginErr);
          const failState = await reportLoginFailure(loginIdentifier, code);
          setSecurityState(failState);
          setCaptchaAnswer('');
          setCaptchaPassed(false);
          if (failState.blocked) {
            setError(RATE_LIMIT_ERROR_MESSAGE);
          } else {
            const left = Math.max(0, 5 - failState.failedCount);
            setError(
              `${formatFirebaseAuthError(loginErr)}${
                left > 0 && left < 5 ? ` (${left} attempt${left === 1 ? '' : 's'} remaining)` : ''
              }`
            );
          }
        }
      } else if (mode === 'register-owner') {
        const out = await signUpOwnerWithShop({
          name,
          email: email.trim() || undefined,
          password,
          shopName: businessName,
          phone,
          whatsappNumber,
          countryCode,
          countryIso,
          alternativePhone: alternativePhone.trim() || undefined,
          whatsappVerified,
          whatsappOtpVerified,
          preferredLanguage: lang,
          address,
        });
        if (referralCodeInput.trim()) {
          await registerShopReferralByCode({
            referralCode: referralCodeInput.trim(),
            referredShopId: out.shopId,
            referredShopName: businessName.trim(),
            referredOwnerUid: auth.currentUser?.uid || out.ownerId,
          }).catch(() => {});
        }
        setInfoMsg(
          `Shop created! Shop ID: ${out.shopCode} · Owner ID: ${out.ownerId} · Connection Code: ${out.inviteCode}. Loading workspace...`
        );
        const loginKey = email.trim() || phone.trim();
        if (saveLoginConsent) {
          await saveCredentialsWithConsent({
            id: loginKey,
            password,
            name: name.trim() || businessName.trim(),
          });
          upsertSavedAccountHint({
            identifier: loginKey,
            email: email.trim() || undefined,
            displayName: name.trim() || businessName.trim(),
            roleLabel: 'Shop Owner',
            portal: 'owner',
            autoFillApproved: true,
          });
          setAccountSaveDecision(loginKey, 'saved');
        } else {
          setAccountSaveDecision(loginKey, 'not_now');
        }
        const fbUser = await signInWithEmail(loginKey, password).catch(() => null);
        if (fbUser) await finalizeSession(fbUser);
      } else if (mode === 'register-customer') {
        const cleanEmail = email.trim().toLowerCase();
        await signUpCustomerAccount({
          name: name.trim(),
          email: cleanEmail,
          password,
          phone: phone.trim(),
          city: address.trim(),
        });
        if (auth.currentUser) {
          if (cleanEmail && password) {
            queuePendingSaveLoginPrompt({
              id: cleanEmail,
              password,
              uid: auth.currentUser.uid,
              displayEmail: cleanEmail,
              name: name.trim() || cleanEmail,
              roleLabel: 'Customer',
              portal: 'owner',
            });
          }
          await finalizeSession(auth.currentUser);
        }
      } else if (mode === 'forgot') {
        if (!email.trim() || !email.trim().includes('@')) {
          setError('Please enter your registered email address to receive a password reset link. (براہِ کرم اپنا رجسٹرڈ ای میل درج کریں۔)');
          setLoading(false);
          return;
        }
        const sentTo = await sendPasswordResetEmailForUser(email);
        setInfoMsg(
          `Password reset link sent to ${sentTo}. Check Inbox & Spam to set a new password — your account, UID, roles, and data stay unchanged. (پاس ورڈ ری سیٹ لنک ${sentTo} پر بھیج دیا گیا ہے۔)`
        );
      } else if (mode === 'google-onboarding' && googleUser && onboardRole === 'owner') {
        await completeGoogleShopOnboarding(googleUser, 'owner', {
          name,
          shopName: businessName,
          phone,
          whatsappNumber,
          countryCode,
          countryIso,
          alternativePhone: alternativePhone.trim() || undefined,
          whatsappVerified,
          whatsappOtpVerified,
          preferredLanguage: lang,
          address,
        });
        await finalizeSession(googleUser);
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const pwChecks = getPasswordChecks(password);
  const selectedCountry = getCountryByIso(countryIso) || DEFAULT_COUNTRY;
  const pageDir = getLanguageDirection(lang);

  return (
    <div dir={pageDir} className="min-h-[100dvh] bg-[#090B10] flex flex-col lg:flex-row">
      {/* Left Luxury Brand Showcase */}
      <div className="relative lg:w-1/2 min-h-[220px] lg:min-h-[100dvh] overflow-hidden bg-[#0F172A] flex flex-col justify-between px-5 pb-6 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:p-10">
        {!heroError ? (
          <img
            src="/src/assets/images/atelier_login_hero_1796542937500.jpg"
            alt="MUZAMMIL COLLECTION Boutique"
            referrerPolicy="no-referrer"
            onError={() => setHeroError(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-45"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#090B10] via-[#0F172A] to-[#1E293B]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#090B10] via-[#090B10]/65 to-[#090B10]/45" />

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
              countryIso={countryIso}
            />
          </div>
        </div>

        <div className="relative z-10 mt-8 max-w-lg">
          <h2 className="font-display text-2xl sm:text-4xl font-semibold text-white leading-tight">
            {isRtlLanguage(lang)
              ? `${t(lang, 'welcomeBack')} — ${t(lang, 'appName')}`
              : 'Cloud Multi-Shop Clothing, POS & Financial Platform'}
          </h2>
          <p className="mt-3 text-sm text-slate-300 leading-relaxed">
            Secured by Firebase Authentication &amp; Cloud Firestore with real-time shop synchronization, private
            role-based dashboards, and worldwide multi-country multi-language support.
          </p>
          {onBrowseMarketplace && (
            <button
              type="button"
              onClick={onBrowseMarketplace}
              className="mt-5 px-5 py-3 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#B08314] hover:brightness-105 text-[#080A0F] font-extrabold text-xs sm:text-sm inline-flex items-center gap-2 shadow-lg cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Browse Multi-Shop Clothing Marketplace →</span>
            </button>
          )}
        </div>
      </div>

      {/* Right Auth Panel */}
      <div className="lg:w-1/2 bg-white flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#A8821A] mb-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>
                {mode === 'login'
                  ? 'MARKETPLACE & POS SIGN IN'
                  : mode === 'choose-account'
                    ? 'ACCOUNT TYPE SELECTION'
                    : mode === 'register-owner'
                      ? 'CREATE SHOP OWNER WORKSPACE'
                      : mode === 'register-customer'
                        ? 'CREATE CUSTOMER SHOPPING ACCOUNT'
                        : mode === 'google-onboarding'
                          ? 'COMPLETE WORKSPACE SETUP'
                          : 'PASSWORD RECOVERY'}
              </span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#090B10]">
              {mode === 'login'
                ? t(lang, 'welcomeBack')
                : mode === 'choose-account'
                  ? 'Create New Account'
                  : mode === 'register-owner'
                    ? 'Register New Shop (Shop Owner)'
                    : mode === 'register-customer'
                      ? 'Customer Registration'
                      : mode === 'google-onboarding'
                        ? 'Select Your Account Type'
                        : 'Reset Your Password'}
            </h2>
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

          {mode === 'choose-account' ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                <p className="text-sm font-bold text-[#090B10] leading-relaxed text-right" dir="rtl">
                  براہِ کرم اپنا اکاؤنٹ منتخب کریں۔ کیا آپ دکان کے مالک ہیں یا کسی دکان پر ملازمت کرتے ہیں؟
                </p>
                <p className="text-xs text-slate-600">
                  Please select your account type below. Shop Owners create and manage their shop; Employees connect only to an existing registered shop upon owner approval.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <button
                  type="button"
                  onClick={() => switchMode('register-owner')}
                  className="p-4 rounded-2xl border-2 border-[#D4AF37] bg-[#090B10] text-white hover:bg-[#141926] text-left flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-[#D4AF37] text-[#090B10] flex items-center justify-center shrink-0">
                      <Store className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-extrabold text-[#D4AF37]">1. SHOP OWNER (مالک)</div>
                      <div className="text-xs text-slate-300 mt-0.5">
                        Register a new shop, get Shop ID &amp; Owner ID, 10-day free trial
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#F6E27A]">Select →</span>
                </button>

                <button
                  type="button"
                  onClick={() => switchMode('employee-portal')}
                  className="p-4 rounded-2xl border-2 border-slate-200 hover:border-[#D4AF37] bg-white text-[#090B10] text-left flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-amber-100 text-[#A8821A] flex items-center justify-center shrink-0">
                      <Ticket className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-extrabold text-[#090B10]">2. EMPLOYEE (ملازم)</div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        Verify an existing shop &amp; submit joining request (100% Free Access)
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#A8821A]">Select →</span>
                </button>

                <button
                  type="button"
                  onClick={() => switchMode('register-customer')}
                  className="p-4 rounded-2xl border-2 border-emerald-200 hover:border-emerald-500 bg-emerald-50/40 text-[#090B10] text-left flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <ShoppingBag className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-extrabold text-emerald-950">3. CUSTOMER (خریدار)</div>
                      <div className="text-xs text-slate-700 mt-0.5">
                        Browse multi-shop clothing, order items, request custom outfits &amp; track delivery
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-emerald-700">Select →</span>
                </button>
              </div>

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] hover:text-[#A8821A] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{t(lang, 'backToLogin')}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {mode === 'login' && (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleGoogleSignIn}
                    className="w-full h-11 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 font-semibold text-sm flex items-center justify-center gap-2.5 cursor-pointer"
                  >
                    <span className="w-5 h-5 rounded-full bg-slate-900 text-[#D4AF37] text-xs font-bold flex items-center justify-center">
                      G
                    </span>
                    <span>Continue with Google</span>
                  </button>

                  <div className="flex items-center gap-3 text-[11px] text-slate-400">
                    <span className="h-px flex-1 bg-slate-200" />
                    <span>OR USE MOBILE / EMAIL &amp; PASSWORD</span>
                    <span className="h-px flex-1 bg-slate-200" />
                  </div>
                </div>
              )}

              {mode === 'google-onboarding' && googleUser && (
                <div className="space-y-3">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-2">
                    <div>
                      Signed in as <span className="font-bold text-slate-900">{googleUser.email}</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await signOutFirebase();
                        setGoogleUser(null);
                        switchMode('login');
                      }}
                      className="text-rose-600 font-semibold hover:underline cursor-pointer"
                    >
                      Switch Account
                    </button>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs font-bold text-[#090B10] text-right" dir="rtl">
                    براہِ کرم اپنا اکاؤنٹ منتخب کریں۔ کیا آپ دکان کے مالک ہیں یا کسی دکان پر ملازمت کرتے ہیں؟
                  </div>
                </div>
              )}

              <form method="post" action="#" onSubmit={handleSubmit} className="space-y-3.5">
                {mode === 'google-onboarding' && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setOnboardRole('owner')}
                      className={`p-3 rounded-xl border text-left cursor-pointer ${
                        onboardRole === 'owner'
                          ? 'bg-[#090B10] border-[#D4AF37] text-white'
                          : 'bg-white border-slate-200 text-slate-800'
                      }`}
                    >
                      <Store className={`w-4 h-4 mb-1 ${onboardRole === 'owner' ? 'text-[#D4AF37]' : 'text-slate-500'}`} />
                      <div className="text-xs font-bold">1. SHOP OWNER (مالک)</div>
                      <div className="text-[10px] opacity-75">Create my own shop</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('employee-portal')}
                      className="p-3 rounded-xl border text-left cursor-pointer bg-white border-slate-200 hover:border-amber-400 text-slate-800"
                    >
                      <Ticket className="w-4 h-4 mb-1 text-[#A8821A]" />
                      <div className="text-xs font-bold">2. EMPLOYEE (ملازم)</div>
                      <div className="text-[10px] opacity-75">Open Employee Portal →</div>
                    </button>
                  </div>
                )}

                {(mode === 'register-owner' || (mode === 'google-onboarding' && onboardRole === 'owner')) && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Original Shop Owner Full Name *
                      </label>
                      <div className="relative">
                        <UserIcon className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Original Shop Owner Full Name"
                          className="w-full h-11 ps-10 pe-3.5 rounded-lg border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Shop Name *</label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={businessName}
                          onChange={(e) => setBusinessName(e.target.value)}
                          placeholder="e.g. MUZAMMIL COLLECTION Branch"
                          className="w-full h-11 ps-10 pe-3.5 rounded-lg border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <CountrySelector
                        selectedIso={countryIso}
                        onSelectCountry={(c) => {
                          setCountryIso(c.iso2);
                          setCountryCode(c.callingCode);
                        }}
                        lang={lang}
                        label={`${t(lang, 'country')} & Calling Code (Default: +92)`}
                        showSuggestedLanguages
                        currentLanguage={lang}
                        onSelectLanguage={onToggleLang}
                      />

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Owner Personal Mobile Number *
                        </label>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-slate-400 absolute top-3 start-3" />
                          <input
                            type="tel"
                            required
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder={
                              selectedCountry.iso2 === 'PK'
                                ? '03XXXXXXXXX'
                                : 'X'.repeat(selectedCountry.nationalMinLen || 9)
                            }
                            className="w-full h-10 ps-9 pe-3 rounded-lg border border-slate-300 text-xs"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs font-bold text-emerald-950">
                          Owner WhatsApp Number (Mandatory) *
                        </label>
                        {phone.trim() && (
                          <button
                            type="button"
                            onClick={() => setWhatsappNumber(phone.trim())}
                            className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                          >
                            Same as Mobile
                          </button>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <span className="h-10 px-2.5 rounded-lg border border-emerald-300 bg-white text-xs font-mono font-bold text-emerald-900 flex items-center gap-1 shrink-0">
                          <span>{selectedCountry.flag}</span>
                          <span>{countryCode}</span>
                        </span>
                        <input
                          type="tel"
                          required
                          value={whatsappNumber}
                          onChange={(e) => setWhatsappNumber(e.target.value)}
                          placeholder={
                            selectedCountry.iso2 === 'PK'
                              ? '3001234567'
                              : 'X'.repeat(selectedCountry.nationalMinLen || 9)
                          }
                          className="flex-1 h-10 px-3 rounded-lg border border-emerald-300 bg-white text-xs font-mono"
                        />
                      </div>
                      <WhatsAppOtpVerifier
                        countryIso={countryIso}
                        rawWhatsAppNumber={whatsappNumber}
                        verified={whatsappVerified}
                        onChangeVerified={(v, otpConfirmed) => {
                          setWhatsappVerified(v);
                          if (otpConfirmed !== undefined) setWhatsappOtpVerified(otpConfirmed);
                        }}
                        lang={lang}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Alternative Contact Number (Optional)
                        </label>
                        <input
                          type="tel"
                          value={alternativePhone}
                          onChange={(e) => setAlternativePhone(e.target.value)}
                          placeholder="03XXXXXXXXX (Optional)"
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">City / Address (Optional)</label>
                        <input
                          type="text"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="Market / City"
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Shop Referral Code (Optional)
                        </label>
                        <input
                          type="text"
                          value={referralCodeInput}
                          onChange={(e) => setReferralCodeInput(e.target.value)}
                          placeholder="e.g., MC-1001"
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs"
                        />
                      </div>
                    </div>
                  </>
                )}

                {mode === 'register-customer' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Customer Full Name"
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="customer-reg-email" className="block text-xs font-medium text-slate-700 mb-1">Email Address *</label>
                      <input
                        id="customer-reg-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="customer@example.com"
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="customer-reg-phone" className="block text-xs font-medium text-slate-700 mb-1">Mobile Number *</label>
                        <input
                          id="customer-reg-phone"
                          name="tel"
                          type="tel"
                          autoComplete="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="03XXXXXXXXX"
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs"
                        />
                      </div>
                      <div>
                        <label htmlFor="customer-reg-city" className="block text-xs font-medium text-slate-700 mb-1">City (Optional)</label>
                        <input
                          id="customer-reg-city"
                          name="address-level2"
                          type="text"
                          autoComplete="address-level2"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="Lahore, Karachi..."
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs"
                        />
                      </div>
                    </div>
                  </>
                )}

                {mode === 'login' && (
                  <div className="space-y-2.5">
                    {savedAccounts.length > 0 && (
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-[#0F172A] flex items-center gap-1">
                            <KeyRound className="w-3.5 h-3.5 text-[#A8821A]" />
                            Saved Accounts on This Device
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
                                aria-label={`Remove saved account ${hint.identifier}`}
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

                    <div>
                      <label htmlFor="owner-login-username" className="block text-xs font-medium text-slate-700 mb-1">
                        Mobile Number or Email Address *
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                        <input
                          id="owner-login-username"
                          name="username"
                          type="text"
                          autoComplete="username"
                          required
                          value={loginIdentifier}
                          onFocus={() => speakBilingualGuidance('login_email', { eventKey: 'focus:email', cooldownMs: 25000 })}
                          onChange={(e) => setLoginIdentifier(e.target.value)}
                          placeholder="03XXXXXXXXX or name@example.com"
                          className="w-full h-11 ps-10 pe-3.5 rounded-lg border border-slate-300 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {mode === 'register-owner' && (
                  <div>
                    <label htmlFor="owner-reg-email" className="block text-xs font-medium text-slate-700 mb-1">
                      Email Address (Recommended for Password Reset)
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                      <input
                        id="owner-reg-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="owner@example.com (Optional)"
                        className="w-full h-11 ps-10 pe-3.5 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                  </div>
                )}

                {mode === 'forgot' && (
                  <div className="space-y-2">
                    <label htmlFor="owner-forgot-email" className="block text-xs font-medium text-slate-700 mb-1">
                      {t(lang, 'emailAddress')} *
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                      <input
                        id="owner-forgot-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                        className="w-full h-11 ps-10 pe-3.5 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                    <p className="text-[11px] text-slate-500">
                      For security, your old password is never shown. We will email an official Firebase reset link to your existing registered email — your account UID, roles, permissions, and records remain unchanged. (سیکیورٹی کے لیے پرانا پاس ورڈ ظاہر نہیں کیا جاتا۔ اسی رجسٹرڈ ای میل پر سرکاری ری سیٹ لنک بھیجا جائے گا۔)
                    </p>
                  </div>
                )}

                {mode !== 'forgot' && mode !== 'google-onboarding' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor={
                          mode === 'register-owner' || mode === 'register-customer'
                            ? 'owner-reg-password'
                            : 'owner-login-password'
                        }
                        className="block text-xs font-medium text-slate-700"
                      >
                        {t(lang, 'password')} *
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-medium text-[#A8821A] hover:underline cursor-pointer"
                        >
                          {t(lang, 'forgotPassword')}
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                      <input
                        id={
                          mode === 'register-owner' || mode === 'register-customer'
                            ? 'owner-reg-password'
                            : 'owner-login-password'
                        }
                        name="password"
                        type={showPw ? 'text' : 'password'}
                        autoComplete={mode === 'register-owner' || mode === 'register-customer' ? 'new-password' : 'current-password'}
                        required
                        minLength={mode === 'login' ? 1 : mode === 'register-customer' ? 6 : 8}
                        value={password}
                        onFocus={() => speakBilingualGuidance('login_password', { eventKey: 'focus:pw', cooldownMs: 25000 })}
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

                    {mode === 'register-owner' && password && (
                      <div className="mt-2 grid grid-cols-2 gap-1 text-[11px]">
                        <span className={pwChecks.length ? 'text-emerald-700' : 'text-slate-400'}>• 8+ chars</span>
                        <span className={pwChecks.upper ? 'text-emerald-700' : 'text-slate-400'}>• Uppercase A-Z</span>
                        <span className={pwChecks.lower ? 'text-emerald-700' : 'text-slate-400'}>• Lowercase a-z</span>
                        <span className={pwChecks.digit ? 'text-emerald-700' : 'text-slate-400'}>• Number 0-9</span>
                      </div>
                    )}
                  </div>
                )}

                {(mode === 'register-owner' || mode === 'register-customer') && (
                  <>
                    <div>
                      <label htmlFor="owner-reg-confirm-password" className="block text-xs font-medium text-slate-700 mb-1">
                        {t(lang, 'confirmPassword')} *
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
                        <input
                          id="owner-reg-confirm-password"
                          name="confirm-password"
                          type={showConfirmPw ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={mode === 'register-customer' ? 6 : 8}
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
                        Ask your browser or device&apos;s password manager to remember your login email and password for future sign-ins?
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

                {mode === 'login' && (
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
                )}

                {mode === 'login' && securityState?.blocked && (
                  <div className="p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs space-y-1">
                    <div className="font-bold">{RATE_LIMIT_ERROR_MESSAGE}</div>
                    <div>
                      Temporary security lock active ({Math.max(1, Math.ceil((securityState.retryAfterSeconds || 60) / 60))} minute(s) remaining). Your account data remains completely safe.
                    </div>
                  </div>
                )}

                {mode === 'login' && !securityState?.blocked && securityState?.requiresCaptcha && !captchaPassed && (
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
                  disabled={loading || (mode === 'login' && Boolean(securityState?.blocked))}
                  className="w-full h-11 rounded-lg bg-[#0F172A] hover:bg-[#162038] text-[#D4AF37] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {loading
                    ? t(lang, 'loading')
                    : mode === 'register-owner'
                      ? 'Create Shop Owner Account'
                      : mode === 'register-customer'
                        ? 'Create Customer Account'
                        : mode === 'forgot'
                          ? t(lang, 'sendResetLink')
                          : mode === 'google-onboarding'
                            ? 'Create My Shop Owner Account'
                            : t(lang, 'login')}
                </button>
              </form>

              {/* Role & Separate Employee Login Portal Switchers */}
              <div className="pt-2 space-y-2 text-center text-xs text-slate-600">
                {mode === 'login' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => switchMode('choose-account')}
                      className="px-3 py-2.5 rounded-lg border border-slate-200 hover:border-amber-400 font-semibold text-slate-800 cursor-pointer"
                    >
                      + Create Account (Owner / Staff)
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('employee-portal')}
                      className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-[#D4AF37]/50 hover:bg-[#141923] font-bold text-[#D4AF37] cursor-pointer"
                    >
                      EMPLOYEE LOGIN →
                    </button>
                  </div>
                ) : (
                  mode !== 'google-onboarding' && (
                    <div className="flex flex-wrap items-center justify-center gap-4">
                      <button
                        type="button"
                        onClick={() => switchMode('choose-account')}
                        className="text-xs font-semibold text-[#A8821A] hover:underline cursor-pointer"
                      >
                        Change Account Type
                      </button>
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A] hover:text-[#A8821A] cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>{t(lang, 'backToLogin')}</span>
                      </button>
                    </div>
                  )
                )}
              </div>
            </>
          )}

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-500 flex items-start gap-2">
            <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
            <span>
              MUZAMMIL COLLECTION Cloud Authentication. Contact &amp; Support: <strong className="text-slate-700">03028808901</strong>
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
