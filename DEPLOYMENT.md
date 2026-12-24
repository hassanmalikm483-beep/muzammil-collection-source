# Muzammil Collection — Deployment & Production Checklist

This guide applies to your **existing** Muzammil Collection project and Firebase instance. Do **not** create a new Firebase project or replace your existing database.

## 1. Existing Firebase Configuration

- **Project ID:** `adept-alloy-90h4j`
- **Firestore Database ID:** `ai-studio-muzammilcollecti-eb163324-9cd4-4bb1-b754-4e7df4efb36e`
- **Storage Bucket:** `adept-alloy-90h4j.firebasestorage.app`
- **Config File:** `firebase-applet-config.json` (public Firebase client config only — never place service account keys here)

## 2. Manual Firebase Console Actions

1. **Activate Firebase Storage (Required for cloud file uploads):**
   - Open Firebase Console → Project `adept-alloy-90h4j` → **Storage** → click **Get started**.
   - Keep the existing bucket (`adept-alloy-90h4j.firebasestorage.app`) and deploy `storage.rules` afterward.
   - Until initialized, REST checks against the bucket return HTTP 404.
2. **Deploy Firestore Security Rules & Composite Indexes:**
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes --project adept-alloy-90h4j
   ```
   Wait until all indexes in `firestore.indexes.json` finish building (`Enabled`).
3. **Verify Primary Super Admin Email:**
   - Ensure the Primary Super Admin account has `emailVerified: true` in Firebase Authentication.
   - Set `PRIMARY_SUPER_ADMIN_EMAIL` in server environment variables.
4. **Authorized Domains:**
   - In Firebase Console → **Authentication → Settings → Authorized domains**, verify your production domain (and dev/preview domains if used).

## 3. Free Tier vs Paid / Optional Services

- **Included Free:** Firebase Auth, Cloud Firestore (within Spark free quota), browser Web Speech API voice assistant, client-side QR generation & jsPDF export, PWA manifest, local SQLite audit storage, SpeedX/Web Bluetooth/WebUSB/System Print APIs.
- **Requires Blaze Plan (Optional — Do Not Enable Unless Desired):** Deploying Firebase Cloud Functions (`functions/`) to production requires Firebase Blaze billing. Leave Cloud Functions undeployed if staying strictly on the free tier.
- **Optional External Free-Tier Storage Providers:**
  - **Cloudflare R2** (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`)
  - **Backblaze B2** (`B2_ENDPOINT`, `B2_REGION`, `B2_KEY_ID`, `B2_APPLICATION_KEY`, `B2_BUCKET_NAME`)
  - **Supabase Storage** (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`)
- **Optional SMTP Email Delivery:**
  - Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` for verification/password-reset emails.
- **Optional AI Features:**
  - `GEMINI_API_KEY` (server-side only; never expose in frontend bundles).

## 4. Mandatory Permanent Production Secrets

Generate strong random 64-character hex secrets and store them in your hosting provider's secret manager (never commit `.env` or include it in any ZIP):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Required before going live:
- `NODE_ENV=production`
- `OTP_ENCRYPTION_KEY` (persistent HMAC seal key for QR invoice verification)
- `SESSION_SECRET` (required fallback/session signing key)
- `CAPTCHA_SIGNING_SECRET` (persistent CAPTCHA challenge signing key)
- `PRIMARY_SUPER_ADMIN_EMAIL`
- `FIREBASE_PROJECT_ID=adept-alloy-90h4j`

> **Note:** When `NODE_ENV=production` and neither `OTP_ENCRYPTION_KEY` nor `SESSION_SECRET` is configured, `/api/invoices` intentionally refuses to emit a fake ephemeral HMAC seal and returns an explicit `integrityWarning` instead.

## 5. Server Deployment (Node 22+)

1. Build frontend assets:
   ```bash
   npm ci
   npm run build
   ```
2. Start server on Node 22+:
   ```bash
   NODE_ENV=production npm start
   ```
3. Verify `GET /api/security/health-check` as an authenticated Super Admin and confirm Firestore connectivity, SQLite write access (`data/`), and `environmentSecrets`.
4. Ensure `data/`, `backups/`, and `exports/` are **never** served as static public directories and remain excluded from version control and public ZIP exports.

## 6. Android APK / AAB Signing & Release

1. Follow the Capacitor setup in `README.md` (`npx cap add android && npx cap sync android`).
2. Create an upload keystore and keep it backed up securely **outside** the repository.
3. In Android Studio, build a signed **APK** (sideload/internal QA) or **AAB** (Google Play).
4. Add Bluetooth (`BLUETOOTH_CONNECT`, `BLUETOOTH_SCAN`), USB, Camera (QR scan), and Microphone (voice) runtime permissions as required for Android 12+.

## 7. Real-Hardware QA Checklist (Before Claiming Production Ready)

- [ ] SpeedX Technologies mobile thermal printer pairing & real `58mm`/`80mm` print output (B&W only, QR crispness, multiple copies).
- [ ] Standard color A4/A5 printer test (confirm monochrome forced on thermal, color allowed only on capable printers).
- [ ] Real mobile camera scan of printed QR codes opening `/verify` with zero PII/email leakage.
- [ ] Real Android Chrome microphone & speaker test for Urdu & English voice commands + instant `VOICE OFF` stop.
- [ ] Live Firebase Storage file upload & security rule enforcement after activating Storage in Console.
- [ ] Live FCM push notification delivery on physical Android device.
- [ ] Employee print permission revoke / reprint block verification from Shop Owner dashboard.
- [ ] Verify permanent HMAC seals persist across server restarts once `OTP_ENCRYPTION_KEY` is configured.
