import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { storage } from '../lib/firebase';

export type ImageUploadScope = 'transactions' | 'transfers' | 'accounts';

export interface UploadedImageResult {
  url: string;
  storagePath: string;
  sizeBytes: number;
  contentType: string;
}

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MAX_INPUT_BYTES = 12 * 1024 * 1024; // 12 MB pre-compression limit
const MAX_UPLOAD_BYTES = 4.5 * 1024 * 1024; // Must remain under 5 MB storage.rules cap

function sanitizePathSegment(value: string, fallback: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 96);
  return cleaned || fallback;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode this image file. Please select a valid JPG, PNG, or WebP image.'));
    };
    img.src = objectUrl;
  });
}

async function compressImageForScope(
  file: File,
  scope: ImageUploadScope
): Promise<{ blob: Blob; contentType: string; extension: string }> {
  const maxDimension = scope === 'accounts' ? 320 : 1440;
  const targetType =
    scope === 'accounts' && file.type === 'image/png'
      ? 'image/png'
      : file.type === 'image/webp'
        ? 'image/webp'
        : 'image/jpeg';
  const quality = scope === 'accounts' ? 0.88 : 0.82;

  const img = await loadImageElement(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) {
    throw new Error('Selected image has invalid dimensions.');
  }

  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      blob: file,
      contentType: file.type || 'image/jpeg',
      extension: file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg',
    };
  }

  if (targetType === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  }
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const encoded = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), targetType, quality);
  });

  if (!encoded) {
    return {
      blob: file,
      contentType: file.type || 'image/jpeg',
      extension: file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg',
    };
  }

  const finalBlob =
    encoded.size > file.size && scale === 1 && file.size <= MAX_UPLOAD_BYTES
      ? file
      : encoded;
  const finalType = finalBlob.type || targetType;
  const extension =
    finalType === 'image/png' ? 'png' : finalType === 'image/webp' ? 'webp' : 'jpg';

  return {
    blob: finalBlob,
    contentType: finalType,
    extension,
  };
}

export function validateImageFile(file: File): string | null {
  if (!file) return 'Please choose an image file.';
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(mime)) {
    return 'Unsupported image format. Please choose a JPG, PNG, or WebP image.';
  }
  if (file.size <= 0) {
    return 'The selected image file is empty.';
  }
  if (file.size > MAX_INPUT_BYTES) {
    return 'Image file is too large (max 12 MB). Please choose a smaller photo.';
  }
  return null;
}

export function mapStorageErrorMessage(err: unknown): string {
  const code = (err as { code?: string } | null)?.code || '';
  if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
    return 'Permission denied while uploading image. Please verify your session and Storage rules.';
  }
  if (code === 'storage/canceled') {
    return 'Image upload was cancelled.';
  }
  if (code === 'storage/quota-exceeded') {
    return 'Firebase Storage quota exceeded. Please check your Firebase Storage plan.';
  }
  if (code === 'storage/retry-limit-exceeded') {
    return 'Upload timed out due to weak connectivity. Please tap Retry.';
  }
  return err instanceof Error && err.message
    ? err.message
    : 'Failed to upload image. Please try again.';
}

export async function uploadImageToStorage(params: {
  uid: string;
  scope: ImageUploadScope;
  recordId: string;
  file: File;
  onProgress?: (percent: number) => void;
}): Promise<UploadedImageResult> {
  const validationError = validateImageFile(params.file);
  if (validationError) {
    throw new Error(validationError);
  }

  params.onProgress?.(5);
  const { blob, contentType, extension } = await compressImageForScope(
    params.file,
    params.scope
  );

  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error('Compressed image still exceeds the 4.5 MB limit. Please select a smaller photo.');
  }

  const safeUid = sanitizePathSegment(params.uid, 'user');
  const safeRecordId = sanitizePathSegment(params.recordId, `rec-${Date.now()}`);
  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const fileName = `${uniqueSuffix}.${extension}`;
  const storagePath = `users/${safeUid}/${params.scope}/${safeRecordId}/${fileName}`;
  const storageRef = ref(storage, storagePath);

  params.onProgress?.(12);

  await new Promise<void>((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, blob, {
      contentType,
      cacheControl: 'public,max-age=31536000',
    });

    task.on(
      'state_changed',
      (snap) => {
        if (snap.totalBytes > 0) {
          const pct = Math.min(95, Math.max(12, Math.round((snap.bytesTransferred / snap.totalBytes) * 85) + 10));
          params.onProgress?.(pct);
        }
      },
      (error) => reject(new Error(mapStorageErrorMessage(error))),
      () => resolve()
    );
  });

  const url = await getDownloadURL(storageRef);
  params.onProgress?.(100);

  return {
    url,
    storagePath,
    sizeBytes: blob.size,
    contentType,
  };
}

export async function deleteStorageObjectByPath(storagePath?: string | null): Promise<void> {
  if (!storagePath || !storagePath.startsWith('users/')) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch (err) {
    const code = (err as { code?: string } | null)?.code || '';
    if (code !== 'storage/object-not-found') {
      console.warn('[KwartaKo Storage] Failed to clean up old image:', code || 'unknown');
    }
  }
}
