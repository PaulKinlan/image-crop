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

export type ExportFormat = 'image/png' | 'image/webp' | 'image/jpeg' | 'image/avif';

export type AspectPreset =
  | 'free'
  | '1:1'
  | 'og'
  | '16:9'
  | '4:5'
  | '9:16'
  | '2:1'
  | '4:3'
  | '3:4'
  | '3:2'
  | 'original';

export type CropHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export interface AspectPresetOption {
  value: AspectPreset;
  label: string;
}

export const ASPECT_PRESET_OPTIONS: readonly AspectPresetOption[] = [
  { value: 'free', label: 'Free' },
  { value: '1:1', label: '1:1 Square' },
  { value: 'og', label: '16:9 / OG 1200×630' },
  { value: '16:9', label: '16:9 Wide' },
  { value: '4:5', label: '4:5 Portrait' },
  { value: '9:16', label: '9:16 Reels' },
  { value: '2:1', label: '2:1 X / Bluesky' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '3:2', label: '3:2' },
  { value: 'original', label: 'Original' },
];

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

const ASPECT_RATIO_VALUES: Record<Exclude<AspectPreset, 'free' | 'original'>, number> = {
  '1:1': 1,
  og: 1200 / 630,
  '16:9': 16 / 9,
  '4:5': 4 / 5,
  '9:16': 9 / 16,
  '2:1': 2,
  '4:3': 4 / 3,
  '3:4': 3 / 4,
  '3:2': 3 / 2,
};

const IMAGE_EXTENSION_FALLBACK = /\.(png|jpe?g|webp|gif|avif|bmp|svg|ico|tiff?)$/i;

export function resolveAspectRatio(
  preset: 'free',
  imageWidth?: number,
  imageHeight?: number,
): null;
export function resolveAspectRatio(
  preset: Exclude<AspectPreset, 'free'>,
  imageWidth?: number,
  imageHeight?: number,
): number;
export function resolveAspectRatio(
  preset: AspectPreset,
  imageWidth?: number,
  imageHeight?: number,
): number | null;
export function resolveAspectRatio(
  preset: AspectPreset,
  imageWidth?: number,
  imageHeight?: number,
): number | null {
  if (preset === 'free') {
    return null;
  }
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
  aspectRatio: number | null = 1,
  maxPadding = 64,
): CropBox {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    (aspectRatio !== null && (!Number.isFinite(aspectRatio) || aspectRatio <= 0))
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

  if (aspectRatio === null) {
    rawWidth = availW;
    rawHeight = availH;
  } else if (availW / availH > aspectRatio) {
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
 * Clamp a crop box safely inside container bounds with a minimum dimension.
 */
export function clampCropBox(
  box: CropBox,
  containerWidth: number,
  containerHeight: number,
  minSize = 24,
): CropBox {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return { width: 0, height: 0, offsetX: 0, offsetY: 0 };
  }

  const minW = Math.min(minSize, containerWidth);
  const minH = Math.min(minSize, containerHeight);

  const width = Math.max(minW, Math.min(containerWidth, Math.round(box.width)));
  const height = Math.max(minH, Math.min(containerHeight, Math.round(box.height)));
  const offsetX = Math.max(0, Math.min(containerWidth - width, Math.round(box.offsetX)));
  const offsetY = Math.max(0, Math.min(containerHeight - height, Math.round(box.offsetY)));

  return { width, height, offsetX, offsetY };
}

/**
 * Nudge a crop box by (dx, dy) pixels while keeping its size intact and clamping inside stage bounds.
 */
export function nudgeCropBox(
  box: CropBox,
  dx: number,
  dy: number,
  containerWidth: number,
  containerHeight: number,
): CropBox {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return { width: 0, height: 0, offsetX: 0, offsetY: 0 };
  }

  const clamped = clampCropBox(box, containerWidth, containerHeight, 1);
  const maxX = Math.max(0, containerWidth - clamped.width);
  const maxY = Math.max(0, containerHeight - clamped.height);

  return {
    width: clamped.width,
    height: clamped.height,
    offsetX: Math.max(0, Math.min(maxX, Math.round(clamped.offsetX + dx))),
    offsetY: Math.max(0, Math.min(maxY, Math.round(clamped.offsetY + dy))),
  };
}

