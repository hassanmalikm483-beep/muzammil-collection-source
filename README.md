# Muzammil Collection

Multi-shop POS, inventory, billing, marketplace, subscription, employee accountability, QR invoice verification, portable thermal printing, and bilingual (English / Urdu) voice-assisted management platform built on React 19, Vite, Express, TypeScript, Firebase (Auth + Firestore), and local SQLite audit storage.

> **Important:** The source code ZIP (`Muzammil-Collection-Final-Complete-Source-Code.zip`) contains the complete project source code. It is **not** an installable Android APK/AAB. Follow the Capacitor steps below to generate an Android build when needed.

## Existing Firebase Project (Do Not Replace)

- **Project ID:** `adept-alloy-90h4j`
- **Firestore Database ID:** `ai-studio-muzammilcollecti-eb163324-9cd4-4bb1-b754-4e7df4efb36e`
- **Storage Bucket:** `adept-alloy-90h4j.firebasestorage.app` (must be activated manually in Firebase Console if not initialized yet)

## Requirements

- **Node.js:** `v22.x` or newer (required because `npm start` runs `node server.ts` using native TypeScript type-stripping)
- **npm:** `v10+`
- Optional for Android builds: Android Studio + JDK 17 + Capacitor CLI

## Installation

1. Extract `Muzammil-Collection-Final-Complete-Source-Code.zip`.
2. Open a terminal inside the extracted project folder.
3. Install dependencies:

   ```bash
   npm install
   ```

4. Copy the environment template and fill in your own secrets (never commit `.env`):

   ```bash
   cp .env.example .env
   ```

   Key environment variables (see `.env.example` for full list):
   - `GEMINI_API_KEY` — optional AI features (server-side only)
   - `APP_URL` — public origin URL for API/links
   - `PRIMARY_SUPER_ADMIN_EMAIL` — Primary Super Admin email (verified on server)
   - `OTP_ENCRYPTION_KEY` / `SESSION_SECRET` / `CAPTCHA_SIGNING_SECRET` — permanent random 32+ byte hex secrets for production HMAC seals, sessions, and CAPTCHA
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — optional email delivery
   - `R2_*`, `B2_*`, `SUPABASE_*` — optional free-tier multi-cloud backup targets

## Scripts

```bash
npm run dev      # Run full-stack dev server (tsx server.ts + Vite middleware on port 3000)
npm run build    # Build production frontend bundle into dist/
npm run start    # Start production Express server (node server.ts on Node 22+)
npm run lint     # Run TypeScript type check (tsc --noEmit)
npm run clean    # Remove dist/ and server.js
```

## Verification & Checks

```bash
npm run lint
npm run build
npx tsc --noEmit -p functions/tsconfig.json
npx eslint firestore.rules
npx tsx tests/verify_multishop_security.ts
```

## Key Features Included

- **Multi-Role Access:** Customer, Shopkeeper, Shop Owner, Employee, Admin, Delegated Super Admin, and Primary Super Admin with strict Firestore rules and server-side Firebase ID token verification.
- **Universal Printing & SpeedX Support:** `58mm`, `80mm`, `A5`, `A4`, `A3`, `A2`, `A1`, and `A0` PDFs and print layouts; SpeedX Technologies monochrome (`B&W`) thermal printer adapter, Web Bluetooth (BLE GATT), WebUSB, Android/System Print Spooler, and 1–5 copies selector.
- **Automatic QR Code Verification:** Unique `MCV-...` verification ID printed above official Muzammil Collection branding on receipts and PDFs. Public verification page hides PII, passwords, tokens, and employee emails. Cancelled invoices are permanently locked from reverting to `valid` or `corrected`.
- **Employee Printing & Sales Accountability:** 12-section bilingual Shop Owner monitor separating `createdBy`, `soldBy`, and `printedBy`, with append-only print audit logs (`employee_print_audit` + `shops/{shopId}/print_records`), Excel export, and print/reprint permission toggles.
- **Bilingual Voice Assistant (Free Browser APIs):** Toggleable `VOICE ON / VOICE OFF` across header, login, employee login, and assistant drawer using browser Web Speech API (`speechSynthesis` + `SpeechRecognition`), with Urdu/English/Hindi/Auto support, password/OTP redaction, and role-based permission checks.
- **Bilingual Notifications:** Consistent `titleEn`, `titleUr`, `messageEn`, and `messageUr` notification fields.
- **Authenticated Source Export:** Primary Super Admin can download the verified clean source ZIP directly from the Super Admin Dashboard (`GET /api/security/export-source-zip`).

## Android APK / AAB Build Steps (Capacitor)

An `android/` native directory is **not** bundled in this source ZIP. To generate an Android APK/AAB:

1. Build the web bundle:
   ```bash
   npm run build
   ```
2. Install Capacitor dependencies (if not installed globally):
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/android
   ```
3. Add the Android platform using the existing `capacitor.config.json` (`com.muzammilcollection.app`):
   ```bash
   npx cap add android
   npx cap sync android
   ```
4. Open in Android Studio:
   ```bash
   npx cap open android
   ```
5. Test on real Android hardware (including Bluetooth/USB thermal printer, camera QR scan, microphone, speaker, and notifications).
6. Sign the release APK or AAB with your keystore in Android Studio (**Build > Generate Signed Bundle / APK**).

See `DEPLOYMENT.md` for full Firebase, secrets, storage, and production rollout instructions.
