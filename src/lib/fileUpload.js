import { base44 } from '@/api/base44Client';
import { appParams } from '@/lib/app-params';

const SAFE_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const SAFE_DOC_TYPES = new Set([
  ...SAFE_IMAGE_TYPES,
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/epub+zip',
]);

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read selected file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads a file via Base44 storage when a Base44 appId is active, or
 * validates and encodes the file as a safe bounded data URL for Supabase
 * persistence when running standalone without a Base44 backend.
 */
export async function uploadPublicFile(file, { maxBytes = 2 * 1024 * 1024, imageOnly = false } = {}) {
  if (!file) throw new Error('No file selected');

  const allowedSet = imageOnly ? SAFE_IMAGE_TYPES : SAFE_DOC_TYPES;
  const mime = (file.type || '').toLowerCase();
  const extMatch = file.name?.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || '';

  const extOk = imageOnly
    ? ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(extMatch)
    : ['jpg', 'jpeg', 'png', 'webp', 'gif', 'pdf', 'doc', 'docx', 'epub'].includes(extMatch);

  if (mime === 'image/svg+xml' || extMatch === 'svg') {
    throw new Error('SVG files are not permitted for security reasons');
  }

  if ((mime && !allowedSet.has(mime)) || (!mime && !extOk)) {
    throw new Error(imageOnly ? 'Please upload a valid JPEG, PNG, or WebP image' : 'Unsupported file type');
  }

  if (file.size > maxBytes) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
    throw new Error(`File must be under ${mb} MB`);
  }

  if (appParams.appId) {
    try {
      const res = await base44.integrations.Core.UploadPublicFile({ file });
      if (res?.file_url) return res;
    } catch {
      // Fall through to client data-URL fallback when Base44 storage is unavailable
    }
  }

  const dataUrl = await readFileAsDataUrl(file);
  if (!dataUrl || typeof dataUrl !== 'string') {
    throw new Error('Failed to process uploaded file');
  }
  return { file_url: dataUrl };
}