/**
 * Smoothly constrain an existing crop box to a new aspect ratio around its current center.
 */
export function constrainCropBoxToAspect(
  box: CropBox,
  aspectRatio: number | null,
  containerWidth: number,
  containerHeight: number,
  minSize = 24,
): CropBox {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return { width: 0, height: 0, offsetX: 0, offsetY: 0 };
  }

  if (box.width <= 0 || box.height <= 0) {
    return computeCropBox(containerWidth, containerHeight, aspectRatio);
  }

  if (aspectRatio === null || !Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    return clampCropBox(box, containerWidth, containerHeight, minSize);
  }

  const centerX = box.offsetX + box.width / 2;
  const centerY = box.offsetY + box.height / 2;
  const targetArea = Math.max(minSize * minSize, box.width * box.height);

  let width = Math.sqrt(targetArea * aspectRatio);
  let height = width / aspectRatio;

  if (width > containerWidth) {
    width = containerWidth;
    height = width / aspectRatio;
  }
  if (height > containerHeight) {
    height = containerHeight;
    width = height * aspectRatio;
  }

  const effMinW = Math.min(containerWidth, aspectRatio >= 1 ? minSize * aspectRatio : minSize);
  const effMinH = Math.min(containerHeight, aspectRatio >= 1 ? minSize : minSize / aspectRatio);
  if (width < effMinW) {
    width = effMinW;
    height = width / aspectRatio;
  }
  if (height < effMinH) {
    height = effMinH;
    width = height * aspectRatio;
  }

  // Re-cap cleanly after minimum adjustment
  if (width > containerWidth) {
    width = containerWidth;
    height = width / aspectRatio;
  }
  if (height > containerHeight) {
    height = containerHeight;
    width = height * aspectRatio;
  }

  const finalW = Math.max(1, Math.min(containerWidth, Math.round(width)));
  const finalH = Math.max(1, Math.min(containerHeight, Math.round(height)));
  const offsetX = Math.max(0, Math.min(containerWidth - finalW, Math.round(centerX - finalW / 2)));
  const offsetY = Math.max(0, Math.min(containerHeight - finalH, Math.round(centerY - finalH / 2)));

  return { width: finalW, height: finalH, offsetX, offsetY };
}

/**
 * Resize or move a crop box from a drag delta on one of 9 handles, clamping to container bounds
 * and optionally preserving an aspect ratio.
 */
