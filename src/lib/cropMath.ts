export interface CropBox {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Transform2D {
  x: number;
  y: number;
  scale: number;
}

export interface TransformBounds {
  stageWidth: number;
  stageHeight: number;
  contentWidth: number;
  contentHeight: number;
  contentOffsetX?: number;
  contentOffsetY?: number;
  minScale?: number;
  maxScale?: number;
}

export type ExportFormat = 'image/png' | 'image/jpeg' | 'image/webp';

export type AspectPreset = '1:1' | '4:3' | '3:4' | '16:9' | '3:2' | 'original';

export type CropRegionResult =
  | {
      valid: true;
      sx: number;
      sy: number;
      sw: number;
      sh: number;
      dx: number;
      dy: number;
      dw: number;
      dh: number;
      outputWidth: number;
      outputHeight: number;
      cropSourceWidth: number;
      cropSourceHeight: number;
    }
  | {
      valid: false;
      reason: string;
    };

const ASPECT_RATIO_VALUES: Record<Exclude<AspectPreset, 'original'>, number> = {
  '1:1': 1,
  '4:3': 4 / 3,
  '3:4': 3 / 4,
  '16:9': 16 / 9,
  '3:2': 3 / 2,
};

const IMAGE_EXTENSION_FALLBACK = /\.(png|jpe?g|webp|gif|avif|bmp|svg|ico|tiff?)$/i;

export function resolveAspectRatio(
  preset: AspectPreset,
  imageWidth?: number,
  imageHeight?: number,
): number {
  if (preset === 'original') {
    if (imageWidth && imageHeight && imageWidth > 0 && imageHeight > 0) {
      return imageWidth / imageHeight;
    }
    return 1;
  }
  return ASPECT_RATIO_VALUES[preset];
}

/**
 * Compute centered crop box inside a stage container without ever producing
 * non-positive dimensions on compact mobile or landscape viewports.
 */
export function computeCropBox(
  containerWidth: number,
  containerHeight: number,
  aspectRatio = 1,
  maxPadding = 64,
): CropBox {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    !Number.isFinite(aspectRatio) ||
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    aspectRatio <= 0
  ) {
    return { width: 0, height: 0, offsetX: 0, offsetY: 0 };
  }

  const minSide = Math.min(containerWidth, containerHeight);
  const effectivePadding =
    minSide >= 320 ? maxPadding : Math.min(maxPadding, Math.max(8, Math.floor(minSide * 0.2)));

  const availW = Math.max(1, containerWidth - effectivePadding);
  const availH = Math.max(1, containerHeight - effectivePadding);

  let rawWidth: number;
  let rawHeight: number;

  if (availW / availH > aspectRatio) {
    rawHeight = availH;
    rawWidth = rawHeight * aspectRatio;
  } else {
    rawWidth = availW;
    rawHeight = rawWidth / aspectRatio;
  }

  const width = Math.max(1, Math.min(containerWidth, Math.round(rawWidth)));
  const height = Math.max(1, Math.min(containerHeight, Math.round(rawHeight)));
  const offsetX = Math.max(0, Math.floor((containerWidth - width) / 2));
  const offsetY = Math.max(0, Math.floor((containerHeight - height) / 2));

  return { width, height, offsetX, offsetY };
}

/**
 * Compute transform that centers an image inside the crop box at cover or contain scale.
 */
export function computeFitTransform(
  imageWidth: number,
  imageHeight: number,
  cropBox: CropBox,
  mode: 'cover' | 'contain' = 'cover',
): Transform2D {
  if (
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    imageWidth <= 0 ||
    imageHeight <= 0 ||
    cropBox.width <= 0 ||
    cropBox.height <= 0
  ) {
    return { x: 0, y: 0, scale: 1 };
  }

  const scaleX = cropBox.width / imageWidth;
  const scaleY = cropBox.height / imageHeight;
  const scale = mode === 'cover' ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);

  const cropCenterX = cropBox.offsetX + cropBox.width / 2;
  const cropCenterY = cropBox.offsetY + cropBox.height / 2;

  return {
    x: cropCenterX - (imageWidth * scale) / 2,
    y: cropCenterY - (imageHeight * scale) / 2,
    scale,
  };
}

/**
 * Clamp scale to strictly positive bounds and keep the transformed content
 * overlapping the stage so it cannot be lost off-screen.
 */
export function clampTransform(
  transform: Transform2D,
  bounds: TransformBounds,
): Transform2D {
  const safeMin = Math.max(0.005, bounds.minScale ?? 0.05);
  const safeMax = Math.max(safeMin, bounds.maxScale ?? 50);

  const scale = Number.isFinite(transform.scale)
    ? Math.min(safeMax, Math.max(safeMin, transform.scale))
    : 1;

  let x = Number.isFinite(transform.x) ? transform.x : 0;
  let y = Number.isFinite(transform.y) ? transform.y : 0;

  const { stageWidth, stageHeight, contentWidth, contentHeight } = bounds;
  if (stageWidth <= 0 || stageHeight <= 0 || contentWidth <= 0 || contentHeight <= 0) {
    return { x, y, scale };
  }

  const offsetX = bounds.contentOffsetX ?? 0;
  const offsetY = bounds.contentOffsetY ?? 0;
  const scaledW = contentWidth * scale;
  const scaledH = contentHeight * scale;

  const overlapX = Math.min(24, stageWidth * 0.25, scaledW * 0.5);
  const overlapY = Math.min(24, stageHeight * 0.25, scaledH * 0.5);

  const left = offsetX + x;
  const right = left + scaledW;
  if (left > stageWidth - overlapX) {
    x = stageWidth - overlapX - offsetX;
  } else if (right < overlapX) {
    x = overlapX - scaledW - offsetX;
  }

  const top = offsetY + y;
  const bottom = top + scaledH;
  if (top > stageHeight - overlapY) {
    y = stageHeight - overlapY - offsetY;
  } else if (bottom < overlapY) {
    y = overlapY - scaledH - offsetY;
  }

  return { x, y, scale };
}

