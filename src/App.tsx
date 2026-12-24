import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  ArrowLeftRight,
  BadgePercent,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  CalendarCheck,
  CreditCard,
  Crown,
  DatabaseBackup,
  FileText,
  History,
  Home,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  MessageSquareHeart,
  Moon,
  Package,
  PackagePlus,
  Percent,
  Phone,
  Receipt,
  RotateCcw,
  Scissors,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  Sun,
  Tag,
  Truck,
  UserCircle2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { InvoiceVerificationView } from './components/InvoiceVerificationView';
import { auth, db, isFirestoreOfflineError, isFirestoreTargetConflictError } from './lib/firebase';
import {
  fetchPlatformShopsList,
  hasSuperAdminAccess,
  hasSuperAdminPermission,
  isPrimarySuperAdminUser,
  mapShopDocToSettings,
  resolveCurrentUserSession,
  signOutFirebase,
  subscribePlatformLanguageSettings,
  subscribeUserNotifications,
  updateUserLanguageAndCountryPreference,
  updateUserSaveLoginPreference,
  type PendingApprovalState,
} from './lib/firebaseAuthShop';
import {
  acceptPendingSaveLoginPrompt,
  clearPendingSaveLoginPrompt,
  dismissPendingSaveLoginPrompt,
  subscribePendingSaveLoginPrompt,
  type PendingSavePromptInfo,
} from './lib/credentialManager';
import {
  DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
  ensureShopSubscriptionReminders,
  evaluateShopSubscription,
  markAllSuperAdminNotificationsRead,
  markSubscriptionNotificationRead,
  markSuperAdminNotificationRead,
  registerWebPushTokenIfConfigured,
  subscribePlatformSubscriptionSettings,
  subscribeShopNotifications,
  subscribeSuperAdminNotifications,
} from './lib/subscription';
import { getCountryByIso } from './lib/worldCountries';
import {
  getLanguageDirection,
  getLanguageMeta,
} from './lib/worldLanguages';
import { t } from './i18n';
import type {
  CartItem,
  Language,
  PageId,
  PlatformLanguageSettings,
  PlatformSubscriptionSettings,
  ShopDocument,
  ShopSettings,
  SubscriptionNotification,
  SuperAdminNotification,
  User,
  UserNotification,
} from './types';
import { LanguageSelector } from './components/LanguageSelector';
import { BrandMark } from './components/BrandMark';
import { OfflineIndicator, PWAInstallButton } from './components/PWAComponents';
import { SmartVoiceAssistantPanel, VoiceToggleButton } from './components/SmartVoiceAssistantWidget';
import { UserProfileModal } from './components/UserProfileModal';
import { SplashScreen } from './components/SplashScreen';
import { LoginView } from './components/LoginView';
import { speakBilingualGuidance, speakVoiceNotification } from './lib/voiceAssistant';
import { DashboardView } from './components/DashboardView';
import { StockView } from './components/StockView';
import { PurchaseView } from './components/PurchaseView';
import { PosView } from './components/PosView';
import { DiscountsView } from './components/DiscountsView';
import { CustomersUdhaarView } from './components/CustomersUdhaarView';
import { InvoicesView } from './components/InvoicesView';
import { ReturnsExchangesView } from './components/ReturnsExchangesView';
import { ExpensesReportsView } from './components/ExpensesReportsView';
import { AdminModulesView } from './components/AdminModulesView';
import { BrandManagementView } from './components/BrandManagementView';
import { BillManagementView } from './components/BillManagementView';
import { ContactUsView } from './components/ContactUsView';
import { AttendanceView } from './components/AttendanceView';
import { PrivacyPolicyView } from './components/PrivacyPolicyView';
import { SuperAdminDashboardView } from './components/SuperAdminDashboardView';
import { NotificationsView } from './components/NotificationsView';
import { PublicMarketplaceView } from './components/PublicMarketplaceView';
import { CustomerPortalView } from './components/CustomerPortalView';
import { SellerMarketplaceAndOrdersView } from './components/SellerMarketplaceAndOrdersView';
import { ComplaintsView } from './components/ComplaintsView';
import { PrivateFeedbackModal } from './components/PrivateFeedbackModal';
import { AppStoreGuideView } from './components/AppStoreGuideView';
import {
  SubscriptionManagementView,
  SubscriptionReminderBanner,
  SubscriptionRenewModal,
} from './components/SubscriptionBannerAndModal';
import { SubscriptionLockScreen } from './components/SubscriptionLockScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ShareAppModal, ShareAppQuickButtons } from './components/ShareAppModal';
import { formatBilingualPair } from './lib/bilingualNotifications';
import {
  captureIncomingReferralCode,
  getPendingReferralCode,
  recordUserReferralRegistration,
} from './lib/referrals';

interface NavItem {
  id: PageId;
  label: string;
  icon: typeof Home;
}

function isPlatformSuperAdmin(u: User | null | undefined): boolean {
  return hasSuperAdminAccess(u);
}

function getDefaultLandingPage(u: User): PageId {
  if (u.role === 'customer') return 'marketplace';
  if (isPrimarySuperAdminUser(u)) return 'home';
  if (hasSuperAdminAccess(u)) return 'super-admin';
  if (u.role === 'owner') return 'home';
  return 'sales';
}

function canUserAccessPage(u: User, page: PageId): boolean {
  if (u.role === 'customer') {
    return (
      page === 'marketplace' ||
      page === 'my-orders' ||
      page === 'custom-requests' ||
      page === 'become-seller' ||
      page === 'notifications' ||
      page === 'complaints' ||
      page === 'store-guide' ||
      page === 'contact' ||
      page === 'privacy'
    );
  }
  if (isPrimarySuperAdminUser(u)) {
    return true;
  }
  if (hasSuperAdminAccess(u)) {
    switch (page) {
      case 'super-admin':
      case 'marketplace':
      case 'complaints':
      case 'store-guide':
      case 'privacy':
      case 'contact':
        return true;
      case 'notifications':
        return hasSuperAdminPermission(u, 'canManagePayments') || hasSuperAdminPermission(u, 'canViewBackups');
      case 'backup':
        return hasSuperAdminPermission(u, 'canViewBackups');
      case 'home':
        return hasSuperAdminPermission(u, 'canViewConsolidatedReports');
      default:
        return hasSuperAdminPermission(u, 'canViewConsolidatedReports');
    }
  }
  if (page === 'super-admin') {
    return false;
  }
  if (u.role === 'owner') {
    return true;
  }

  // Strictly isolated Shop Employee permissions
  switch (page) {
    case 'home':
    case 'sales':
    case 'stock':
    case 'add-stock':
    case 'subscription':
    case 'notifications':
    case 'complaints':
    case 'attendance':
    case 'marketplace':
    case 'store-guide':
    case 'privacy':
    case 'contact':
      return true;
    case 'seller-orders':
      return u.permissions.canProcessReturns || u.permissions.canManageStock;
    case 'brands':
      return u.permissions.canManageStock;
    case 'purchases':
    case 'suppliers':
      return u.permissions.canManagePurchases;
    case 'customers':
    case 'udhaar':
    case 'payments':
      return u.permissions.canManageCustomers;
    case 'discounts':
      return u.permissions.canManageDiscounts;
    case 'returns':
    case 'exchanges':
      return u.permissions.canProcessReturns;
    case 'expenses':
      return u.permissions.canManageExpenses;
    case 'bill-management':
    case 'sales-history':
    case 'invoices':
    case 'reports':
    case 'employees':
    case 'settings':
    case 'backup':
    case 'seller-marketplace':
    case 'seller-commissions':
    default:
      return false;
  }
}

