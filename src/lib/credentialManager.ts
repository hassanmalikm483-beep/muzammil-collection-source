/**
 * Safe Credential Management & Non-Sensitive Device Account Hints
 *
 * SECURITY GUARANTEES:
 * 1. NEVER stores plaintext passwords in localStorage, sessionStorage, Firestore, SQLite, URLs, or logs.
 * 2. Password storage is strictly delegated to the browser / OS Credential Management API
 *    (PasswordCredential / Android AutofillManager) ONLY after explicit user permission ("Save").
 * 3. Device account switcher stores ONLY non-sensitive display hints (identifier, displayName, role, portal).
 */

export interface SavedAccountHint {
  uid?: string;
  identifier: string;
  email?: string;
  displayName: string;
  roleLabel: string;
  portal: 'owner' | 'employee';
  lastUsedAtUtc: string;
  autoFillApproved: boolean;
}

export type SaveLoginDecision = 'saved' | 'not_now' | 'unset';

export interface AccountSavePreference {
  identifierKey: string;
  decision: SaveLoginDecision;
  updatedAtUtc: string;
}

export interface PendingSavePromptInfo {
  id: string;
  uid?: string;
  displayEmail: string;
  name: string;
  roleLabel: string;
  portal: 'owner' | 'employee';
}

interface PasswordCredentialConstructor {
  new (data: { id: string; password: string; name?: string; iconURL?: string } | HTMLFormElement): Credential & {
    id: string;
    password?: string;
    name?: string;
  };
}

interface RetrievedPasswordCredential extends Credential {
  id: string;
  password?: string;
  name?: string;
}

const SAVED_ACCOUNTS_STORAGE_KEY = 'mc_saved_accounts_v1';
const LOGIN_PREFS_STORAGE_KEY = 'mc_login_prefs_v1';
const MAX_SAVED_HINTS = 8;

// Private module-level RAM-only reference for an active unconfirmed post-login save offer.
// Never serialized, logged, or placed in React state or web storage; auto-cleared after 2 minutes or decision.
let _pendingPromptInfo: PendingSavePromptInfo | null = null;
let _pendingSecretRef: { id: string; password: string; name?: string } | null = null;
let _pendingExpiryTimer: ReturnType<typeof setTimeout> | null = null;
const _promptListeners = new Set<(info: PendingSavePromptInfo | null) => void>();

function notifyPromptListeners(): void {
  const snapshot = _pendingPromptInfo ? { ..._pendingPromptInfo } : null;
  _promptListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // ignore listener errors
    }
  });
}

export function normalizeAccountKey(raw: string): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('@')) return clean;
  let digits = clean.replace(/\D/g, '');
  if (digits.length >= 10 && digits.length <= 15) {
    if (digits.startsWith('0092')) {
      digits = digits.slice(2);
    }
    if (digits.length === 12 && digits.startsWith('923')) {
      digits = `0${digits.slice(2)}`;
    } else if (digits.length === 10 && digits.startsWith('3')) {
      digits = `0${digits}`;
    }
    return digits;
  }
  return clean;
}

export function sanitizeSavedAccountHint(raw: unknown): SavedAccountHint | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const identifier = typeof rec.identifier === 'string' ? rec.identifier.trim() : '';
  if (!identifier) return null;

  return {
    ...(typeof rec.uid === 'string' && rec.uid.trim() ? { uid: rec.uid.trim() } : {}),
    identifier,
    ...(typeof rec.email === 'string' && rec.email.trim() && !rec.email.toLowerCase().endsWith('@muzammil.local')
      ? { email: rec.email.trim().toLowerCase() }
      : {}),
    displayName: typeof rec.displayName === 'string' && rec.displayName.trim() ? rec.displayName.trim() : identifier,
    roleLabel: typeof rec.roleLabel === 'string' && rec.roleLabel.trim() ? rec.roleLabel.trim() : 'Account',
    portal: rec.portal === 'employee' ? 'employee' : 'owner',
    lastUsedAtUtc:
      typeof rec.lastUsedAtUtc === 'string' && rec.lastUsedAtUtc.trim()
        ? rec.lastUsedAtUtc.trim()
        : new Date().toISOString(),
    autoFillApproved: Boolean(rec.autoFillApproved),
  };
}

export function isPasswordCredentialApiSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const win = window as unknown as { PasswordCredential?: PasswordCredentialConstructor };
  return (
    typeof navigator.credentials === 'object' &&
    navigator.credentials !== null &&
    typeof navigator.credentials.store === 'function' &&
    typeof win.PasswordCredential === 'function'
  );
}