/**
 * Compute exact clipped source and destination drawImage coordinates for exporting.
 */
export function computeCropRegion(params: {
  imageWidth: number;
  imageHeight: number;
  stageRect: Rect;
  cropRect: Rect;
  transform: Transform2D;
  contentOffsetX?: number;
  contentOffsetY?: number;
  maxExportDimension?: number;
}): CropRegionResult {
  const {
    imageWidth,
    imageHeight,
    stageRect,
    cropRect,
    transform,
    contentOffsetX = 0,
    contentOffsetY = 0,
    maxExportDimension = 16384,
  } = params;

  if (
    imageWidth <= 0 ||
    imageHeight <= 0 ||
    cropRect.width <= 0 ||
    cropRect.height <= 0 ||
    !Number.isFinite(transform.scale) ||
    transform.scale <= 0
  ) {
    return { valid: false, reason: 'Invalid crop or image dimensions.' };
  }

  const cropX = (cropRect.left - stageRect.left - contentOffsetX - transform.x) / transform.scale;
  const cropY = (cropRect.top - stageRect.top - contentOffsetY - transform.y) / transform.scale;
  const cropW = cropRect.width / transform.scale;
  const cropH = cropRect.height / transform.scale;

  const cropSourceWidth = Math.max(1, Math.round(cropW));
  const cropSourceHeight = Math.max(1, Math.round(cropH));

  const srcLeft = Math.max(0, cropX);
  const srcTop = Math.max(0, cropY);
  const srcRight = Math.min(imageWidth, cropX + cropW);
  const srcBottom = Math.min(imageHeight, cropY + cropH);

  const sw = srcRight - srcLeft;
  const sh = srcBottom - srcTop;

  if (sw <= 0.001 || sh <= 0.001) {
    return {
      valid: false,
      reason: 'Crop frame does not overlap the image. Pan or zoom the image back inside the frame.',
    };
  }

  const capScale = Math.min(
    1,
    maxExportDimension / cropSourceWidth,
    maxExportDimension / cropSourceHeight,
  );
  const outputWidth = Math.max(1, Math.round(cropSourceWidth * capScale));
  const outputHeight = Math.max(1, Math.round(cropSourceHeight * capScale));

  const scaleX = outputWidth / cropW;
  const scaleY = outputHeight / cropH;

  return {
    valid: true,
    sx: srcLeft,
    sy: srcTop,
    sw,
    sh,
    dx: (srcLeft - cropX) * scaleX,
    dy: (srcTop - cropY) * scaleY,
    dw: sw * scaleX,
    dh: sh * scaleY,
    outputWidth,
    outputHeight,
    cropSourceWidth,
    cropSourceHeight,
  };
}

export function buildOutputFilename(
  originalName: string | undefined,
  mimeType: ExportFormat = 'image/png',
): string {
  const extMap: Record<ExportFormat, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
  };
  const ext = extMap[mimeType];

  if (!originalName || originalName === 'image.png') {
    return `output-crop.${ext}`;
  }

  const filenameOnly = originalName.split(/[/\\]/).pop() ?? '';
  const withoutExt = filenameOnly.replace(/\.[^.]+$/, '');
  const sanitized = withoutExt
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return sanitized ? `${sanitized}-cropped.${ext}` : `output-crop.${ext}`;
}

export function matchesAccept(
  file: { name?: string; type?: string },
  acceptVal: string,
): boolean {
  const trimmedAccept = acceptVal.trim();
  if (!trimmedAccept) return true;

  const tokens = trimmedAccept
    .toLowerCase()
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) return true;

  const rawType = (file.type ?? '').toLowerCase().trim();
  const [typeMain, typeSub] = rawType.split('/').map((s) => s.trim());
  const fileName = (file.name ?? '').toLowerCase().trim();

  for (const token of tokens) {
    if (token === '*' || token === '*/*') {
      return true;
    }
    if (token.startsWith('.')) {
      if (fileName.endsWith(token)) {
        return true;
      }
      continue;
    }
    const parts = token.split('/').map((s) => s.trim());
    if (parts.length !== 2) continue;
    const [acceptMain, acceptSub] = parts;

    if (acceptMain === '*') return true;

    if (rawType) {
      if (typeMain === acceptMain && (acceptSub === '*' || typeSub === acceptSub)) {
        return true;
      }
    } else if (acceptMain === 'image' && acceptSub === '*' && IMAGE_EXTENSION_FALLBACK.test(fileName)) {
      return true;
    }
  }

  return false;
}