export function resizeCropBox(
  box: CropBox,
  handle: CropHandle,
  dx: number,
  dy: number,
  containerWidth: number,
  containerHeight: number,
  aspectRatio: number | null,
  minSize = 24,
): CropBox {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return { width: 0, height: 0, offsetX: 0, offsetY: 0 };
  }

  if (handle === 'move') {
    return nudgeCropBox(box, dx, dy, containerWidth, containerHeight);
  }

  const minW = Math.min(minSize, containerWidth);
  const minH = Math.min(minSize, containerHeight);

  let left = box.offsetX;
  let top = box.offsetY;
  let right = box.offsetX + box.width;
  let bottom = box.offsetY + box.height;

  const hasW = handle.includes('w');
  const hasE = handle.includes('e');
  const hasN = handle.includes('n');
  const hasS = handle.includes('s');

  if (aspectRatio === null || !Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    if (hasW) {
      left = Math.max(0, Math.min(right - minW, left + dx));
    }
    if (hasE) {
      right = Math.min(containerWidth, Math.max(left + minW, right + dx));
    }
    if (hasN) {
      top = Math.max(0, Math.min(bottom - minH, top + dy));
    }
    if (hasS) {
      bottom = Math.min(containerHeight, Math.max(top + minH, bottom + dy));
    }

    return {
      offsetX: Math.round(left),
      offsetY: Math.round(top),
      width: Math.round(right - left),
      height: Math.round(bottom - top),
    };
  }

  // Aspect-locked resizing
  const minLockedW = Math.min(
    containerWidth,
    aspectRatio >= 1 ? Math.max(minW, minH * aspectRatio) : Math.max(minW, minH * aspectRatio),
  );
  const minLockedH = minLockedW / aspectRatio;

  if ((hasN || hasS) && (hasE || hasW)) {
    // Corner handle: anchor opposite corner strictly
    const anchorX = hasW ? right : left;
    const anchorY = hasN ? bottom : top;
    const maxAvailW = hasW ? anchorX : containerWidth - anchorX;
    const maxAvailH = hasN ? anchorY : containerHeight - anchorY;
    const maxW = Math.min(maxAvailW, maxAvailH * aspectRatio);

    const rawW = hasW ? anchorX - (left + dx) : right + dx - anchorX;
    const rawH = hasN ? anchorY - (top + dy) : bottom + dy - anchorY;
    const widthFromY = rawH * aspectRatio;
    const proposedW = Math.abs(dx) >= Math.abs(dy * aspectRatio) ? rawW : widthFromY;

    const effMinW = Math.min(maxW, Math.max(minW, minLockedW));
    const finalW = Math.max(effMinW, Math.min(maxW, proposedW));
    const finalH = finalW / aspectRatio;

    const newLeft = hasW ? anchorX - finalW : anchorX;
    const newTop = hasN ? anchorY - finalH : anchorY;

    return {
      offsetX: Math.max(0, Math.round(newLeft)),
      offsetY: Math.max(0, Math.round(newTop)),
      width: Math.max(1, Math.round(finalW)),
      height: Math.max(1, Math.round(finalH)),
    };
  }

  if (hasE || hasW) {
    // Horizontal edge: anchor opposite horizontal edge, center vertically
    const anchorX = hasW ? right : left;
    const centerY = (top + bottom) / 2;
    const maxAvailW = hasW ? anchorX : containerWidth - anchorX;
    const maxW = Math.min(maxAvailW, containerHeight * aspectRatio);
    const rawW = hasW ? anchorX - (left + dx) : right + dx - anchorX;
    const effMinW = Math.min(maxW, Math.max(minW, minLockedW));
    const finalW = Math.max(effMinW, Math.min(maxW, rawW));
    const finalH = finalW / aspectRatio;

    const newLeft = hasW ? anchorX - finalW : anchorX;
    const newTop = Math.max(0, Math.min(containerHeight - finalH, centerY - finalH / 2));

    return {
      offsetX: Math.max(0, Math.round(newLeft)),
      offsetY: Math.max(0, Math.round(newTop)),
      width: Math.max(1, Math.round(finalW)),
      height: Math.max(1, Math.round(finalH)),
    };
  }

  // Vertical edge (N or S): anchor opposite vertical edge, center horizontally
  const anchorY = hasN ? bottom : top;
  const centerX = (left + right) / 2;
  const maxAvailH = hasN ? anchorY : containerHeight - anchorY;
  const maxH = Math.min(maxAvailH, containerWidth / aspectRatio);
  const rawH = hasN ? anchorY - (top + dy) : bottom + dy - anchorY;
  const effMinH = Math.min(maxH, Math.max(minH, minLockedH));
  const finalH = Math.max(effMinH, Math.min(maxH, rawH));
  const finalW = finalH * aspectRatio;

  const newTop = hasN ? anchorY - finalH : anchorY;
  const newLeft = Math.max(0, Math.min(containerWidth - finalW, centerX - finalW / 2));

  return {
    offsetX: Math.max(0, Math.round(newLeft)),
    offsetY: Math.max(0, Math.round(newTop)),
    width: Math.max(1, Math.round(finalW)),
    height: Math.max(1, Math.round(finalH)),
  };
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
    'image/webp': 'webp',
    'image/jpeg': 'jpg',
    'image/avif': 'avif',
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

/**
 * Format an estimated or exact byte count cleanly for UI display.
 */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
