import type { ExportFormat } from './cropMath';

/**
 * Creates a memoized function ref that assigns its element to a property on an object.
 */
export function linkRef<T extends object, K extends keyof T>(
  obj: T,
  name: K,
): (el: NonNullable<T[K]> | null) => void {
  const refStore = obj as Record<string, unknown>;
  const refName = `$$ref_${String(name)}`;
  const existing = refStore[refName];
  if (typeof existing === 'function') {
    return existing as (el: NonNullable<T[K]> | null) => void;
  }
  const fn = (el: NonNullable<T[K]> | null) => {
    (obj as Record<K, unknown>)[name] = el ?? undefined;
  };
  refStore[refName] = fn;
  return fn;
}

/**
 * Replace the contents of a canvas with the given bitmap.
 */
export function drawBitmapToCanvas(canvas: HTMLCanvasElement, bitmap: ImageBitmap): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is not available.');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
}

function matchesPrefix(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((byte, idx) => bytes[offset + idx] === byte);
}

export async function sniffMimeType(blob: Blob): Promise<string> {
  const slice = blob.slice(0, 64);
  const buffer = await slice.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (matchesPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  if (matchesPrefix(bytes, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }
  if (matchesPrefix(bytes, [0x42, 0x4d])) {
    return 'image/bmp';
  }
  if (
    matchesPrefix(bytes, [0x49, 0x49, 0x2a, 0x00]) ||
    matchesPrefix(bytes, [0x4d, 0x4d, 0x00, 0x2a])
  ) {
    return 'image/tiff';
  }

  const ascii = Array.from(bytes, (b) => String.fromCodePoint(b)).join('');

  if (ascii.startsWith('%PDF-')) return 'application/pdf';
  if (ascii.startsWith('GIF87a') || ascii.startsWith('GIF89a')) return 'image/gif';
  if (/^RIFF....WEBPVP8[ LX]/.test(ascii)) return 'image/webp';
  if (/^....ftyp(avif|avis)/.test(ascii)) return 'image/avif';

  const trimmed = ascii.trimStart();
  if (trimmed.startsWith('<svg') || (trimmed.startsWith('<?xml') && trimmed.includes('<svg'))) {
    return 'image/svg+xml';
  }

  return '';
}

async function decodeViaHtmlImage(blob: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    if (typeof img.decode === 'function') {
      await img.decode();
    } else {
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not load image.'));
      });
    }
    return await createImageBitmap(img);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Decode an image File/Blob into an ImageBitmap with graceful fallback for SVG
 * and clear error reporting for unsupported or corrupted files.
 */
export async function decodeImageFile(file: File): Promise<ImageBitmap> {
  if (file.size === 0) {
    throw new Error('The selected file is empty.');
  }

  const detectedMime = file.type || (await sniffMimeType(file));
  if (detectedMime && !detectedMime.startsWith('image/')) {
    throw new Error(`Unsupported file type (${detectedMime}). Please choose an image.`);
  }

  try {
    return await createImageBitmap(file);
  } catch {
    if (detectedMime === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
      try {
        return await decodeViaHtmlImage(file);
      } catch {
        // Fall through to descriptive error below.
      }
    }
    throw new Error(
      `Could not decode "${file.name || 'image'}". Try PNG, JPEG, WebP, GIF, AVIF, or SVG.`,
    );
  }
}

export function exportCanvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: ExportFormat,
  quality = 0.92,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Failed to export image as ${mimeType}.`));
          return;
        }
        resolve(blob);
      },
      mimeType,
      mimeType === 'image/png' ? undefined : quality,
    );
  });
}

/**
 * Detect whether the browser canvas encoder supports producing the given MIME type.
 */
export function supportsCanvasMimeType(mimeType: ExportFormat): boolean {
  if (mimeType === 'image/png' || mimeType === 'image/jpeg' || mimeType === 'image/webp') {
    return true;
  }
  if (typeof document === 'undefined') return false;
  try {
    const probe = document.createElement('canvas');
    probe.width = 1;
    probe.height = 1;
    const dataUrl = probe.toDataURL(mimeType);
    return typeof dataUrl === 'string' && dataUrl.startsWith(`data:${mimeType}`);
  } catch {
    return false;
  }
}

export function getSupportedExportFormats(): ExportFormat[] {
  const formats: ExportFormat[] = ['image/png', 'image/webp', 'image/jpeg'];
  if (supportsCanvasMimeType('image/avif')) {
    formats.push('image/avif');
  }
  return formats;
}

/**
 * Copy a rendered image blob to the system clipboard, falling back to PNG
 * when the browser Clipboard API rejects non-PNG image MIME types.
 */
export async function copyBlobToClipboard(
  blob: Blob,
  canvasForPngFallback?: HTMLCanvasElement,
): Promise<string> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    throw new Error('Clipboard image copying is not supported in this browser.');
  }

  const mime = blob.type || 'image/png';
  try {
    await navigator.clipboard.write([new ClipboardItem({ [mime]: blob })]);
    return mime;
  } catch (err) {
    if (mime !== 'image/png' && canvasForPngFallback) {
      const pngBlob = await exportCanvasToBlob(canvasForPngFallback, 'image/png');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      return 'image/png';
    }
    throw err instanceof Error ? err : new Error('Failed to copy image to clipboard.');
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