export function readSavedAccountHints(portalFilter?: 'owner' | 'employee'): SavedAccountHint[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const sanitized = parsed
      .map(sanitizeSavedAccountHint)
      .filter((item): item is SavedAccountHint => item !== null);
    if (portalFilter) {
      return sanitized.filter((item) => item.portal === portalFilter);
    }
    return sanitized;
  } catch {
    return [];
  }
}

function writeSavedAccountHints(items: SavedAccountHint[]): void {
  if (typeof window === 'undefined') return;
  try {
    const sanitized = items
      .map(sanitizeSavedAccountHint)
      .filter((item): item is SavedAccountHint => item !== null)
      .slice(0, MAX_SAVED_HINTS);
    window.localStorage.setItem(SAVED_ACCOUNTS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage quota errors
  }
}

export function upsertSavedAccountHint(input: {
  uid?: string;
  identifier: string;
  email?: string;
  displayName?: string;
  roleLabel?: string;
  portal: 'owner' | 'employee';
  autoFillApproved?: boolean;
}): SavedAccountHint | null {
  const cleanIdentifier = String(input.identifier || '').trim();
  if (!cleanIdentifier) return null;
  const targetKey = normalizeAccountKey(cleanIdentifier);

  const hint = sanitizeSavedAccountHint({
    uid: input.uid,
    identifier: cleanIdentifier,
    email: input.email,
    displayName: input.displayName || cleanIdentifier,
    roleLabel: input.roleLabel || (input.portal === 'employee' ? 'Employee' : 'Shop Owner'),
    portal: input.portal,
    lastUsedAtUtc: new Date().toISOString(),
    autoFillApproved: input.autoFillApproved ?? true,
  });
  if (!hint) return null;

  const existing = readSavedAccountHints().filter(
    (item) => normalizeAccountKey(item.identifier) !== targetKey && (!hint.uid || item.uid !== hint.uid)
  );
  writeSavedAccountHints([hint, ...existing]);
  return hint;
}

export function removeSavedAccountHint(identifierOrUid: string): SavedAccountHint[] {
  const clean = String(identifierOrUid || '').trim();
  const key = normalizeAccountKey(clean);
  const next = readSavedAccountHints().filter(
    (item) => item.uid !== clean && normalizeAccountKey(item.identifier) !== key
  );
  writeSavedAccountHints(next);
  setAccountSaveDecision(clean, 'unset');
  void preventAutoSilentSignIn();
  return next;
}

export function clearAllSavedAccountHints(): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(SAVED_ACCOUNTS_STORAGE_KEY);
      window.localStorage.removeItem(LOGIN_PREFS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  void preventAutoSilentSignIn();
}

function readPrefsMap(): Record<string, AccountSavePreference> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOGIN_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, AccountSavePreference>) : {};
  } catch {
    return {};
  }
}