export default function App() {
  const initialQuery = useMemo(() => {
    if (typeof window === 'undefined') {
      return { shop: '', marketplace: false, sellerApply: false, ref: '', page: '', verify: '', inv: '' };
    }
    const sp = new URLSearchParams(window.location.search);
    const capturedRef = captureIncomingReferralCode();
    return {
      shop: (sp.get('shop') || '').trim(),
      marketplace: sp.get('marketplace') === '1',
      sellerApply: sp.get('seller') === 'apply',
      ref: (sp.get('ref') || capturedRef || '').trim(),
      page: (sp.get('page') || '').trim(),
      verify: (sp.get('verify') || '').trim(),
      inv: (sp.get('inv') || '').trim(),
    };
  }, []);
  const [activeVerifyRef, setActiveVerifyRef] = useState<string>(() => initialQuery.verify);

  const [splashDismissed, setSplashDismissed] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [shop, setShop] = useState<ShopDocument | null>(null);
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [platformShops, setPlatformShops] = useState<ShopDocument[]>([]);
  const [superAdminShop, setSuperAdminShop] = useState<ShopDocument | null>(null);
  const [pendingGoogleUser, setPendingGoogleUser] = useState<FirebaseUser | null>(null);
  const [pendingApproval, setPendingApproval] = useState<PendingApprovalState | null>(null);
  const [pendingFirebaseUser, setPendingFirebaseUser] = useState<FirebaseUser | null>(null);

  const [guestMarketplaceOpen, setGuestMarketplaceOpen] = useState<boolean>(
    () => Boolean(initialQuery.shop || initialQuery.marketplace || initialQuery.sellerApply || initialQuery.ref)
  );
  const [guestMarketplaceMode, setGuestMarketplaceMode] = useState<'explore' | 'shops' | 'become-seller'>(
    () => (initialQuery.sellerApply || initialQuery.ref ? 'become-seller' : 'explore')
  );
  const [guestShopCode, setGuestShopCode] = useState<string>(() => initialQuery.shop);
  const [guestReferralCode, setGuestReferralCode] = useState<string>(() => initialQuery.ref);
  const [loginPresetMode, setLoginPresetMode] = useState<'login' | 'register-customer' | 'register-owner' | undefined>(
    undefined
  );
  const [customRequestShopId, setCustomRequestShopId] = useState<string>('');
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem('mc_marketplace_cart');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const handleUpdateCart = useCallback((next: CartItem[]) => {
    setCartItems(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('mc_marketplace_cart', JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, []);

  const [lang, setLang] = useState<Language>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('mc_lang') : null;
    return saved && saved.trim() ? saved.trim() : 'en';
  });
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    return window.localStorage.getItem('mc_theme') === 'dark' ? 'dark' : 'light';
  });
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('theme-dark', themeMode === 'dark');
    }
    try {
      window.localStorage.setItem('mc_theme', themeMode);
    } catch {
      // ignore storage errors
    }
  }, [themeMode]);
  const [platformLangSettings, setPlatformLangSettings] = useState<PlatformLanguageSettings | null>(null);
  const [activePage, setActivePage] = useState<PageId>(() => {
    if (typeof window === 'undefined') return 'home';
    const q = new URLSearchParams(window.location.search);
    if (q.get('seller') === 'apply' || q.get('ref')) return 'become-seller';
    if (q.get('shop') || q.get('marketplace') === '1') return 'marketplace';
    const qPage = q.get('page') as PageId | null;
    if (
      qPage &&
      [
        'home',
        'sales',
        'stock',
        'add-stock',
        'subscription',
        'invoices',
        'marketplace',
        'seller-marketplace',
        'seller-orders',
        'seller-commissions',
        'my-orders',
        'custom-requests',
        'become-seller',
        'store-guide',
      ].includes(qPage)
    ) {
      return qPage;
    }
    return 'home';
  });
  const [stockBrandFilter, setStockBrandFilter] = useState<string>('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [pendingSavePrompt, setPendingSavePrompt] = useState<PendingSavePromptInfo | null>(null);
  const [savingPromptCred, setSavingPromptCred] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [subNotifications, setSubNotifications] = useState<SubscriptionNotification[]>([]);
  const [personalNotifications, setPersonalNotifications] = useState<UserNotification[]>([]);
  const [superAdminNotifications, setSuperAdminNotifications] = useState<SuperAdminNotification[]>([]);
  const [subConfig, setSubConfig] = useState<PlatformSubscriptionSettings>(DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS);
  const [showRenewModal, setShowRenewModal] = useState(false);
  const [subClockMs, setSubClockMs] = useState(() => Date.now());

  const notify = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    const pair = formatBilingualPair(msg);
    if (type === 'error') {
      speakVoiceNotification({ en: pair.en, ur: pair.ur, id: `err_${msg}` });
    } else {
      speakVoiceNotification({ en: pair.en, ur: pair.ur, id: `toast_${msg}` });
    }
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 3800);
  }, []);

  useEffect(() => {
    document.documentElement.dir = getLanguageDirection(lang);
    document.documentElement.lang = lang;
    window.localStorage.setItem('mc_lang', lang);
  }, [lang]);

  useEffect(() => {
    return subscribePlatformLanguageSettings((cfg) => {
      setPlatformLangSettings(cfg);
    });
  }, []);

  useEffect(() => {
    return subscribePendingSaveLoginPrompt(setPendingSavePrompt);
  }, []);

  const platformDefaultLangRef = useRef<Language | undefined>(platformLangSettings?.defaultLanguage);
  useEffect(() => {
    platformDefaultLangRef.current = platformLangSettings?.defaultLanguage;
  }, [platformLangSettings?.defaultLanguage]);

  const applyResolvedSession = useCallback(async (fbUser: FirebaseUser) => {
    const res = await resolveCurrentUserSession(fbUser);
    if (res.pendingApproval) {
      setPendingApproval(res.pendingApproval);
      setPendingFirebaseUser(res.firebaseUser);
      setPendingGoogleUser(null);
      setUser(null);
      setShop(null);
      setSettings(null);
      setPlatformShops([]);
      setSuperAdminShop(null);
    } else if (res.needsOnboarding) {
      setPendingApproval(null);
      setPendingFirebaseUser(res.firebaseUser);
      setPendingGoogleUser(res.firebaseUser);
      setUser(null);
      setShop(null);
      setSettings(null);
      setPlatformShops([]);
      setSuperAdminShop(null);
    } else if (res.user) {
      setPendingApproval(null);
      setPendingFirebaseUser(null);
      setPendingGoogleUser(null);
      setUser(res.user);
      setShop(res.shop);
      setSettings(res.settings);

      if (isPlatformSuperAdmin(res.user)) {
        const shops = await fetchPlatformShopsList(res.user).catch(() => []);
        setPlatformShops(shops);
        if (shops.length > 0 && hasSuperAdminPermission(res.user, 'canViewConsolidatedReports')) {
          setSuperAdminShop((curr) => (curr && shops.some((s) => s.shopId === curr.shopId) ? curr : shops[0]));
        } else {
          setSuperAdminShop(null);
        }
      } else {
        setPlatformShops([]);
        setSuperAdminShop(null);
      }

      setActivePage((prev) =>
        canUserAccessPage(res.user!, prev) ? prev : getDefaultLandingPage(res.user!)
      );
      if (res.user.preferredLanguage) {
        setLang(res.user.preferredLanguage);
      } else if (!window.localStorage.getItem('mc_lang') && res.settings?.default_language) {
        setLang(res.settings.default_language);
      } else if (!window.localStorage.getItem('mc_lang') && platformDefaultLangRef.current) {
        setLang(platformDefaultLangRef.current);
      }
    }
  }, []);

  useEffect(() => {
    let onlineRetryHandler: (() => void) | null = null;
    const clearOnlineRetry = () => {
      if (onlineRetryHandler && typeof window !== 'undefined') {
        window.removeEventListener('online', onlineRetryHandler);
        onlineRetryHandler = null;
      }
    };

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      clearOnlineRetry();
      if (!fbUser) {
        setPendingApproval(null);
        setPendingFirebaseUser(null);
        setPendingGoogleUser(null);
        setUser(null);
        setShop(null);
        setSettings(null);
        setPlatformShops([]);
        setSuperAdminShop(null);
        setAuthReady(true);
        return;
      }

      try {
        await applyResolvedSession(fbUser);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to verify session.';
        if (msg.startsWith('NETWORK_OFFLINE:') || isFirestoreOfflineError(err)) {
          notify('Cloud Firestore connection is temporarily offline. Reconnecting automatically...', 'error');
          if (typeof window !== 'undefined') {
            onlineRetryHandler = () => {
              void applyResolvedSession(fbUser).catch(() => {});
            };
            window.addEventListener('online', onlineRetryHandler, { once: true });
          }
        } else if (isFirestoreTargetConflictError(err)) {
          if (typeof window !== 'undefined') {
            window.setTimeout(() => {
              void applyResolvedSession(fbUser).catch(() => {});
            }, 500);
          }
        } else {
          await signOutFirebase().catch(() => {});
          setPendingApproval(null);
          setPendingFirebaseUser(null);
          setPendingGoogleUser(null);
          setUser(null);
          setShop(null);
          setSettings(null);
          setPlatformShops([]);
          setSuperAdminShop(null);
          notify(msg, 'error');
        }
      } finally {
        setAuthReady(true);
      }
    });

    return () => {
      clearOnlineRetry();
      unsub();
    };
  }, [notify, applyResolvedSession]);

  const effectiveUser = useMemo<User | null>(() => {
    if (!user) return null;
    if (isPlatformSuperAdmin(user) && superAdminShop) {
      return {
        ...user,
        shopId: superAdminShop.shopId,
        shopName: superAdminShop.name,
        shopCode: superAdminShop.inviteCode || superAdminShop.shopCode,
        inviteCode: superAdminShop.inviteCode,
      };
    }
    return user;
  }, [user, superAdminShop]);

  const effectiveShop = isPlatformSuperAdmin(user) && superAdminShop ? superAdminShop : shop;
  const effectiveSettings = useMemo(() => {
    if (isPlatformSuperAdmin(user) && superAdminShop) {
      return mapShopDocToSettings(superAdminShop);
    }
    return settings;
  }, [user, superAdminShop, settings]);

  const userId = user?.id ?? '';
  const userRole = user?.role ?? '';
  const userShopId = user?.shopId ?? '';
  const userIsSuperAdmin = isPlatformSuperAdmin(user);
  const userIsPrimarySuperAdmin = isPrimarySuperAdminUser(user);
  const userCanManagePayments = hasSuperAdminPermission(user, 'canManagePayments');
  const userCanViewBackups = hasSuperAdminPermission(user, 'canViewBackups');
  const shopId = shop?.shopId ?? '';

  // Real-time exact-expiry clock tick (every 30s for active shop users)
  useEffect(() => {
    if (!userId || userIsSuperAdmin) return;
    const timer = window.setInterval(() => {
      setSubClockMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [userId, userIsSuperAdmin]);

  // Real-time shop subscription document listener (syncs locks/unlocks/renewals across Owner + Employees)
  useEffect(() => {
    if (!authReady || !userId || userIsSuperAdmin || !shopId) return;
    const unsub = onSnapshot(
      doc(db, 'shops', shopId),
      (snap) => {
        if (snap.exists()) {
          const updated = snap.data() as ShopDocument;
          setShop(updated);
          setSettings(mapShopDocToSettings(updated));
        }
      },
      () => {}
    );
    return () => unsub();
  }, [authReady, userId, userIsSuperAdmin, shopId]);

  // Real-time session revocation & live permission enforcement (immediate logout if suspended/removed)
  useEffect(() => {
    if (!authReady || !userId || userIsPrimarySuperAdmin) return;

    const revokeSession = (reason: string) => {
      void signOutFirebase().catch(() => {});
      setPendingApproval(null);
      setPendingFirebaseUser(null);
      setPendingGoogleUser(null);
      setUser(null);
      setShop(null);
      setSettings(null);
      setPlatformShops([]);
      setSuperAdminShop(null);
      notify(reason, 'error');
    };

    const unsubs: Array<() => void> = [];

    // 1. User status/deletion watcher
    unsubs.push(
      onSnapshot(
        doc(db, 'users', userId),
        (snap) => {
          if (!snap.exists()) {
            revokeSession('Your user account was closed or removed by an administrator.');
            return;
          }
          const uData = snap.data() as Record<string, unknown>;
          const st = String(uData.status || 'active').toLowerCase();
          if (st === 'suspended' || st === 'removed' || st === 'closed' || uData.isActive === false) {
            revokeSession('Your account access has been suspended. Please contact your administrator.');
          }
        },
        () => {}
      )
    );

    // 2. Employee live shop-membership revocation watcher
    if (userRole === 'employee' && userShopId) {
      unsubs.push(
        onSnapshot(
          doc(db, 'shops', userShopId, 'members', userId),
          (snap) => {
            if (!snap.exists()) {
              revokeSession('Your employee access was removed by the Shop Owner.');
              return;
            }
            const mData = snap.data() as Record<string, unknown>;
            if (mData.status !== 'active' || mData.isActive === false) {
              revokeSession('Your employee access has been suspended by the Shop Owner.');
            }
          },
          () => {}
        )
      );
    }

    // 3. Secondary Super Admin live privilege revocation watcher
    if (userRole === 'super_admin') {
      unsubs.push(
        onSnapshot(
          doc(db, 'super_admins', userId),
          (snap) => {
            if (!snap.exists()) {
              revokeSession('Your Super Admin privileges have been revoked.');
              return;
            }
            const saData = snap.data() as Record<string, unknown>;
            if (saData.status !== 'active') {
              revokeSession('Your Super Admin account has been suspended.');
            }
          },
          () => {}
        )
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, userId, userRole, userShopId, userIsPrimarySuperAdmin, notify]);

  // Real-time shop notifications (Owner & read-only Employee alerts)
  useEffect(() => {
    if (!authReady || !userId || userIsSuperAdmin || !shopId) {
      setSubNotifications([]);
      return;
    }
    const unsub = subscribeShopNotifications(shopId, setSubNotifications);
    return () => unsub();
  }, [authReady, userId, userIsSuperAdmin, shopId]);

  // Real-time per-user notifications (Orders, Delivery OTP, Returns, Staff codes)
  const seenNotifIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!authReady || !userId || userIsSuperAdmin) {
      setPersonalNotifications([]);
      seenNotifIdsRef.current = null;
      return;
    }
    const unsub = subscribeUserNotifications(userId, (items) => {
      setPersonalNotifications(items);
      if (seenNotifIdsRef.current === null) {
        seenNotifIdsRef.current = new Set(items.map((n) => n.id));
        return;
      }
      for (const n of items) {
        if (!seenNotifIdsRef.current.has(n.id)) {
          seenNotifIdsRef.current.add(n.id);
          if (!n.read) {
            speakVoiceNotification({
              en: n.titleEn || n.messageEn || '',
              ur: n.titleUr || n.messageUr || '',
              id: n.id,
            });
          }
        }
      }
    });
    return () => unsub();
  }, [authReady, userId, userIsSuperAdmin]);

  // Sync Web Push FCM token silently if notification permission is already granted
  const pushSyncedKeyRef = useRef<string>('');
  useEffect(() => {
    if (!authReady || !user?.id) return;
    const key = `${user.id}_${user.role}`;
    if (pushSyncedKeyRef.current === key) return;
    pushSyncedKeyRef.current = key;
    void registerWebPushTokenIfConfigured(user, { silentOnlyIfGranted: true }).catch(() => {});
  }, [authReady, user]);

  // Real-time persistent Super Admin alerts (Payments, 20-Payment Summaries, Backups)
  useEffect(() => {
    if (
      !authReady ||
      !userId ||
      !userIsSuperAdmin ||
      (!userCanManagePayments && !userCanViewBackups)
    ) {
      setSuperAdminNotifications([]);
      return;
    }
    const unsub = subscribeSuperAdminNotifications(setSuperAdminNotifications);
    return () => unsub();
  }, [authReady, userId, userIsSuperAdmin, userCanManagePayments, userCanViewBackups]);

  // Real-time platform EasyPaisa & subscription settings
  useEffect(() => {
    if (!authReady || !userId) {
      setSubConfig(DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS);
      return;
    }
    const unsub = subscribePlatformSubscriptionSettings(setSubConfig);
    return () => unsub();
  }, [authReady, userId]);

  const lastCheckedReminderKeyRef = useRef<string>('');
  useEffect(() => {
    if (!authReady || userRole !== 'owner' || !shop?.shopId) return;
    const evalRes = evaluateShopSubscription(shop, subClockMs, subConfig);
    if (evalRes.isLegacyUnset || evalRes.isExpired || !evalRes.activeReminderMilestone) return;
    const cycleId = shop.subscriptionCycleId || `cycle_${evalRes.expiresAtMs}`;
    const reminderKey = `${shop.shopId}|${cycleId}|${evalRes.activeReminderMilestone}|${subNotifications.length}`;
    if (lastCheckedReminderKeyRef.current === reminderKey) return;
    lastCheckedReminderKeyRef.current = reminderKey;
    void ensureShopSubscriptionReminders(shop, subNotifications, true);
  }, [authReady, userRole, shop, subNotifications, subClockMs, subConfig]);

  const shopSubEval = useMemo(
    () => evaluateShopSubscription(effectiveShop, subClockMs, subConfig),
    [effectiveShop, subClockMs, subConfig]
  );

  const handleToggleLang = async (nextLang: Language) => {
    setLang(nextLang);
    if (user?.id) {
      const langMeta = getLanguageMeta(nextLang);
      setUser((prev) =>
        prev
          ? {
              ...prev,
              preferredLanguage: nextLang,
              preferredLanguageName: langMeta.nativeName,
            }
          : prev
      );
      await updateUserLanguageAndCountryPreference(user.id, user.shopId, {
        preferredLanguage: nextLang,
      }).catch(() => {});
    }
  };

  const handleUpdatePersonalCountry = async (countryIso: string) => {
    if (!user?.id) return;
    const country = getCountryByIso(countryIso);
    if (!country || !country.policyAllowed) return;
    setUser((prev) =>
      prev
        ? {
            ...prev,
            countryIso: country.iso2,
            countryName: country.name,
            countryFlag: country.flag,
            countryCode: country.callingCode,
          }
        : prev
    );
    await updateUserLanguageAndCountryPreference(user.id, user.shopId, {
      countryIso: country.iso2,
    }).catch(() => {});
    notify(`${country.flag} ${country.name} (${country.callingCode}) saved to your profile.`);
  };

  const handleLogout = async () => {
    clearPendingSaveLoginPrompt();
    await signOutFirebase().catch(() => {});
    setPendingApproval(null);
    setPendingFirebaseUser(null);
    setPendingGoogleUser(null);
    setUser(null);
    setShop(null);
    setSettings(null);
    setPlatformShops([]);
    setSuperAdminShop(null);
    setMoreOpen(false);
    setProfileOpen(false);
    setGuestMarketplaceOpen(false);
    setLoginPresetMode(undefined);
    setActivePage('home');
  };

  const handleUpdateSavePreference = async (enabled: boolean) => {
    if (!user?.id) return;
    setUser((prev) => (prev ? { ...prev, saveLoginPreference: enabled } : prev));
    await updateUserSaveLoginPreference(user.id, enabled);
  };

  const handleAcceptSavePrompt = async () => {
    if (!pendingSavePrompt) return;
    setSavingPromptCred(true);
    try {
      const { storedInPasswordManager } = await acceptPendingSaveLoginPrompt();
      if (user?.id) {
        await handleUpdateSavePreference(true);
      }
      notify(
        storedInPasswordManager
          ? 'Login details saved securely to your device password manager.'
          : 'Account remembered on this device for faster sign-in.'
      );
    } finally {
      setSavingPromptCred(false);
    }
  };

  const handleDismissSavePrompt = async () => {
    dismissPendingSaveLoginPrompt();
    if (user?.id) {
      await handleUpdateSavePreference(false);
    }
  };

  const isCreatorAdmin = isPlatformSuperAdmin(effectiveUser);

  const { sidebarItems, coreMoreItems, secondaryMoreItems } = useMemo(() => {
    if (!effectiveUser) {
      return {
        sidebarItems: [] as NavItem[],
        coreMoreItems: [] as NavItem[],
        secondaryMoreItems: [] as NavItem[],
      };
    }

    if (effectiveUser.role === 'customer') {
      const custCore: NavItem[] = [
        { id: 'marketplace', label: 'Marketplace', icon: Store },
        { id: 'my-orders', label: 'My Orders', icon: Package },
        { id: 'custom-requests', label: 'Custom Suits', icon: Scissors },
        { id: 'become-seller', label: 'Become a Seller', icon: BadgePercent },
      ];
      const custSecondary: NavItem[] = [
        { id: 'notifications', label: t(lang, 'navNotifications'), icon: Bell },
        { id: 'complaints', label: 'Complaints', icon: FileText },
        { id: 'store-guide', label: 'App & APK Guide', icon: BookOpen },
        { id: 'privacy', label: t(lang, 'navPrivacy'), icon: ShieldCheck },
        { id: 'contact', label: t(lang, 'navContact'), icon: Phone },
      ];
      return {
        sidebarItems: [...custCore, ...custSecondary],
        coreMoreItems: custCore,
        secondaryMoreItems: custSecondary,
      };
    }

    const primaryIds = new Set<PageId>(['home', 'stock', 'add-stock', 'sales', 'subscription']);

    const coreList: NavItem[] = [
      { id: 'marketplace', label: 'Public Marketplace', icon: Store },
      { id: 'seller-orders', label: 'Online Orders', icon: Package },
      { id: 'seller-marketplace', label: 'Seller Storefront', icon: BadgePercent },
      { id: 'seller-commissions', label: '2% Commissions', icon: Percent },
      { id: 'notifications', label: t(lang, 'navNotifications'), icon: Bell },
      { id: 'bill-management', label: t(lang, 'navShopManagement'), icon: Building2 },
      { id: 'employees', label: t(lang, 'navEmployees'), icon: Users },
      { id: 'customers', label: t(lang, 'navCustomers'), icon: Users },
      { id: 'suppliers', label: t(lang, 'navSuppliers'), icon: Truck },
      { id: 'purchases', label: t(lang, 'navPurchases'), icon: History },
      { id: 'sales-history', label: t(lang, 'navSalesHistory'), icon: Receipt },
      { id: 'expenses', label: t(lang, 'navExpenses'), icon: CreditCard },
      { id: 'reports', label: t(lang, 'navReports'), icon: BarChart3 },
      { id: 'settings', label: t(lang, 'navSettings'), icon: Settings },
    ];

    const secondaryList: NavItem[] = [
      { id: 'brands', label: t(lang, 'navBrands'), icon: Tag },
      { id: 'invoices', label: t(lang, 'navInvoices'), icon: FileText },
      { id: 'discounts', label: t(lang, 'navDiscounts'), icon: Percent },
      { id: 'udhaar', label: t(lang, 'navUdhaar'), icon: Wallet },
      { id: 'payments', label: t(lang, 'navPayments'), icon: CreditCard },
      { id: 'returns', label: t(lang, 'navReturns'), icon: RotateCcw },
      { id: 'exchanges', label: t(lang, 'navExchanges'), icon: ArrowLeftRight },
      { id: 'attendance', label: t(lang, 'navAttendance'), icon: CalendarCheck },
      { id: 'backup', label: t(lang, 'navBackup'), icon: DatabaseBackup },
      { id: 'complaints', label: 'Complaints', icon: FileText },
      { id: 'store-guide', label: 'App & APK Guide', icon: BookOpen },
      { id: 'privacy', label: t(lang, 'navPrivacy'), icon: ShieldCheck },
      { id: 'contact', label: t(lang, 'navContact'), icon: Phone },
    ];

    const desktopCandidates: NavItem[] = [
      { id: 'home', label: t(lang, 'navHome'), icon: Home },
      { id: 'stock', label: t(lang, 'navStock'), icon: Boxes },
      { id: 'add-stock', label: t(lang, 'navAddStock'), icon: PackagePlus },
      { id: 'sales', label: t(lang, 'navSales'), icon: ShoppingBag },
      { id: 'subscription', label: t(lang, 'navSubscription'), icon: ShieldCheck },
    ];
    const desktopPrimary: NavItem[] = desktopCandidates.filter((item) =>
      canUserAccessPage(effectiveUser, item.id)
    );

    const permittedCore = coreList.filter(
      (item) => !primaryIds.has(item.id) && canUserAccessPage(effectiveUser, item.id)
    );
    const permittedSecondary = secondaryList.filter(
      (item) => !primaryIds.has(item.id) && canUserAccessPage(effectiveUser, item.id)
    );

    const superAdminItem: NavItem[] = isPlatformSuperAdmin(effectiveUser)
      ? [{ id: 'super-admin', label: t(lang, 'navSuperAdmin'), icon: Crown }]
      : [];

    return {
      sidebarItems: [...desktopPrimary, ...superAdminItem, ...permittedCore, ...permittedSecondary],
      coreMoreItems: permittedCore,
      secondaryMoreItems: permittedSecondary,
    };
  }, [effectiveUser, lang]);

  // Exact Fixed Bottom Navigation Tabs in Strict Required Order:
  // 1. HOME -> 2. STOCK -> 3. ADD STOCK -> 4. POS SALES -> 5. RENEW / SUBSCRIPTION -> 6. MENU
  const fixedBottomTabs = useMemo(
    () => [
      { id: 'home' as const, label: 'HOME', icon: Home },
      { id: 'stock' as const, label: 'STOCK', icon: Boxes },
      { id: 'add-stock' as const, label: 'ADD STOCK', icon: PackagePlus },
      { id: 'sales' as const, label: 'POS SALES', icon: ShoppingBag },
      { id: 'subscription' as const, label: 'RENEW', icon: ShieldCheck },
    ],
    []
  );

  const customerBottomTabs = useMemo(
    () => [
      { id: 'marketplace' as const, label: 'MARKET', icon: Store },
      { id: 'my-orders' as const, label: 'ORDERS', icon: Package },
      { id: 'custom-requests' as const, label: 'CUSTOM', icon: Scissors },
      { id: 'become-seller' as const, label: 'SELLER', icon: BadgePercent },
    ],
    []
  );

  const logoUrl = effectiveSettings?.logo_url || '/logo-192.webp';
  const shopTitle = effectiveSettings?.shop_name || effectiveUser?.shopName || 'MUZAMMIL COLLECTION';

  // Public Secure Invoice QR Verification Route (no login required, strictly privacy-safe)
  if (activeVerifyRef) {
    return (
      <InvoiceVerificationView
        verificationRef={activeVerifyRef}
        invoiceHint={initialQuery.inv}
        onBack={() => {
          setActiveVerifyRef('');
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('verify');
            url.searchParams.delete('inv');
            window.history.replaceState({}, '', url.toString());
          }
        }}
      />
    );
  }

  if (!splashDismissed) {
    return (
      <AnimatePresence>
        <SplashScreen
          key="mc-splash"
          shopName={shopTitle}
          designerName="HASAN AYUB"
          logoUrl={logoUrl}
          onContinue={() => setSplashDismissed(true)}
        />
      </AnimatePresence>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] bg-[#080A0F] text-[#D6AF37] flex flex-col items-center justify-center p-6">
        <BrandMark logoUrl={logoUrl} size="md" />
        <p className="mt-4 text-xs font-semibold tracking-widest uppercase">Loading MUZAMMIL COLLECTION...</p>
      </div>
    );
  }

  if (!effectiveUser || pendingGoogleUser || pendingApproval) {
    if (guestMarketplaceOpen && !pendingGoogleUser && !pendingApproval) {
      return (
        <div className="min-h-[100dvh] bg-[#F4F6F9] text-[#10182D] flex flex-col">
          <header className="sticky top-0 z-30 min-h-14 bg-[#080A0F] border-b border-[#D6AF37]/25 px-3 sm:px-6 flex items-center justify-between gap-2 text-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandMark logoUrl={logoUrl} size="sm" />
              <div className="min-w-0 leading-tight">
                <div className="font-display text-sm sm:text-base font-bold text-[#D6AF37] truncate">
                  MUZAMMIL COLLECTION
                </div>
                <div className="text-[10px] text-slate-300 truncate">
                  CREATED BY: HASAN AYUB
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <LanguageSelector
                compact
                darkButton
                selectedLanguage={lang}
                onSelectLanguage={handleToggleLang}
              />
              <button
                type="button"
                onClick={() => {
                  setLoginPresetMode('register-customer');
                  setGuestMarketplaceOpen(false);
                }}
                className="hidden sm:inline-flex h-8 px-3 rounded-lg border border-white/20 bg-white/5 hover:bg-white/10 text-xs font-semibold items-center cursor-pointer"
              >
                Customer Sign Up
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginPresetMode('login');
                  setGuestMarketplaceOpen(false);
                }}
                className="h-8 px-3 rounded-lg bg-[#D6AF37] text-[#080A0F] text-xs font-bold cursor-pointer"
              >
                Sign In / Portal
              </button>
            </div>
          </header>
          <main className="flex-1 p-3 sm:p-6 max-w-7xl w-full mx-auto">
            <PublicMarketplaceView
              currentUser={null}
              initialShopCodeOrId={guestShopCode}
              initialMode={guestMarketplaceMode}
              initialReferralCode={guestReferralCode}
              cartItems={cartItems}
              onUpdateCart={handleUpdateCart}
              onOpenLoginModal={(mode, refCode) => {
                if (refCode) setGuestReferralCode(refCode);
                if (mode === 'register_customer') {
                  setLoginPresetMode('register-customer');
                } else if (mode === 'register_shop' || mode === 'owner') {
                  setLoginPresetMode('register-owner');
                } else {
                  setLoginPresetMode('login');
                }
                setGuestMarketplaceOpen(false);
              }}
            />
          </main>
          <OfflineIndicator lang={lang} />
          {toast && (() => {
            const pair = formatBilingualPair(toast.msg);
            return (
              <div
                className={`fixed bottom-6 end-4 z-50 px-4 py-3 rounded-xl shadow-lg border text-xs font-medium max-w-sm space-y-0.5 ${
                  toast.type === 'error'
                    ? 'bg-red-950 border-red-800 text-white'
                    : 'bg-[#10182D] border-[#D6AF37]/50 text-[#D6AF37]'
                }`}
              >
                <div dir="ltr" className="font-semibold leading-snug">{pair.en}</div>
                <div dir="rtl" className="text-[11px] opacity-95 leading-snug">{pair.ur}</div>
              </div>
            );
          })()}
        </div>
      );
    }

    const urlPortal =
      typeof window !== 'undefined' &&
      (window.location.search.includes('portal=employee') || window.location.hash === '#employee-login')
        ? 'employee'
        : 'owner';
    return (
      <>
        <LoginView
          shopName="MUZAMMIL COLLECTION"
          designerName="HASAN AYUB"
          logoUrl={logoUrl}
          lang={lang}
          pendingGoogleUser={pendingGoogleUser}
          pendingApproval={pendingApproval}
          pendingFirebaseUser={pendingFirebaseUser}
          initialPortal={urlPortal}
          initialAuthMode={loginPresetMode}
          initialReferralCode={guestReferralCode}
          onBrowseMarketplace={() => {
            setGuestMarketplaceMode('explore');
            setGuestMarketplaceOpen(true);
          }}
          onToggleLang={handleToggleLang}
          onRefreshSession={applyResolvedSession}
          onAuthenticated={(u, sh, s) => {
            setPendingApproval(null);
            setPendingFirebaseUser(null);
            setPendingGoogleUser(null);
            setUser(u);
            setShop(sh);
            setSettings(s);
            const pendingRef = getPendingReferralCode() || guestReferralCode;
            if (pendingRef && u?.id) {
              void recordUserReferralRegistration({ newUser: u, referralCode: pendingRef });
            }
            if (isPlatformSuperAdmin(u)) {
              void fetchPlatformShopsList(u)
                .then((shops) => {
                  setPlatformShops(shops);
                  if (shops.length > 0 && hasSuperAdminPermission(u, 'canViewConsolidatedReports')) {
                    setSuperAdminShop(shops[0]);
                  }
                })
                .catch(() => {});
            }
            setActivePage(getDefaultLandingPage(u));
            if (u.preferredLanguage) {
              setLang(u.preferredLanguage);
            } else if (s?.default_language && !window.localStorage.getItem('mc_lang')) {
              setLang(s.default_language);
            }
          }}
        />
        <OfflineIndicator lang={lang} />
        {toast && (() => {
          const pair = formatBilingualPair(toast.msg);
          return (
            <div
              className={`fixed bottom-6 end-4 z-50 px-4 py-3 rounded-xl shadow-lg border text-xs font-medium max-w-sm space-y-0.5 ${
                toast.type === 'error'
                  ? 'bg-red-950 border-red-800 text-white'
                  : 'bg-[#10182D] border-[#D6AF37]/50 text-[#D6AF37]'
              }`}
            >
              <div dir="ltr" className="font-semibold leading-snug">{pair.en}</div>
              <div dir="rtl" className="text-[11px] opacity-95 leading-snug">{pair.ur}</div>
            </div>
          );
        })()}
      </>
    );
  }

  const activeUser = effectiveUser;

  if (activeUser.role !== 'customer' && !isCreatorAdmin && effectiveShop && shopSubEval.isLocked) {
    return (
      <>
        <ErrorBoundary>
          <SubscriptionLockScreen
            shop={effectiveShop}
            user={activeUser}
            evaluation={shopSubEval}
            lang={lang}
            config={subConfig}
            onToggleLang={handleToggleLang}
            onShopUpdated={setShop}
            onRefresh={() => {
              setSubClockMs(Date.now());
              if (auth.currentUser) {
                void applyResolvedSession(auth.currentUser).catch(() => {});
              }
            }}
            onSignOut={handleLogout}
            onNotify={notify}
          />
        </ErrorBoundary>
        <OfflineIndicator lang={lang} />
        {toast && (() => {
          const pair = formatBilingualPair(toast.msg);
          return (
            <div
              className={`fixed bottom-6 end-4 z-50 px-4 py-3 rounded-xl shadow-lg border text-xs font-medium max-w-sm space-y-0.5 ${
                toast.type === 'error'
                  ? 'bg-red-950 border-red-800 text-white'
                  : 'bg-[#10182D] border-[#D6AF37]/50 text-[#D6AF37]'
              }`}
            >
              <div dir="ltr" className="font-semibold leading-snug">{pair.en}</div>
              <div dir="rtl" className="text-[11px] opacity-95 leading-snug">{pair.ur}</div>
            </div>
          );
        })()}
      </>
    );
  }

  const navigate = (page: PageId) => {
    if (!canUserAccessPage(activeUser, page)) {
      setActivePage(getDefaultLandingPage(activeUser));
      setMoreOpen(false);
      return;
    }
    if (page === 'stock') setStockBrandFilter('');
    setActivePage(page);
    setMoreOpen(false);
    if (page === 'sales') speakBilingualGuidance('pos_open', { eventKey: 'page:sales', cooldownMs: 45000 });
    else if (page === 'stock') speakBilingualGuidance('stock_open', { eventKey: 'page:stock', cooldownMs: 45000 });
    else if (page === 'invoices') speakBilingualGuidance('print_bill', { eventKey: 'page:invoices', cooldownMs: 45000 });
    else if (page === 'home') speakBilingualGuidance('dashboard_open', { eventKey: 'page:home', cooldownMs: 60000 });
  };

  const effectivePage: PageId = canUserAccessPage(activeUser, activePage)
    ? activePage
    : getDefaultLandingPage(activeUser);

  const handleEnterShopAsSuperAdmin = (targetShop: ShopDocument) => {
    if (!isCreatorAdmin || !hasSuperAdminPermission(activeUser, 'canViewConsolidatedReports')) return;
    setSuperAdminShop(targetShop);
    setActivePage('home');
    notify(`Full Super Admin control opened for ${targetShop.name}`);
  };

  const handleSwitchSuperAdminShop = (shopId: string) => {
    if (!isCreatorAdmin || !hasSuperAdminPermission(activeUser, 'canViewConsolidatedReports')) return;
    const match = platformShops.find((s) => s.shopId === shopId) || null;
    setSuperAdminShop(match);
  };

  const canEmployeeAddStock =
    activeUser.role !== 'employee' ||
    activeUser.permissions.canManagePurchases ||
    activeUser.permissions.canManageStock;

  const renderContent = () => {
    if (effectivePage === 'super-admin' && !isCreatorAdmin) {
      return <DashboardView lang={lang} user={activeUser} shop={effectiveShop} onNavigate={navigate} onNotify={notify} />;
    }

    switch (effectivePage) {
      case 'super-admin':
        return (
          <SuperAdminDashboardView
            lang={lang}
            user={activeUser}
            onEnterShop={handleEnterShopAsSuperAdmin}
            onOpenNotifications={() => navigate('notifications')}
            unreadNotificationsCount={superAdminNotifications.filter((n) => !n.read).length}
            onNotify={notify}
          />
        );
      case 'home':
        return (
          <DashboardView
            lang={lang}
            user={activeUser}
            shop={effectiveShop}
            platformShops={isCreatorAdmin ? platformShops : undefined}
            subEvaluation={shopSubEval}
            subConfig={subConfig}
            onSelectShop={isCreatorAdmin ? handleSwitchSuperAdminShop : undefined}
            onOpenMenu={() => setMoreOpen(true)}
            onOpenRenewModal={() => setShowRenewModal(true)}
            onNavigate={navigate}
            onNotify={notify}
          />
        );
      case 'stock':
        return (
          <StockView
            key={`${activeUser.shopId}_${stockBrandFilter}`}
            lang={lang}
            user={activeUser}
            initialBrandFilter={stockBrandFilter}
            onNotify={notify}
          />
        );
      case 'brands':
        return (
          <BrandManagementView
            lang={lang}
            user={activeUser}
            onSelectBrandForStock={(brandName) => {
              setStockBrandFilter(brandName);
              setActivePage('stock');
              setMoreOpen(false);
            }}
          />
        );
      case 'bill-management':
        return (
          <BillManagementView
            lang={lang}
            user={activeUser}
            shop={effectiveShop}
            settings={effectiveSettings}
            onShopUpdated={(s) => (isCreatorAdmin ? setSuperAdminShop(s) : setShop(s))}
            onSettingsUpdated={setSettings}
          />
        );
      case 'add-stock':
        if (!canEmployeeAddStock) {
          return (
            <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-lg mx-auto text-center space-y-3">
              <div className="w-12 h-12 rounded-xl bg-[#10182D] text-[#D6AF37] flex items-center justify-center mx-auto">
                <Lock className="w-5 h-5" />
              </div>
              <h3 className="font-display text-lg font-bold text-[#10182D]">Add Stock Access Restricted</h3>
              <p className="text-xs text-slate-600">
                Your employee account currently has read-only catalog access. Ask your Shop Owner to enable Purchase or Stock Management permissions.
              </p>
              <button
                type="button"
                onClick={() => navigate('stock')}
                className="h-10 px-4 rounded-lg bg-[#10182D] text-[#D6AF37] text-xs font-semibold cursor-pointer"
              >
                View Stock Catalog
              </button>
            </div>
          );
        }
        return (
          <PurchaseView
            lang={lang}
            user={activeUser}
            settings={effectiveSettings}
            defaultTab="new-purchase"
            onNotify={notify}
          />
        );
      case 'purchases':
        return (
          <PurchaseView
            lang={lang}
            user={activeUser}
            settings={effectiveSettings}
            defaultTab="purchases"
            onNotify={notify}
          />
        );
      case 'suppliers':
        return (
          <PurchaseView
            lang={lang}
            user={activeUser}
            settings={effectiveSettings}
            defaultTab="suppliers"
            onNotify={notify}
          />
        );
      case 'marketplace':
      case 'become-seller':
        return (
          <PublicMarketplaceView
            currentUser={activeUser}
            initialShopCodeOrId={guestShopCode}
            initialMode={effectivePage === 'become-seller' ? 'become-seller' : 'explore'}
            initialReferralCode={guestReferralCode}
            cartItems={cartItems}
            onUpdateCart={handleUpdateCart}
            onOpenLoginModal={() => setProfileOpen(true)}
            onNavigate={navigate}
            onOpenCustomRequestForShop={(sId) => {
              setCustomRequestShopId(sId);
              navigate('custom-requests');
            }}
          />
        );
      case 'my-orders':
        return <CustomerPortalView user={activeUser} defaultTab="orders" onNavigate={navigate} />;
      case 'custom-requests':
        return (
          <CustomerPortalView
            user={activeUser}
            defaultTab="custom"
            preselectedCustomShopId={customRequestShopId}
            onNavigate={navigate}
          />
        );
      case 'seller-orders':
        return (
          <SellerMarketplaceAndOrdersView
            user={activeUser}
            shop={effectiveShop}
            defaultTab="orders"
            onNotify={notify}
          />
        );
      case 'seller-marketplace':
        return (
          <SellerMarketplaceAndOrdersView
            user={activeUser}
            shop={effectiveShop}
            defaultTab="storefront"
            onNotify={notify}
          />
        );
      case 'seller-commissions':
        return (
          <SellerMarketplaceAndOrdersView
            user={activeUser}
            shop={effectiveShop}
            defaultTab="commissions"
            onNotify={notify}
          />
        );
      case 'store-guide':
        return <AppStoreGuideView />;
      case 'sales':
        return <PosView lang={lang} user={activeUser} settings={effectiveSettings} onNotify={notify} />;
      case 'discounts':
        return (
          <DiscountsView
            lang={lang}
            user={activeUser}
            onNotify={notify}
            onOpenMarketplaceOffers={() => navigate('seller-marketplace')}
          />
        );
      case 'customers':
        return <CustomersUdhaarView lang={lang} user={activeUser} settings={effectiveSettings} defaultTab="customers" onNotify={notify} />;
      case 'udhaar':
        return <CustomersUdhaarView lang={lang} user={activeUser} settings={effectiveSettings} defaultTab="udhaar" onNotify={notify} />;
      case 'payments':
        return <CustomersUdhaarView lang={lang} user={activeUser} settings={effectiveSettings} defaultTab="payments" onNotify={notify} />;
      case 'sales-history':
      case 'invoices':
        return <InvoicesView lang={lang} user={activeUser} settings={effectiveSettings} onNotify={notify} />;
      case 'returns':
        return <ReturnsExchangesView lang={lang} user={activeUser} defaultTab="returns" onNotify={notify} />;
      case 'exchanges':
        return <ReturnsExchangesView lang={lang} user={activeUser} defaultTab="exchanges" onNotify={notify} />;
      case 'expenses':
        return <ExpensesReportsView lang={lang} user={activeUser} defaultTab="expenses" onNotify={notify} />;
      case 'reports':
        return <ExpensesReportsView lang={lang} user={activeUser} defaultTab="reports" onNotify={notify} />;
      case 'attendance':
        return <AttendanceView lang={lang} user={activeUser} onNotify={notify} />;
      case 'employees':
        return (
          <AdminModulesView
            lang={lang}
            user={activeUser}
            shop={effectiveShop}
            settings={effectiveSettings}
            defaultTab="employees"
            onShopUpdated={(s) => (isCreatorAdmin ? setSuperAdminShop(s) : setShop(s))}
            onSettingsUpdated={setSettings}
            onNotify={notify}
          />
        );
      case 'settings':
        return (
          <AdminModulesView
            lang={lang}
            user={activeUser}
            shop={effectiveShop}
            settings={effectiveSettings}
            defaultTab="settings"
            onShopUpdated={(s) => (isCreatorAdmin ? setSuperAdminShop(s) : setShop(s))}
            onSettingsUpdated={setSettings}
            onNotify={notify}
          />
        );
      case 'backup':
        return (
          <AdminModulesView
            lang={lang}
            user={activeUser}
            shop={effectiveShop}
            settings={effectiveSettings}
            defaultTab="backup"
            onShopUpdated={(s) => (isCreatorAdmin ? setSuperAdminShop(s) : setShop(s))}
            onSettingsUpdated={setSettings}
            onNotify={notify}
          />
        );
      case 'subscription':
        return effectiveShop ? (
          <SubscriptionManagementView
            shop={effectiveShop}
            user={activeUser}
            evaluation={shopSubEval}
            notifications={subNotifications}
            lang={lang}
            config={subConfig}
            onShopUpdated={setShop}
            onMarkRead={(nid) => {
              void markSubscriptionNotificationRead(effectiveShop.shopId, nid);
            }}
            onNotify={notify}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-xl mx-auto text-center space-y-4 shadow-xs">
            <div className="w-12 h-12 rounded-xl bg-[#080A0F] text-[#D4AF37] flex items-center justify-center mx-auto">
              <CreditCard className="w-6 h-6" />
            </div>
            <h2 className="font-display text-lg font-bold text-[#10182D]">
              {isCreatorAdmin
                ? lang === 'ur'
                  ? 'دکان کی سبسکرپشن کا جائزہ لینے کے لیے دکان منتخب کریں'
                  : 'Select a Shop or Open Super Admin Subscription Panel'
                : lang === 'ur'
                  ? 'دکان کی سبسکرپشن تفصیلات لوڈ ہو رہی ہیں...'
                  : 'Shop Subscription Details Unavailable'}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isCreatorAdmin
                ? 'Choose a shop below to preview its owner billing view, or open the Super Admin Panel to review all EasyPaisa payment requests, advance plans, and activations.'
                : 'Your shop profile is currently syncing. Click Refresh below to reload your subscription status and EasyPaisa renewal page.'}
            </p>
            {isCreatorAdmin && platformShops.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) handleSwitchSuperAdminShop(e.target.value);
                  }}
                  className="h-10 px-3 rounded-xl border border-slate-300 text-xs font-semibold text-[#10182D] bg-white"
                >
                  <option value="">Select a shop to inspect...</option>
                  {platformShops.map((sh) => (
                    <option key={sh.shopId} value={sh.shopId}>
                      {sh.name} ({sh.shopCode})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {isCreatorAdmin && (
                <button
                  type="button"
                  onClick={() => navigate('super-admin')}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#10182D] text-[#D6AF37] text-xs font-bold cursor-pointer"
                >
                  Open Super Admin Panel
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (auth.currentUser) {
                    void applyResolvedSession(auth.currentUser).catch(() => {});
                  }
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 bg-[#F4F6F9] hover:bg-slate-200/70 text-[#10182D] text-xs font-semibold cursor-pointer"
              >
                {lang === 'ur' ? 'دوبارہ کوشش کریں' : 'Refresh Subscription Status'}
              </button>
              <button
                type="button"
                onClick={() => navigate('home')}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold cursor-pointer"
              >
                {t(lang, 'navHome')}
              </button>
            </div>
          </div>
        );
      case 'notifications':
        return (
          <NotificationsView
            lang={lang}
            user={activeUser}
            shopName={shopTitle}
            superAdminNotifications={superAdminNotifications}
            shopNotifications={subNotifications}
            onMarkSuperAdminRead={(nid) => {
              void markSuperAdminNotificationRead(activeUser, nid);
            }}
            onMarkAllSuperAdminRead={() => {
              void markAllSuperAdminNotificationsRead(activeUser, superAdminNotifications);
            }}
            onMarkShopRead={(nid) => {
              if (effectiveShop) {
                void markSubscriptionNotificationRead(effectiveShop.shopId, nid);
              }
            }}
            onNavigate={navigate}
            onNotify={notify}
          />
        );
      case 'complaints':
        return (
          <ComplaintsView
            user={activeUser}
            mode={isCreatorAdmin ? 'admin' : 'user'}
            onNotify={notify}
          />
        );
      case 'privacy':
        return <PrivacyPolicyView lang={lang} />;
      case 'contact':
        return (
          <ContactUsView
            lang={lang}
            shopName={shopTitle}
            designerName="HASAN AYUB"
            logoUrl={logoUrl}
            currentUser={activeUser}
            isPrimarySuperAdmin={isPrimarySuperAdminUser(activeUser)}
            onNotify={notify}
          />
        );
      default:
        return (
          <DashboardView
            lang={lang}
            user={activeUser}
            shop={effectiveShop}
            platformShops={isCreatorAdmin ? platformShops : undefined}
            subEvaluation={shopSubEval}
            subConfig={subConfig}
            onSelectShop={isCreatorAdmin ? handleSwitchSuperAdminShop : undefined}
            onOpenMenu={() => setMoreOpen(true)}
            onOpenRenewModal={() => setShowRenewModal(true)}
            onNavigate={navigate}
            onNotify={notify}
          />
        );
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#F4F6F9] text-[#10182D] flex flex-col lg:flex-row overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#080A0F] text-white border-e border-[#D6AF37]/20 no-print">
        <div className="p-5 border-b border-[#D6AF37]/15 flex items-center gap-3">
          <BrandMark logoUrl={logoUrl} size="sm" />
          <div className="min-w-0">
            <div className="font-display text-sm font-bold text-[#D6AF37] truncate">
              MUZAMMIL COLLECTION
            </div>
            <div className="text-[10px] text-[#E8D595]/80 truncate">
              CREATED BY: HASAN AYUB
            </div>
          </div>
        </div>

        {activeUser.role !== 'customer' && (activeUser.role !== 'super_admin' || superAdminShop) && (
          <div className="px-4 py-2.5 border-b border-white/10 text-[11px] bg-[#10182D]/60 space-y-0.5">
            <div className="font-semibold text-white truncate">{activeUser.shopName || shopTitle}</div>
            {activeUser.shopCode && (
              <div className="text-[10px] font-mono text-[#D6AF37] tabular-nums">Shop ID: {activeUser.shopCode}</div>
            )}
            {activeUser.ownerId && (
              <div className="text-[10px] font-mono text-slate-300 tabular-nums">Owner ID: {activeUser.ownerId}</div>
            )}
            {activeUser.role === 'employee' && activeUser.employeeCode && (
              <div className="text-[10px] font-mono text-emerald-300 tabular-nums">
                Emp Code: {activeUser.employeeCode}
              </div>
            )}
          </div>
        )}

        <nav className="flex-1 overflow-y-auto p-3 space-y-0.5 text-xs">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = effectivePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg transition-colors text-start cursor-pointer ${
                  active
                    ? 'bg-[#10182D] border border-[#D6AF37]/35 text-[#D6AF37] font-semibold'
                    : 'text-slate-300 hover:bg-white/5 hover:text-[#F6E27A]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#D6AF37]/15 space-y-1.5 text-xs">
          <button
            type="button"
            onClick={() => setFeedbackOpen(true)}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#F6E27A] hover:bg-white/10 cursor-pointer"
          >
            <MessageSquareHeart className="w-4 h-4 text-[#D6AF37] shrink-0" />
            <span className="truncate">اپنی رائے دیں / Feedback</span>
          </button>
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-300 hover:bg-white/5 hover:text-white cursor-pointer"
          >
            <UserCircle2 className="w-4 h-4 text-[#D6AF37] shrink-0" />
            <span className="truncate">{activeUser.name}</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-300 hover:bg-white/5 hover:text-[#D6AF37] cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{t(lang, 'logout')}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex-1 min-w-0 lg:ps-64 flex flex-col min-h-[100dvh] pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 min-h-14 pt-[env(safe-area-inset-top)] bg-[#080A0F]/95 backdrop-blur-md border-b border-[#D6AF37]/25 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 text-white no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden">
              <BrandMark logoUrl={logoUrl} size="sm" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="font-display text-sm sm:text-base font-bold tracking-wide text-[#D6AF37] truncate">
                {shopTitle}
              </div>
              <div className="text-[10px] sm:text-[11px] font-medium text-slate-300 truncate">
                Created by Malik Hassan Ayub
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isCreatorAdmin && (
              <button
                type="button"
                onClick={() => navigate('super-admin')}
                className="h-8 px-2.5 rounded-lg bg-[#D6AF37] hover:brightness-105 text-[#080A0F] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Crown className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Super Admin</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('notifications')}
              aria-label="Notification History"
              className="relative h-8 w-8 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-[#D6AF37] flex items-center justify-center cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {(() => {
                const unread = isCreatorAdmin
                  ? superAdminNotifications.filter((n) => !n.read).length
                  : subNotifications.filter((n) => !n.read).length +
                    personalNotifications.filter((n) => !n.read).length;
                return unread > 0 ? (
                  <span className="absolute -top-1 -end-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                    {unread > 99 ? '99+' : unread}
                  </span>
                ) : null;
              })()}
            </button>

            <div className="hidden md:flex items-center">
              <ShareAppQuickButtons
                user={activeUser}
                compact
                darkSurface
                onOpenShareModal={() => setShareModalOpen(true)}
                onNotify={notify}
              />
            </div>

            <VoiceToggleButton compact darkSurface onNotify={notify} />
            <button
              type="button"
              onClick={() => setThemeMode((m) => (m === 'dark' ? 'light' : 'dark'))}
              aria-label={themeMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={themeMode === 'dark' ? 'Light Mode' : 'Dark Mode'}
              className="h-8 w-8 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-[#D6AF37] flex items-center justify-center cursor-pointer"
            >
              {themeMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <PWAInstallButton lang={lang} compact />
            <LanguageSelector
              compact
              darkButton
              selectedLanguage={lang}
              onSelectLanguage={handleToggleLang}
              countryIso={activeUser.countryIso || effectiveShop?.ownerCountryIso}
            />

            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className="h-8 px-2 sm:px-2.5 rounded-lg border border-[#D6AF37]/40 bg-white/5 hover:bg-white/10 text-[#D6AF37] flex items-center gap-1.5 cursor-pointer"
              aria-label="My Profile"
              title="My Profile & Account Security"
            >
              <UserCircle2 className="w-4 h-4 shrink-0" />
              <span className="hidden md:inline text-[11px] font-semibold max-w-[110px] truncate text-white">
                {activeUser.name}
              </span>
            </button>
          </div>
        </header>

        {/* Post-Login Save Login Details Prompt (shown only when user has not decided yet) */}
        {pendingSavePrompt && (
          <div className="no-print mx-3 sm:mx-6 mt-3 p-3.5 rounded-xl border border-[#D6AF37]/50 bg-[#10182D] text-white shadow-lg flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#D6AF37]/15 border border-[#D6AF37]/40 text-[#D6AF37] flex items-center justify-center shrink-0 mt-0.5">
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="min-w-0 text-xs">
                <div className="font-bold text-[#F6E27A]">Save Login Details?</div>
                <p className="text-[11px] text-slate-300 leading-snug">
                  Would you like to save login details for{' '}
                  <strong className="text-white">{pendingSavePrompt.displayEmail}</strong> in your device&apos;s password manager for faster autofill?
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleDismissSavePrompt()}
                className="h-8 px-3 rounded-lg border border-white/20 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Not Now
              </button>
              <button
                type="button"
                disabled={savingPromptCred}
                onClick={() => void handleAcceptSavePrompt()}
                className="h-8 px-3.5 rounded-lg bg-[#D6AF37] hover:brightness-105 text-[#080A0F] text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {savingPromptCred ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        )}

        {/* Non-Intrusive Owner Subscription Urdu Reminder Banner */}
        {effectiveShop && !isCreatorAdmin && activeUser.role === 'owner' && (
          <div className="no-print">
            <SubscriptionReminderBanner
              shop={effectiveShop}
              user={activeUser}
              evaluation={shopSubEval}
              notifications={subNotifications}
              lang={lang}
              config={subConfig}
              onOpenRenewModal={() => setShowRenewModal(true)}
              onOpenSubscriptionPage={() => navigate('subscription')}
              onMarkRead={(nid) => {
                void markSubscriptionNotificationRead(effectiveShop.shopId, nid);
              }}
            />
          </div>
        )}

        {/* Viewport */}
        <main className="flex-1 min-w-0 p-3 sm:p-6 max-w-7xl w-full mx-auto">
          <ErrorBoundary key={`${effectivePage}_${effectiveUser.shopId}`} compact>
            {renderContent()}
          </ErrorBoundary>
        </main>

        {/* Application Footer */}
        <footer className="no-print border-t border-slate-200 bg-white/80 px-4 sm:px-6 py-3 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-[#10182D]">
            <span>MUZAMMIL COLLECTION</span>
            <span className="text-slate-300">·</span>
            <span className="text-[#A8821A]">Created by Malik Hassan Ayub.</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              className="text-[#8B6914] hover:text-[#10182D] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <MessageSquareHeart className="w-3.5 h-3.5" />
              <span>اپنی رائے دیں / Feedback</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('contact')}
              className="text-slate-600 hover:text-[#10182D] font-medium cursor-pointer"
            >
              About Application &amp; Support
            </button>
            <span className="font-mono text-slate-400">03028808901</span>
          </div>
        </footer>
      </div>

      {/* Fixed 6-Tab Mobile Bottom Navigation Bar in Exact Order:
          1. HOME · 2. STOCK · 3. ADD STOCK · 4. POS SALES · 5. RENEW / SUBSCRIPTION · 6. MENU */}
      <nav
        aria-label="Primary Mobile Navigation"
        className={`lg:hidden fixed bottom-0 inset-x-0 z-40 h-[calc(4rem+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] bg-[#080A0F] border-t border-slate-800/90 grid ${
          activeUser.role === 'customer' ? 'grid-cols-5' : 'grid-cols-6'
        } items-center text-[9px] sm:text-[10px] font-bold tracking-wide uppercase no-print shadow-[0_-4px_20px_rgba(0,0,0,0.28)]`}
      >
        {(activeUser.role === 'customer' ? customerBottomTabs : fixedBottomTabs).map((tab) => {
          const Icon = tab.icon;
          const active = effectivePage === tab.id && !moreOpen;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => navigate(tab.id)}
              className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-1 px-0.5 transition-colors cursor-pointer ${
                active ? 'text-[#D6AF37]' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
              <span className="truncate max-w-full leading-none">{tab.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-1 px-0.5 transition-colors cursor-pointer ${
            moreOpen ? 'text-[#D6AF37]' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Menu className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="truncate max-w-full leading-none">MENU</span>
        </button>
      </nav>

      {/* Responsive "MENU" / All Modules Drawer */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end lg:items-center lg:justify-center lg:p-6 no-print"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full lg:max-w-2xl bg-white rounded-t-3xl lg:rounded-3xl max-h-[84dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-200">
              <div>
                <div className="font-display text-base font-bold text-[#10182D]">Menu &amp; Modules</div>
                <div className="text-[11px] text-slate-500">
                  {activeUser.name} · {activeUser.shopName || 'MUZAMMIL COLLECTION'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
                aria-label="Close More Menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Strictly Exclusive Owner-Only Super Admin Button */}
            {isCreatorAdmin && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => navigate('super-admin')}
                  className={`w-full p-3.5 rounded-xl border flex items-center justify-between cursor-pointer ${
                    effectivePage === 'super-admin'
                      ? 'bg-[#10182D] border-[#D6AF37] text-[#D6AF37]'
                      : 'bg-[#080A0F] border-[#D6AF37]/40 text-white'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-[#D6AF37] text-[#080A0F] flex items-center justify-center">
                      <Crown className="w-5 h-5" />
                    </div>
                    <div className="text-start">
                      <div className="text-xs font-bold text-[#D6AF37] uppercase tracking-wider">Super Admin</div>
                      <div className="text-[11px] text-slate-300">All Shops, Owners, Consolidated Stock &amp; P&amp;L</div>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#D6AF37]">Open →</span>
                </button>
              </div>
            )}

            {/* Primary Management Modules */}
            {coreMoreItems.length > 0 && (
              <div className="mt-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Management &amp; Records
                </div>
                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  {coreMoreItems.map((item) => {
                    const Icon = item.icon;
                    const active = effectivePage === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigate(item.id)}
                        className={`min-h-[76px] p-3 rounded-xl border flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#10182D] border-[#10182D] text-[#D6AF37]'
                            : 'bg-[#F4F6F9] border-slate-200 text-[#10182D] hover:border-slate-300'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                        <span className="line-clamp-2 text-[11px] font-semibold leading-tight">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Secondary Operations & Support */}
            {secondaryMoreItems.length > 0 && (
              <div className="mt-5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Operations &amp; Support
                </div>
                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  {secondaryMoreItems.map((item) => {
                    const Icon = item.icon;
                    const active = effectivePage === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigate(item.id)}
                        className={`min-h-[72px] p-2.5 rounded-xl border flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#10182D] border-[#10182D] text-[#D6AF37]'
                            : 'bg-white border-slate-200 text-[#10182D] hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span className="line-clamp-2 text-[11px] font-medium leading-tight">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Universal App Sharing & Referral Buttons */}
            <div className="mt-5 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#10182D]">Share App &amp; Earn Referrals</div>
              <ShareAppQuickButtons
                user={activeUser}
                compact
                onOpenShareModal={() => {
                  setMoreOpen(false);
                  setShareModalOpen(true);
                }}
                onNotify={notify}
              />
            </div>

            {/* Private Feedback Entry */}
            <div className="mt-4 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setFeedbackOpen(true);
                }}
                className="w-full h-11 rounded-xl bg-[#FDFBF3] hover:bg-[#F7F0D4] border border-[#D4AF37]/50 text-[#0B1220] text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <MessageSquareHeart className="w-4 h-4 text-[#8B6914]" />
                <span>اپنی رائے دیں — Give Your Feedback</span>
              </button>
            </div>

            {/* My Profile & Logout */}
            <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-2 gap-3 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setProfileOpen(true);
                }}
                className="h-11 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[#10182D] font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <UserCircle2 className="w-4 h-4 text-[#10182D]" />
                <span>{t(lang, 'navMyProfile')}</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="h-11 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{t(lang, 'logout')}</span>
              </button>
            </div>
            <div className="mt-3 text-center text-[11px] font-semibold text-[#A8821A]">
              MUZAMMIL COLLECTION · Created by Malik Hassan Ayub
            </div>
          </div>
        </div>
      )}

      {/* My Profile & Account Security Modal */}
      <UserProfileModal
        isOpen={profileOpen}
        user={activeUser}
        shopTitle={shopTitle}
        lang={lang}
        onSelectLanguage={handleToggleLang}
        onUpdateCountry={handleUpdatePersonalCountry}
        onUpdateSavePreference={handleUpdateSavePreference}
        onClose={() => setProfileOpen(false)}
        onLogout={handleLogout}
        onNotify={notify}
      />

      {/* Universal App Sharing Modal */}
      <ShareAppModal
        isOpen={shareModalOpen}
        user={activeUser}
        onClose={() => setShareModalOpen(false)}
        onNotify={notify}
      />

      {/* Private Feedback Modal (Visible only to Sender & Primary Super Admin) */}
      <PrivateFeedbackModal
        user={activeUser}
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        onNotify={notify}
      />

      {/* Toast Notification (Mandatory Bilingual: English top, Urdu underneath) */}
      {toast && (() => {
        const pair = formatBilingualPair(toast.msg);
        return (
          <div
            className={`fixed bottom-20 lg:bottom-6 end-4 z-50 px-4 py-3 rounded-xl shadow-lg border text-xs font-medium max-w-sm no-print space-y-0.5 ${
              toast.type === 'error'
                ? 'bg-red-950 border-red-800 text-white'
                : 'bg-[#10182D] border-[#D6AF37]/50 text-[#D6AF37]'
            }`}
          >
            <div dir="ltr" className="font-semibold leading-snug">{pair.en}</div>
            <div dir="rtl" className="text-[11px] opacity-95 leading-snug">{pair.ur}</div>
          </div>
        );
      })()}

      {effectiveShop && activeUser.role === 'owner' && (
        <SubscriptionRenewModal
          isOpen={showRenewModal}
          onClose={() => setShowRenewModal(false)}
          shop={effectiveShop}
          user={activeUser}
          evaluation={shopSubEval}
          lang={lang}
          config={subConfig}
          onNotify={notify}
        />
      )}

      <SmartVoiceAssistantPanel
        user={activeUser}
        onNavigate={(p) => navigate(p as PageId)}
        onNotify={notify}
      />
      <OfflineIndicator lang={lang} />
    </div>
  );
}
