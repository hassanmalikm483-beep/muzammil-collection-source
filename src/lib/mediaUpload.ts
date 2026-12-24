import { addDoc, collection } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { db, storage } from './firebase';
import { getUtcIsoNow } from './timePkt';
import type { MediaAuditLog, User } from '../types';

export interface MediaUploadProgress {
  percent: number;
  bytesTransferred: number;
  totalBytes: number;
}

export async function compressImageFileToDataUrl(
  file: File,
  maxDimension = 1280,
  quality = 0.82
): Promise<{ dataUrl: string; blob: Blob; thumbnailUrl: string; width: number; height: number }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPEG, PNG, or WebP).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Selected image could not be decoded.'));
    el.src = rawDataUrl;
  });

  const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const mainCanvas = document.createElement('canvas');
  mainCanvas.width = width;
  mainCanvas.height = height;
  const mainCtx = mainCanvas.getContext('2d');
  if (!mainCtx) {
    throw new Error('Canvas image processing unavailable.');
  }
  mainCtx.drawImage(img, 0, 0, width, height);
  const dataUrl = mainCanvas.toDataURL('image/jpeg', quality);
  const blob = await new Promise<Blob>((resolve, reject) => {
    mainCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode compressed JPEG.'))),
      'image/jpeg',
      quality
    );
  });

  // Compact thumbnail (320px) for fast marketplace & gallery grids
  const thumbScale = Math.min(1, 320 / Math.max(img.width, img.height));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, Math.round(img.width * thumbScale));
  thumbCanvas.height = Math.max(1, Math.round(img.height * thumbScale));
  const thumbCtx = thumbCanvas.getContext('2d');
  let thumbnailUrl = dataUrl;
  if (thumbCtx) {
    thumbCtx.drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
    thumbnailUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);
  }

  return { dataUrl, blob, thumbnailUrl, width, height };
}

export async function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads any shop or marketplace media file (photo, video, PDF, design reference)
 * to Firebase Storage with progress tracking and retry.
 * Falls back gracefully for compressed images (< 300KB) if Firebase Storage bucket rules reject or network restricts Storage.
 */
export function formatStorageUploadError(err: unknown): Error {
  const rawCode =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const lower = `${rawCode} ${rawMsg}`.toLowerCase();

  if (lower.includes('storage/bucket-not-found') || lower.includes('404') || lower.includes('not found')) {
    return new Error(
      'Firebase Storage bucket is not initialized yet. Please open Firebase Console → Storage and click "Get started", then publish storage.rules. Your original file is safe. / فائربیس اسٹوریج ابھی فعال نہیں ہے۔ براہِ کرم فائربیس کنسول میں Storage شروع کریں اور storage.rules شائع کریں۔ آپ کی اصل فائل محفوظ ہے۔'
    );
  }
  if (lower.includes('storage/unauthorized') || lower.includes('permission-denied') || lower.includes('403')) {
    return new Error(
      'Upload denied by Firebase Storage permissions. Confirm your account is verified and storage.rules is published in Firebase Console. Your original file is safe. / فائربیس اسٹوریج اجازت نامہ (Permissions) نے اپ لوڈ روک دیا۔ براہِ کرم اپنے اکاؤنٹ کی تصدیق اور storage.rules چیک کریں۔ آپ کی اصل فائل محفوظ ہے۔'
    );
  }
  if (lower.includes('storage/unauthenticated')) {
    return new Error(
      'Please sign in again before uploading media. Your original file is safe. / میڈیا اپ لوڈ کرنے سے پہلے دوبارہ سائن ان کریں۔ آپ کی اصل فائل محفوظ ہے۔'
    );
  }
  return new Error(
    `Media upload failed: ${rawMsg || 'Unknown error'} — Your original file is safe. / میڈیا اپ لوڈ ناکام ہو گیا: ${rawMsg || 'نامعلوم خرابی'} — آپ کی اصل فائل محفوظ ہے، براہِ کرم انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔`
  );
}