function writePrefsMap(map: Record<string, AccountSavePreference>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOGIN_PREFS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function getAccountSaveDecision(identifierOrUid: string): SaveLoginDecision {
  const key = normalizeAccountKey(identifierOrUid);
  if (!key) return 'unset';
  const map = readPrefsMap();
  return map[key]?.decision || 'unset';
}

export function setAccountSaveDecision(identifierOrUid: string, decision: SaveLoginDecision): void {
  const key = normalizeAccountKey(identifierOrUid);
  if (!key) return;
  const map = readPrefsMap();
  if (decision === 'unset') {
    delete map[key];
  } else {
    map[key] = {
      identifierKey: key,
      decision,
      updatedAtUtc: new Date().toISOString(),
    };
  }
  writePrefsMap(map);
}

export function shouldOfferSaveLoginPrompt(identifiers: Array<string | undefined>): boolean {
  const keys = identifiers.map((v) => normalizeAccountKey(v || '')).filter(Boolean);
  if (keys.length === 0) return false;
  const savedHints = readSavedAccountHints();
  for (const k of keys) {
    const decision = getAccountSaveDecision(k);
    if (decision === 'saved' || decision === 'not_now') {
      return false;
    }
    if (savedHints.some((h) => normalizeAccountKey(h.identifier) === k || normalizeAccountKey(h.email || '') === k)) {
      return false;
    }
  }
  return true;
}

export async function saveCredentialsWithConsent(opts: {
  id: string;
  password: string;
  name?: string;
}): Promise<{ storedInPasswordManager: boolean }> {
  const id = String(opts.id || '').trim();
  const password = String(opts.password || '');
  if (!id || !password) {
    return { storedInPasswordManager: false };
  }
  if (!isPasswordCredentialApiSupported()) {
    return { storedInPasswordManager: false };
  }
  try {
    const win = window as unknown as { PasswordCredential: PasswordCredentialConstructor };
    const cred = new win.PasswordCredential({
      id,
      password,
      name: (opts.name || id).trim(),
    });
    await navigator.credentials.store(cred);
    return { storedInPasswordManager: true };
  } catch {
    return { storedInPasswordManager: false };
  }
}

export async function requestSavedCredentialFromDevice(): Promise<{
  id: string;
  password: string;
  name?: string;
} | null> {
  if (typeof navigator === 'undefined' || !navigator.credentials?.get) {
    return null;
  }
  try {
    const cred = (await navigator.credentials.get({
      password: true,
      mediation: 'optional',
    } as CredentialRequestOptions)) as RetrievedPasswordCredential | null;

    if (cred && cred.type === 'password' && cred.id && cred.password) {
      return {
        id: cred.id,
        password: cred.password,
        name: cred.name,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function preventAutoSilentSignIn(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.credentials?.preventSilentAccess) {
    return;
  }
  try {
    await navigator.credentials.preventSilentAccess();
  } catch {
    // ignore unsupported environments
  }
}

export function queuePendingSaveLoginPrompt(opts: {
  id: string;
  password: string;
  uid?: string;
  displayEmail: string;
  name: string;
  roleLabel: string;
  portal: 'owner' | 'employee';
}): void {
  clearPendingSaveLoginPrompt();
  if (!opts.id.trim() || !opts.password) return;

  _pendingSecretRef = {
    id: opts.id.trim(),
    password: opts.password,
    name: opts.name.trim(),
  };
  _pendingPromptInfo = {
    id: opts.id.trim(),
    uid: opts.uid,
    displayEmail: opts.displayEmail.trim(),
    name: opts.name.trim() || opts.displayEmail.trim(),
    roleLabel: opts.roleLabel,
    portal: opts.portal,
  };
  _pendingExpiryTimer = setTimeout(() => {
    clearPendingSaveLoginPrompt();
  }, 120_000);
  notifyPromptListeners();
}

export function getPendingSaveLoginPrompt(): PendingSavePromptInfo | null {
  return _pendingPromptInfo ? { ..._pendingPromptInfo } : null;
}

export function subscribePendingSaveLoginPrompt(
  listener: (info: PendingSavePromptInfo | null) => void
): () => void {
  _promptListeners.add(listener);
  listener(getPendingSaveLoginPrompt());
  return () => {
    _promptListeners.delete(listener);
  };
}

export async function acceptPendingSaveLoginPrompt(): Promise<{
  savedHint: SavedAccountHint | null;
  storedInPasswordManager: boolean;
}> {
  const info = _pendingPromptInfo;
  const secret = _pendingSecretRef;
  if (!info || !secret) {
    clearPendingSaveLoginPrompt();
    return { savedHint: null, storedInPasswordManager: false };
  }

  const { storedInPasswordManager } = await saveCredentialsWithConsent({
    id: secret.id,
    password: secret.password,
    name: secret.name,
  });

  const savedHint = upsertSavedAccountHint({
    uid: info.uid,
    identifier: info.id,
    email: info.displayEmail.includes('@') ? info.displayEmail : undefined,
    displayName: info.name,
    roleLabel: info.roleLabel,
    portal: info.portal,
    autoFillApproved: true,
  });

  setAccountSaveDecision(info.id, 'saved');
  if (info.uid) setAccountSaveDecision(info.uid, 'saved');
  clearPendingSaveLoginPrompt();
  return { savedHint, storedInPasswordManager };
}

export function dismissPendingSaveLoginPrompt(): void {
  if (_pendingPromptInfo) {
    setAccountSaveDecision(_pendingPromptInfo.id, 'not_now');
    if (_pendingPromptInfo.uid) {
      setAccountSaveDecision(_pendingPromptInfo.uid, 'not_now');
    }
  }
  clearPendingSaveLoginPrompt();
}

export function clearPendingSaveLoginPrompt(): void {
  if (_pendingExpiryTimer) {
    clearTimeout(_pendingExpiryTimer);
    _pendingExpiryTimer = null;
  }
  _pendingSecretRef = null;
  _pendingPromptInfo = null;
  notifyPromptListeners();
}
