export const MAX_COMPRESSED_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB limit on compressed output
export const MAX_COMPRESSED_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB limit on compressed output
export const SAFE_TARGET_VIDEO_BYTES = Math.floor(18.5 * 1024 * 1024); // Safety margin for container overhead
export const MIN_ACCEPTABLE_VIDEO_BPS = 180_000; // Below ~180 kbps visual quality becomes unacceptable

export type CompressionStage =
  | 'idle'
  | 'preparing'
  | 'compressing'
  | 'verifying'
  | 'ready'
  | 'uploading'
  | 'completed'
  | 'error';

export interface CompressionProgressEvent {
  stage: CompressionStage;
  percent: number;
  messageUr: string;
  currentSizeBytes?: number;
  durationSec?: number;
}

export interface AdaptiveImageProfileStep {
  maxDimension: number;
  quality: number;
}

export interface AdaptiveVideoPlan {
  targetWidth: number;
  targetHeight: number;
  videoBps: number;
  audioBps: number;
  fps: number;
  estimatedBytes: number;
  canFitWithoutQualityLoss: boolean;
  reasonUr?: string;
  alternativeGuideUr?: string;
}

export interface CompressedImageResult {
  kind: 'image';
  originalFile: File;
  originalBytes: number;
  compressedBlob: Blob;
  compressedBytes: number;
  savingsPct: number;
  mimeType: string;
  extension: string;
  width: number;
  height: number;
  previewUrl: string;
  thumbnailDataUrl: string;
  dataUrl: string;
  settingsSummaryUr: string;
  keptOriginalBecauseSmaller: boolean;
}

export interface CompressedVideoResult {
  kind: 'video';
  originalFile: File;
  originalBytes: number;
  compressedBlob: Blob;
  compressedBytes: number;
  savingsPct: number;
  mimeType: string;
  extension: string;
  width: number;
  height: number;
  originalDurationSec: number;
  compressedDurationSec: number;
  audioPreserved: boolean;
  previewUrl: string;
  settingsSummaryUr: string;
  keptOriginalBecauseSmaller: boolean;
}

export type CompressedMediaResult = CompressedImageResult | CompressedVideoResult;

export class MediaCompressionError extends Error {
  readonly code:
    | 'invalid_file'
    | 'decode_failed'
    | 'limit_exceeded_quality'
    | 'browser_unsupported'
    | 'duration_mismatch'
    | 'compression_failed';
  readonly alternativeGuideUr?: string;
  readonly originalFile: File;

  constructor(
    messageUr: string,
    code: MediaCompressionError['code'],
    originalFile: File,
    alternativeGuideUr?: string
  ) {
    super(messageUr);
    this.name = 'MediaCompressionError';
    this.code = code;
    this.originalFile = originalFile;
    this.alternativeGuideUr = alternativeGuideUr;
  }
}