export async function uploadMediaWithProgress(input: {
  storagePath: string;
  fileOrBlob: File | Blob;
  contentType?: string;
  onProgress?: (p: MediaUploadProgress) => void;
  fallbackCompressedDataUrl?: string;
}): Promise<{ url: string; usedInlineFallback: boolean }> {
  const metadata = input.contentType ? { contentType: input.contentType } : undefined;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const storageRef = ref(storage, input.storagePath);
        const task = uploadBytesResumable(storageRef, input.fileOrBlob, metadata);
        task.on(
          'state_changed',
          (snapshot) => {
            const total = Math.max(1, snapshot.totalBytes || 1);
            input.onProgress?.({
              percent: Math.round((snapshot.bytesTransferred / total) * 100),
              bytesTransferred: snapshot.bytesTransferred,
              totalBytes: snapshot.totalBytes,
            });
          },
          (err) => reject(err),
          async () => {
            try {
              const dl = await getDownloadURL(task.snapshot.ref);
              resolve(dl);
            } catch (e) {
              reject(e);
            }
          }
        );
      });
      return { url, usedInlineFallback: false };
    } catch (err) {
      lastError = err;
    }
  }

  if (input.fallbackCompressedDataUrl && input.fallbackCompressedDataUrl.length <= 280_000) {
    return { url: input.fallbackCompressedDataUrl, usedInlineFallback: true };
  }

  throw formatStorageUploadError(lastError);
}

/**
 * Extracts crisp evenly spaced JPEG keyframes + first thumbnail from a local video File/Blob
 * for client previews & AI Video Stock Recognition without uploading huge raw video files to the AI API.
 */
export async function extractVideoKeyframes(
  videoFile: File | Blob,
  maxFrames = 6
): Promise<{ durationSec: number; thumbnailDataUrl: string; frames: Array<{ data: string; mimeType: string; timestampSec: number }> }> {
  if (typeof document === 'undefined') {
    return { durationSec: 0, thumbnailDataUrl: '', frames: [] };
  }

  const objectUrl = URL.createObjectURL(videoFile);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Video metadata load timed out.')), 10000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Unsupported video format in this browser.'));
      };
    });

    const durationSec = Math.max(0.5, Number.isFinite(video.duration) ? video.duration : 3);
    const frameCount = Math.max(1, Math.min(maxFrames, Math.ceil(durationSec)));
    const canvas = document.createElement('canvas');
    const maxW = 720;
    const scale = Math.min(1, maxW / Math.max(1, video.videoWidth || 720));
    canvas.width = Math.max(320, Math.round((video.videoWidth || 720) * scale));
    canvas.height = Math.max(240, Math.round((video.videoHeight || 540) * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { durationSec, thumbnailDataUrl: '', frames: [] };
    }

    const frames: Array<{ data: string; mimeType: string; timestampSec: number }> = [];
    for (let i = 0; i < frameCount; i++) {
      const tSec = frameCount === 1 ? 0.1 : Math.min(durationSec - 0.1, (durationSec * i) / frameCount);
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 2500);
        video.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        video.currentTime = Math.max(0, tSec);
      });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      frames.push({
        data: dataUrl,
        mimeType: 'image/jpeg',
        timestampSec: Number(tSec.toFixed(1)),
      });
    }

    return {
      durationSec: Number(durationSec.toFixed(1)),
      thumbnailDataUrl: frames[0]?.data || '',
      frames,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function logMediaAuditEvent(
  shopId: string,
  user: User,
  input: {
    productId?: string;
    productName?: string;
    action: MediaAuditLog['action'];
    mediaType: MediaAuditLog['mediaType'];
    summary: string;
  }
): Promise<void> {
  if (!shopId || !user?.id) return;
  try {
    const id = `med_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const payload: MediaAuditLog = {
      id,
      shopId,
      ...(input.productId ? { productId: input.productId } : {}),
      ...(input.productName ? { productName: input.productName } : {}),
      action: input.action,
      mediaType: input.mediaType,
      summary: input.summary.slice(0, 300),
      actorUid: user.id,
      actorName: user.name || 'Staff',
      createdAtUtc: getUtcIsoNow(),
    };
    await addDoc(collection(db, 'shops', shopId, 'media_audit_logs'), payload);
  } catch {
    // Non-blocking media audit trail
  }
}
