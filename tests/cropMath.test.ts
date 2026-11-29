import { describe, expect, it } from 'vitest';
import {
  buildOutputFilename,
  clampTransform,
  computeCropBox,
  computeCropRegion,
  computeFitTransform,
  matchesAccept,
  resolveAspectRatio,
} from '../src/lib/cropMath';

describe('cropMath', () => {
  describe('computeCropBox', () => {
    it('computes a centered 1:1 square crop box on desktop viewports', () => {
      const box = computeCropBox(1280, 800, 1);
      expect(box).toEqual({
        width: 736,
        height: 736,
        offsetX: 272,
        offsetY: 32,
      });
    });

    it('computes exact non-square aspect ratio boxes within available bounds', () => {
      const wide = computeCropBox(1000, 700, 16 / 9);
      expect(wide.width).toBe(936);
      expect(wide.height).toBe(Math.round(936 / (16 / 9)));
      expect(wide.offsetX).toBe(32);

      const tall = computeCropBox(500, 800, 3 / 4);
      expect(tall.width).toBe(436);
      expect(tall.height).toBe(Math.round(436 / (3 / 4)));
    });

    it('never produces zero or negative dimensions on tiny viewports', () => {
      const tiny = computeCropBox(40, 40, 1);
      expect(tiny.width).toBeGreaterThan(0);
      expect(tiny.height).toBeGreaterThan(0);
      expect(tiny.width).toBeLessThanOrEqual(40);
      expect(tiny.height).toBeLessThanOrEqual(40);

      const landscapeTiny = computeCropBox(300, 50, 1);
      expect(landscapeTiny.width).toBeGreaterThan(0);
      expect(landscapeTiny.height).toBeGreaterThan(0);
      expect(landscapeTiny.offsetX).toBeGreaterThanOrEqual(0);
      expect(landscapeTiny.offsetY).toBeGreaterThanOrEqual(0);
    });

    it('returns zeroes for invalid or collapsed containers', () => {
      expect(computeCropBox(0, 500, 1)).toEqual({ width: 0, height: 0, offsetX: 0, offsetY: 0 });
      expect(computeCropBox(500, -10, 1)).toEqual({ width: 0, height: 0, offsetX: 0, offsetY: 0 });
      expect(computeCropBox(500, 500, 0)).toEqual({ width: 0, height: 0, offsetX: 0, offsetY: 0 });
    });
  });

  describe('computeFitTransform', () => {
    it('covers and centers a landscape image inside a square crop box', () => {
      const cropBox = computeCropBox(1000, 800, 1); // 736x736 at (132, 32)
      const fit = computeFitTransform(1920, 1080, cropBox, 'cover');
      expect(fit.scale).toBeCloseTo(736 / 1080, 6);
      // Centered horizontally around 132 + 368 = 500
      const renderedW = 1920 * fit.scale;
      expect(fit.x).toBeCloseTo(500 - renderedW / 2, 6);
      expect(fit.y).toBeCloseTo(32, 6);
    });

    it('centers a tiny icon inside the crop box without clipping', () => {
      const cropBox = { width: 400, height: 400, offsetX: 100, offsetY: 50 };
      const fit = computeFitTransform(64, 64, cropBox, 'cover');
      expect(fit.scale).toBeCloseTo(400 / 64, 6);
      expect(fit.x).toBeCloseTo(100, 6);
      expect(fit.y).toBeCloseTo(50, 6);
    });
  });

  describe('clampTransform', () => {
    it('clamps invalid, zero, negative, and excessive scales safely', () => {
      const baseBounds = {
        stageWidth: 800,
        stageHeight: 600,
        contentWidth: 400,
        contentHeight: 300,
        minScale: 0.1,
        maxScale: 10,
      };
      expect(clampTransform({ x: 0, y: 0, scale: -2 }, baseBounds).scale).toBe(0.1);
      expect(clampTransform({ x: 0, y: 0, scale: 0 }, baseBounds).scale).toBe(0.1);
      expect(clampTransform({ x: 0, y: 0, scale: Number.NaN }, baseBounds).scale).toBe(1);
      expect(clampTransform({ x: 0, y: 0, scale: 99 }, baseBounds).scale).toBe(10);
    });

    it('keeps content overlapping the stage on all edges', () => {
      const bounds = {
        stageWidth: 800,
        stageHeight: 600,
        contentWidth: 400,
        contentHeight: 300,
        minScale: 0.1,
        maxScale: 10,
      };

      const pushedRight = clampTransform({ x: 2000, y: 2000, scale: 1 }, bounds);
      expect(pushedRight.x).toBe(800 - 24);
      expect(pushedRight.y).toBe(600 - 24);

      const pushedLeft = clampTransform({ x: -2000, y: -2000, scale: 1 }, bounds);
      expect(pushedLeft.x + 400).toBe(24);
      expect(pushedLeft.y + 300).toBe(24);
    });
  });

  describe('computeCropRegion', () => {
    it('computes exact source coordinates accounting for toolbar/stage offsets', () => {
      const region = computeCropRegion({
        imageWidth: 1000,
        imageHeight: 1000,
        stageRect: { left: 0, top: 60, width: 800, height: 600 },
        cropRect: { left: 200, top: 160, width: 400, height: 400 },
        transform: { x: 100, y: 0, scale: 0.5 },
      });

      expect(region.valid).toBe(true);
      if (!region.valid) return;

      // Crop relative to stage: left=200, top=100; minus translate(100, 0) => (100, 100); /0.5 => (200, 200)
      expect(region.sx).toBeCloseTo(200);
      expect(region.sy).toBeCloseTo(200);
      expect(region.sw).toBeCloseTo(800);
      expect(region.sh).toBeCloseTo(800);
      expect(region.outputWidth).toBe(800);
      expect(region.outputHeight).toBe(800);
      expect(region.dx).toBeCloseTo(0);
      expect(region.dy).toBeCloseTo(0);
    });

    it('clips partial overlaps cleanly without drawing out of source bounds', () => {
      const region = computeCropRegion({
        imageWidth: 400,
        imageHeight: 400,
        stageRect: { left: 0, top: 0, width: 600, height: 600 },
        cropRect: { left: 100, top: 100, width: 200, height: 200 },
        transform: { x: 150, y: 100, scale: 1 },
      });

      expect(region.valid).toBe(true);
      if (!region.valid) return;

      // cropX = (100 - 150) / 1 = -50 -> clipped to sx=0, sw=150, dx=50
      expect(region.sx).toBe(0);
      expect(region.sy).toBe(0);
      expect(region.sw).toBe(150);
      expect(region.sh).toBe(200);
      expect(region.dx).toBe(50);
      expect(region.dy).toBe(0);
      expect(region.dw).toBe(150);
      expect(region.dh).toBe(200);
    });

    it('rejects crops completely outside the image', () => {
      const region = computeCropRegion({
        imageWidth: 200,
        imageHeight: 200,
        stageRect: { left: 0, top: 0, width: 800, height: 800 },
        cropRect: { left: 400, top: 400, width: 200, height: 200 },
        transform: { x: 0, y: 0, scale: 1 },
      });
      expect(region.valid).toBe(false);
    });

    it('caps oversized export dimensions safely', () => {
      const region = computeCropRegion({
        imageWidth: 4000,
        imageHeight: 4000,
        stageRect: { left: 0, top: 0, width: 800, height: 800 },
        cropRect: { left: 0, top: 0, width: 800, height: 800 },
        transform: { x: 0, y: 0, scale: 0.02 },
        maxExportDimension: 16384,
      });

      expect(region.valid).toBe(true);
      if (!region.valid) return;
      expect(region.outputWidth).toBeLessThanOrEqual(16384);
      expect(region.outputHeight).toBeLessThanOrEqual(16384);
    });
  });

  describe('buildOutputFilename', () => {
    it('derives clean sanitized names and defaults paste/empty to output-crop', () => {
      expect(buildOutputFilename(undefined, 'image/png')).toBe('output-crop.png');
      expect(buildOutputFilename('image.png', 'image/jpeg')).toBe('output-crop.jpg');
      expect(buildOutputFilename('vacation photo (1).jpg', 'image/webp')).toBe(
        'vacation-photo-1-cropped.webp',
      );
      expect(buildOutputFilename('C:\\fakepath\\portrait.png', 'image/png')).toBe(
        'portrait-cropped.png',
      );
    });
  });

  describe('matchesAccept and resolveAspectRatio', () => {
    it('matches wildcards, exact mimes, extensions, and unknown MIME with image extension', () => {
      expect(matchesAccept({ type: 'image/png', name: 'a.png' }, 'image/*')).toBe(true);
      expect(matchesAccept({ type: 'text/plain', name: 'a.txt' }, 'image/*')).toBe(false);
      expect(matchesAccept({ type: '', name: 'photo.webp' }, 'image/*')).toBe(true);
      expect(matchesAccept({ type: '', name: 'readme.md' }, 'image/*')).toBe(false);
      expect(matchesAccept({ type: 'application/pdf', name: 'doc.pdf' }, '.pdf')).toBe(true);
      expect(matchesAccept({ type: 'text/plain', name: 'a.txt' }, '')).toBe(true);
    });

    it('resolves aspect ratios including original image ratio', () => {
      expect(resolveAspectRatio('1:1')).toBe(1);
      expect(resolveAspectRatio('16:9')).toBeCloseTo(16 / 9);
      expect(resolveAspectRatio('original', 1200, 800)).toBeCloseTo(1.5);
      expect(resolveAspectRatio('original')).toBe(1);
    });
  });
});