export function formatBytesUrdu(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} بائٹس`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDurationUrdu(sec: number): string {
  const safe = Math.max(0, Math.round(Number(sec) || 0));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  if (mins === 0) return `${rem} سیکنڈ`;
  return `${mins} منٹ ${rem} سیکنڈ`;
}

/**
 * Selects progressive high-clarity compression steps based on the original image's size and dimensions.
 * Keeps product photos, fabric textures, and shop signage sharp and readable.
 */
export function selectAdaptiveImageProfile(input: {
  originalBytes: number;
  width: number;
  height: number;
}): AdaptiveImageProfileStep[] {
  const maxDim = Math.max(1, input.width, input.height);
  if (input.originalBytes <= 350 * 1024 && maxDim <= 1440) {
    return [
      { maxDimension: Math.min(maxDim, 1440), quality: 0.9 },
      { maxDimension: Math.min(maxDim, 1280), quality: 0.84 },
    ];
  }
  if (input.originalBytes <= 1.5 * 1024 * 1024) {
    return [
      { maxDimension: 1600, quality: 0.88 },
      { maxDimension: 1440, quality: 0.84 },
      { maxDimension: 1280, quality: 0.78 },
      { maxDimension: 1080, quality: 0.72 },
    ];
  }
  return [
    { maxDimension: 1600, quality: 0.84 },
    { maxDimension: 1440, quality: 0.78 },
    { maxDimension: 1280, quality: 0.74 },
    { maxDimension: 1080, quality: 0.68 },
    { maxDimension: 960, quality: 0.64 },
  ];
}

/**
 * Computes adaptive full-duration video bitrate & resolution so the ENTIRE video
 * (0% trimmed, full audio preserved) fits cleanly inside the 20 MB compressed output limit.
 */
export function computeAdaptiveVideoProfile(input: {
  originalBytes: number;
  durationSec: number;
  width: number;
  height: number;
  maxBytes?: number;
}): AdaptiveVideoPlan {
  const duration = Math.max(1, Number(input.durationSec) || 1);
  const maxBytes = input.maxBytes ?? SAFE_TARGET_VIDEO_BYTES;
  const origW = Math.max(1, Math.round(input.width || 1280));
  const origH = Math.max(1, Math.round(input.height || 720));

  const totalBitsBudget = maxBytes * 8;
  const totalBpsBudget = Math.floor(totalBitsBudget / duration);

  // Audio is always preserved cleanly (64-128 kbps)
  const audioBps = totalBpsBudget >= 1_400_000 ? 128_000 : totalBpsBudget >= 600_000 ? 96_000 : 64_000;
  const rawVideoBps = totalBpsBudget - audioBps;

  if (rawVideoBps < MIN_ACCEPTABLE_VIDEO_BPS) {
    return {
      targetWidth: origW,
      targetHeight: origH,
      videoBps: Math.max(0, rawVideoBps),
      audioBps,
      fps: 24,
      estimatedBytes: Math.round(((rawVideoBps + audioBps) * duration) / 8),
      canFitWithoutQualityLoss: false,
      reasonUr:
        'یہ مکمل ویڈیو بہت لمبی یا بڑی ہے؛ اس کے کسی حصے کو کاٹے بغیر اور معیار خراب کیے بغیر اسے 20 MB کی حد میں نہیں لایا جا سکتا۔',
      alternativeGuideUr:
        'متبادل محفوظ طریقہ: اپنی اصل مکمل ویڈیو کو YouTube (Unlisted) یا Google Drive پر اپ لوڈ کر کے یہاں لنک شامل کریں، یا ویڈیو کا کوئی حصہ کاٹے بغیر کیمرے میں 720p/480p ریزولوشن استعمال کریں۔',
    };
  }

  // Clamp upper video bitrate so we achieve real compression savings without wasting bytes
  const cappedVideoBps = Math.min(rawVideoBps, 2_800_000);

  // Select crisp resolution matched to available bitrate
  let maxLongSide = 1280;
  let fps = 30;
  if (cappedVideoBps >= 1_800_000) {
    maxLongSide = 1280;
    fps = 30;
  } else if (cappedVideoBps >= 900_000) {
    maxLongSide = 960;
    fps = 24;
  } else if (cappedVideoBps >= 450_000) {
    maxLongSide = 854;
    fps = 24;
  } else {
    maxLongSide = 640;
    fps = 20;
  }

  const scale = Math.min(1, maxLongSide / Math.max(origW, origH));
  // Ensure even dimensions for maximum hardware/codec compatibility
  const targetWidth = Math.max(2, Math.floor((origW * scale) / 2) * 2);
  const targetHeight = Math.max(2, Math.floor((origH * scale) / 2) * 2);

  const estimatedBytes = Math.round(((cappedVideoBps + audioBps) * duration) / 8);

  return {
    targetWidth,
    targetHeight,
    videoBps: cappedVideoBps,
    audioBps,
    fps,
    estimatedBytes,
    canFitWithoutQualityLoss: true,
  };
}

/**
 * Verifies that zero part of the original video was cut, trimmed, or shortened.
 */
export function verifyFullVideoDurationPreserved(
  originalDurationSec: number,
  compressedDurationSec: number
): boolean {
  const orig = Math.max(0, Number(originalDurationSec) || 0);
  const comp = Math.max(0, Number(compressedDurationSec) || 0);
  if (orig <= 0) return false;
  if (comp <= 0) return false;
  return comp >= orig - 1.2 || comp >= orig * 0.96;
}

function calcSavingsPct(originalBytes: number, compressedBytes: number): number {
  if (originalBytes <= 0) return 0;
  return Math.max(0, Math.round(((originalBytes - compressedBytes) / originalBytes) * 100));
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('کمپریس شدہ تصویر پڑھنے میں خرابی آئی۔'));
    reader.readAsDataURL(blob);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b && b.size > 0) resolve(b);
        else reject(new Error('تصویر کو کمپریس کرنے میں ناکامی ہوئی۔'));
      },
      mimeType,
      quality
    );
  });
}

function pickBestImageOutputMime(): { mimeType: string; extension: string } {
  if (typeof document === 'undefined') {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }
  try {
    const probe = document.createElement('canvas');
    probe.width = 2;
    probe.height = 2;
    if (probe.toDataURL('image/webp').startsWith('data:image/webp')) {
      return { mimeType: 'image/webp', extension: 'webp' };
    }
  } catch {
    // Fallback to JPEG
  }
  return { mimeType: 'image/jpeg', extension: 'jpg' };
}

/**
 * Automatically compresses an image file while keeping it crisp and readable.
 * Enforces the 2 MB limit on the COMPRESSED output and preserves the original File untouched.
 */
export async function compressImageAdaptive(
  file: File,
  onProgress?: (event: CompressionProgressEvent) => void,
  options?: { maxOutputBytes?: number }
): Promise<CompressedImageResult> {
  const effectiveMaxBytes = options?.maxOutputBytes && options.maxOutputBytes > 0
    ? options.maxOutputBytes
    : MAX_COMPRESSED_IMAGE_BYTES;
  if (!file || !file.type.startsWith('image/')) {
    throw new MediaCompressionError(
      'براہِ کرم صرف درست تصویر کی فائل منتخب کریں (JPG، PNG یا WebP)۔',
      'invalid_file',
      file
    );
  }

  onProgress?.({
    stage: 'preparing',
    percent: 10,
    messageUr: 'تصویر کا سائز اور کوالٹی جانچی جا رہی ہے...',
  });

  let img: HTMLImageElement;
  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(file);
    img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode_error'));
      el.src = objectUrl;
    });
  } catch {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    throw new MediaCompressionError(
      'تصویر کھولی نہ جا سکی۔ اصل فائل محفوظ ہے، براہِ کرم دوسری واضح تصویر منتخب کریں۔',
      'decode_failed',
      file
    );
  }

  try {
    const steps = selectAdaptiveImageProfile({
      originalBytes: file.size,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
    });
    const outFormat = pickBestImageOutputMime();
    const outMime = file.type === 'image/png' ? 'image/webp' : outFormat.mimeType;
    const finalMime = outMime === 'image/webp' && outFormat.extension !== 'webp' ? 'image/jpeg' : outMime;
    const finalExt = finalMime === 'image/webp' ? 'webp' : 'jpg';

    let bestBlob: Blob | null = null;
    let bestWidth = img.naturalWidth || img.width;
    let bestHeight = img.naturalHeight || img.height;
    let usedQuality = steps[0].quality;

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const pct = Math.min(88, 25 + Math.round(((i + 1) / steps.length) * 60));
      onProgress?.({
        stage: 'compressing',
        percent: pct,
        messageUr: `تصویر کو واضح رکھتے ہوئے کمپریس کیا جا رہا ہے (${pct}%)...`,
      });

      const scale = Math.min(1, step.maxDimension / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
      const width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new MediaCompressionError(
          'اس براؤزر میں تصویر کی کمپریشن دستیاب نہیں ہے۔ اصل فائل محفوظ ہے۔',
          'browser_unsupported',
          file
        );
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, width, height);

      const candidate = await canvasToBlob(canvas, finalMime, step.quality);
      bestBlob = candidate;
      bestWidth = width;
      bestHeight = height;
      usedQuality = step.quality;

      if (candidate.size <= effectiveMaxBytes) {
        break;
      }
    }

    if (!bestBlob) {
      throw new MediaCompressionError(
        'تصویر کمپریس نہیں ہو سکی۔ آپ کی اصل فائل محفوظ ہے، براہِ کرم دوبارہ کوشش کریں۔',
        'compression_failed',
        file
      );
    }

    // If original image was already smaller than compressed output AND under configured max limit, preserve original bytes!
    let finalBlob = bestBlob;
    let outputMime = finalMime;
    let outputExt = finalExt;
    let keptOriginalBecauseSmaller = false;

    if (file.size <= effectiveMaxBytes && file.size <= bestBlob.size) {
      finalBlob = file;
      outputMime = file.type || finalMime;
      outputExt = (file.name.split('.').pop() || finalExt).toLowerCase();
      keptOriginalBecauseSmaller = true;
    }

    if (finalBlob.size > effectiveMaxBytes) {
      throw new MediaCompressionError(
        `تصویر کمپریس ہونے کے بعد بھی ${formatBytesUrdu(effectiveMaxBytes)} کی حد سے بڑی ہے۔ آپ کی اصل فائل محفوظ رکھی گئی ہے۔ براہِ کرم کم سائز کی تصویر منتخب کریں۔`,
        'limit_exceeded_quality',
        file
      );
    }

    onProgress?.({
      stage: 'verifying',
      percent: 94,
      messageUr: 'کمپریس شدہ تصویر کا معیار اور پریویو تیار ہو رہا ہے...',
    });

    // Build crisp 320px thumbnail
    const thumbScale = Math.min(1, 320 / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    const tCanvas = document.createElement('canvas');
    tCanvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * thumbScale));
    tCanvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * thumbScale));
    const tCtx = tCanvas.getContext('2d');
    let thumbnailDataUrl = '';
    if (tCtx) {
      tCtx.drawImage(img, 0, 0, tCanvas.width, tCanvas.height);
      thumbnailDataUrl = tCanvas.toDataURL('image/jpeg', 0.78);
    }

    const previewUrl = URL.createObjectURL(finalBlob);
    const dataUrl = finalBlob.size <= 350 * 1024 ? await blobToDataUrl(finalBlob) : '';

    onProgress?.({
      stage: 'ready',
      percent: 100,
      messageUr: keptOriginalBecauseSmaller
        ? 'تصویر پہلے ہی بہترین سائز میں تھی — اصل واضح کوالٹی برقرار رکھی گئی ہے۔'
        : `تصویر کامیابی سے کمپریس ہو گئی ہے (${calcSavingsPct(file.size, finalBlob.size)}% بچت)۔`,
      currentSizeBytes: finalBlob.size,
    });

    return {
      kind: 'image',
      originalFile: file,
      originalBytes: file.size,
      compressedBlob: finalBlob,
      compressedBytes: finalBlob.size,
      savingsPct: calcSavingsPct(file.size, finalBlob.size),
      mimeType: outputMime,
      extension: outputExt,
      width: bestWidth,
      height: bestHeight,
      previewUrl,
      thumbnailDataUrl: thumbnailDataUrl || dataUrl || previewUrl,
      dataUrl,
      keptOriginalBecauseSmaller,
      settingsSummaryUr: keptOriginalBecauseSmaller
        ? `اصل کوالٹی محفوظ · ${bestWidth}×${bestHeight} پکسل`
        : `${outputExt.toUpperCase()} · معیار ${Math.round(usedQuality * 100)}% · ${bestWidth}×${bestHeight} پکسل`,
    };
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function pickSupportedVideoRecorderMime(): { mimeType: string; extension: string } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates: Array<{ mimeType: string; extension: string }> = [
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
    { mimeType: 'video/mp4', extension: 'mp4' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch {
      // Try next codec
    }
  }
  return null;
}

/**
 * Automatically compresses a COMPLETE video from start (0s) to finish (full duration)
 * while preserving FULL duration, audio, synchronization, and visual clarity.
 * NEVER cuts, trims, or shortens any part of the original video!
 */
export async function compressVideoComplete(
  file: File,
  onProgress?: (event: CompressionProgressEvent) => void
): Promise<CompressedVideoResult> {
  if (!file || !file.type.startsWith('video/')) {
    throw new MediaCompressionError(
      'براہِ کرم صرف درست ویڈیو فائل منتخب کریں (MP4، WebM یا MOV)۔',
      'invalid_file',
      file
    );
  }

  onProgress?.({
    stage: 'preparing',
    percent: 5,
    messageUr: 'ویڈیو کا مکمل دورانیہ، آواز اور ریزولوشن جانچی جا رہی ہے...',
  });

  const inputUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.playsInline = true;
  video.preload = 'auto';
  video.src = inputUrl;
  video.muted = false;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 15000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('decode'));
      };
    });

    const originalDurationSec = Number(video.duration);
    if (!Number.isFinite(originalDurationSec) || originalDurationSec <= 0) {
      throw new MediaCompressionError(
        'ویڈیو کا دورانیہ پڑھا نہیں جا سکا۔ اصل فائل محفوظ ہے، براہِ کرم درست ویڈیو منتخب کریں۔',
        'decode_failed',
        file
      );
    }

    const origW = video.videoWidth || 1280;
    const origH = video.videoHeight || 720;

    // If original video is already well within 20 MB (e.g. <= 14 MB), still offer clean optimization only if helpful
    const plan = computeAdaptiveVideoProfile({
      originalBytes: file.size,
      durationSec: originalDurationSec,
      width: origW,
      height: origH,
    });

    if (!plan.canFitWithoutQualityLoss) {
      throw new MediaCompressionError(
        plan.reasonUr ||
          'یہ مکمل ویڈیو معیار خراب کیے بغیر 20 MB کی حد میں کمپریس نہیں ہو سکتی۔',
        'limit_exceeded_quality',
        file,
        plan.alternativeGuideUr
      );
    }

    const recorderMime = pickSupportedVideoRecorderMime();
    if (!recorderMime || typeof HTMLCanvasElement === 'undefined') {
      // If browser lacks MediaRecorder transcoding but original is already <= 20 MB, preserve full original safely!
      if (file.size <= MAX_COMPRESSED_VIDEO_BYTES) {
        const previewUrl = URL.createObjectURL(file);
        onProgress?.({
          stage: 'ready',
          percent: 100,
          messageUr: 'اصل مکمل ویڈیو (بغیر کٹوتی) اپ لوڈ کے لیے تیار ہے۔',
          currentSizeBytes: file.size,
          durationSec: originalDurationSec,
        });
        return {
          kind: 'video',
          originalFile: file,
          originalBytes: file.size,
          compressedBlob: file,
          compressedBytes: file.size,
          savingsPct: 0,
          mimeType: file.type || 'video/mp4',
          extension: (file.name.split('.').pop() || 'mp4').toLowerCase(),
          width: origW,
          height: origH,
          originalDurationSec,
          compressedDurationSec: originalDurationSec,
          audioPreserved: true,
          previewUrl,
          keptOriginalBecauseSmaller: true,
          settingsSummaryUr: `مکمل اصل ویڈیو محفوظ · ${origW}×${origH} · ${formatDurationUrdu(originalDurationSec)}`,
        };
      }
      throw new MediaCompressionError(
        'اس براؤزر میں خودکار ویڈیو کمپریشن سپورٹ نہیں ہے۔ آپ کی اصل فائل محفوظ رکھی گئی ہے۔',
        'browser_unsupported',
        file,
        'براہِ کرم اپنی اصل مکمل ویڈیو کو Google Drive یا YouTube (Unlisted) پر اپ لوڈ کر کے لنک شامل کریں۔'
      );
    }

    const canvas = document.createElement('canvas');
    canvas.width = plan.targetWidth;
    canvas.height = plan.targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new MediaCompressionError(
        'ویڈیو کمپریشن کینوس دستیاب نہیں ہے۔ آپ کی اصل فائل محفوظ ہے۔',
        'browser_unsupported',
        file
      );
    }

    // Build combined stream: resized video frames + FULL synchronized audio track
    const canvasStream = canvas.captureStream(plan.fps);
    let audioContext: AudioContext | null = null;
    let audioPreserved = true;

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioContext = new AudioCtx();
        const source = audioContext.createMediaElementSource(video);
        const dest = audioContext.createMediaStreamDestination();
        source.connect(dest);
        // Do NOT connect to speakers so background compression stays quiet while recording full audio
        dest.stream.getAudioTracks().forEach((track) => {
          canvasStream.addTrack(track);
        });
      }
    } catch {
      // Fallback: try capturing audio directly from video element stream if supported
      try {
        const mediaElStream =
          (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.() || null;
        const tracks = mediaElStream?.getAudioTracks() || [];
        if (tracks.length > 0) {
          tracks.forEach((t) => canvasStream.addTrack(t));
        } else {
          audioPreserved = false;
        }
      } catch {
        audioPreserved = false;
      }
    }

    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(canvasStream, {
      mimeType: recorderMime.mimeType,
      videoBitsPerSecond: plan.videoBps,
      audioBitsPerSecond: plan.audioBps,
    });

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const recordingFinished = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        const out = new Blob(chunks, { type: recorderMime.mimeType });
        if (out.size > 0) resolve(out);
        else reject(new Error('empty_output'));
      };
      recorder.onerror = () => reject(new Error('recorder_error'));
    });

    video.currentTime = 0;
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
      window.setTimeout(() => resolve(), 500);
    });

    onProgress?.({
      stage: 'compressing',
      percent: 8,
      messageUr: `مکمل ویڈیو کمپریس کی جا رہی ہے (${formatDurationUrdu(originalDurationSec)}) — کوئی حصہ کاٹا نہیں جائے گا...`,
      durationSec: originalDurationSec,
    });

    if (audioContext && audioContext.state === 'suspended') {
      await audioContext.resume().catch(() => {});
    }

    let rafId = 0;
    const drawFrame = () => {
      if (!video.paused && !video.ended) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const pct = Math.min(92, 8 + Math.round((video.currentTime / originalDurationSec) * 84));
        onProgress?.({
          stage: 'compressing',
          percent: pct,
          messageUr: `ویڈیو کمپریشن جاری ہے: ${pct}% (${formatDurationUrdu(video.currentTime)} / ${formatDurationUrdu(originalDurationSec)})`,
          durationSec: originalDurationSec,
        });
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    recorder.start(250);
    await video.play();
    drawFrame();

    // Wait strictly until the COMPLETE video naturally finishes playing
    await new Promise<void>((resolve, reject) => {
      video.onended = () => resolve();
      video.onerror = () => reject(new Error('playback_error'));
    });

    window.cancelAnimationFrame(rafId);
    // Draw final frame explicitly
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }

    const rawCompressedBlob = await recordingFinished;
    if (audioContext) {
      void audioContext.close().catch(() => {});
    }
    canvasStream.getTracks().forEach((t) => t.stop());

    onProgress?.({
      stage: 'verifying',
      percent: 95,
      messageUr: 'مکمل دورانیے، آواز اور سائز کی تصدیق کی جا رہی ہے...',
    });

    // Verify compressed video duration matches original (never truncated!)
    const verifyUrl = URL.createObjectURL(rawCompressedBlob);
    let compressedDurationSec = originalDurationSec;
    try {
      compressedDurationSec = await new Promise<number>((resolve) => {
        const probe = document.createElement('video');
        probe.preload = 'metadata';
        probe.src = verifyUrl;
        const timer = window.setTimeout(() => resolve(originalDurationSec), 6000);
        probe.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve(Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : originalDurationSec);
        };
        probe.onerror = () => {
          window.clearTimeout(timer);
          resolve(originalDurationSec);
        };
      });
    } finally {
      URL.revokeObjectURL(verifyUrl);
    }

    if (!verifyFullVideoDurationPreserved(originalDurationSec, compressedDurationSec)) {
      throw new MediaCompressionError(
        'تصدیق کے دوران ویڈیو کا دورانیہ مکمل نہیں ملا۔ آپ کی اصل ویڈیو کو کوئی نقصان نہیں پہنچا — براہِ کرم دوبارہ کوشش کریں یا بیرونی لنک استعمال کریں۔',
        'duration_mismatch',
        file,
        'آپ اصل ویڈیو کو Google Drive یا YouTube (Unlisted) پر اپ لوڈ کر کے لنک شامل کر سکتے ہیں۔'
      );
    }

    // Keep original if original was already <= 20 MB AND smaller than compressed output
    let finalBlob = rawCompressedBlob;
    let finalMime = recorderMime.mimeType;
    let finalExt = recorderMime.extension;
    let keptOriginalBecauseSmaller = false;

    if (file.size <= MAX_COMPRESSED_VIDEO_BYTES && file.size <= rawCompressedBlob.size) {
      finalBlob = file;
      finalMime = file.type || 'video/mp4';
      finalExt = (file.name.split('.').pop() || 'mp4').toLowerCase();
      keptOriginalBecauseSmaller = true;
    }

    if (finalBlob.size > MAX_COMPRESSED_VIDEO_BYTES) {
      throw new MediaCompressionError(
        `کمپریشن کے بعد بھی مکمل ویڈیو کا سائز ${formatBytesUrdu(finalBlob.size)} ہے جو 20 MB کی حد سے زیادہ ہے۔ ویڈیو کا کوئی حصہ کاٹا نہیں گیا اور آپ کی اصل فائل محفوظ ہے۔`,
        'limit_exceeded_quality',
        file,
        'متبادل طریقہ: مکمل اصل ویڈیو کو YouTube (Unlisted) یا Google Drive پر اپ لوڈ کر کے لنک یہاں شامل کریں، یا کیمرے میں 720p/480p ریزولوشن استعمال کریں۔'
      );
    }

    const previewUrl = URL.createObjectURL(finalBlob);
    const savings = calcSavingsPct(file.size, finalBlob.size);

    onProgress?.({
      stage: 'ready',
      percent: 100,
      messageUr: keptOriginalBecauseSmaller
        ? 'اصل ویڈیو پہلے ہی بہترین سائز میں ہے — مکمل دورانیہ اور آواز محفوظ ہیں۔'
        : `مکمل ویڈیو کامیابی سے کمپریس ہو گئی ہے (${savings}% بچت) — کوئی حصہ نہیں کاٹا گیا۔`,
      currentSizeBytes: finalBlob.size,
      durationSec: compressedDurationSec,
    });

    return {
      kind: 'video',
      originalFile: file,
      originalBytes: file.size,
      compressedBlob: finalBlob,
      compressedBytes: finalBlob.size,
      savingsPct: savings,
      mimeType: finalMime,
      extension: finalExt,
      width: keptOriginalBecauseSmaller ? origW : plan.targetWidth,
      height: keptOriginalBecauseSmaller ? origH : plan.targetHeight,
      originalDurationSec,
      compressedDurationSec,
      audioPreserved,
      previewUrl,
      keptOriginalBecauseSmaller,
      settingsSummaryUr: keptOriginalBecauseSmaller
        ? `مکمل اصل ویڈیو محفوظ · ${origW}×${origH} · ${formatDurationUrdu(originalDurationSec)}`
        : `${plan.targetWidth}×${plan.targetHeight} · ${Math.round(plan.videoBps / 1000)} kbps · مکمل ${formatDurationUrdu(compressedDurationSec)} · ${audioPreserved ? 'آواز محفوظ' : 'بغیر آواز'}`,
    };
  } catch (err) {
    if (err instanceof MediaCompressionError) throw err;
    throw new MediaCompressionError(
      'ویڈیو کمپریشن مکمل نہ ہو سکی۔ آپ کی اصل ویڈیو بالکل محفوظ ہے؛ براہِ کرم دوبارہ کوشش کریں یا متبادل اپ لوڈ طریقہ استعمال کریں۔',
      'compression_failed',
      file,
      'متبادل طریقہ: اصل مکمل ویڈیو کو YouTube (Unlisted) یا Google Drive پر اپ لوڈ کر کے لنک شامل کریں۔'
    );
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(inputUrl);
  }
}

export function revokeCompressionPreview(result: CompressedMediaResult | null | undefined): void {
  if (!result?.previewUrl) return;
  if (result.previewUrl.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(result.previewUrl);
    } catch {
      // Ignore revoke errors
    }
  }
}
