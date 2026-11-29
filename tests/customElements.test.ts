import { afterEach, describe, expect, it, vi } from 'vitest';
import CropOverlay from '../src/components/App/custom-els/CropOverlay';
import { FileDrop, FileDropErrorEvent, FileDropEvent } from '../src/components/App/custom-els/FileDrop';
import PinchZoom from '../src/components/App/custom-els/PinchZoom';
import { PointerTracker } from '../src/lib/PointerTracker';

function mockElementRect(el: HTMLElement, rect: Partial<DOMRect>) {
  const fullRect: DOMRect = {
    x: rect.left ?? 0,
    y: rect.top ?? 0,
    left: rect.left ?? 0,
    top: rect.top ?? 0,
    width: rect.width ?? 0,
    height: rect.height ?? 0,
    right: (rect.left ?? 0) + (rect.width ?? 0),
    bottom: (rect.top ?? 0) + (rect.height ?? 0),
    toJSON: () => ({}),
  };
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(fullRect);
}

describe('Custom Elements & PointerTracker', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('CropOverlay', () => {
    it('sizes crop cutout from its own container bounds and supports aspect-ratio updates', () => {
      const overlay = document.createElement('crop-overlay') as CropOverlay;
      expect(overlay).toBeInstanceOf(CropOverlay);
      mockElementRect(overlay, { left: 10, top: 50, width: 800, height: 600 });
      document.body.appendChild(overlay);

      expect(overlay.width).toBe(536);
      expect(overlay.height).toBe(536);
      expect(overlay.offsetX).toBe(132);
      expect(overlay.offsetY).toBe(32);

      expect(overlay.getCropRect()).toEqual({
        left: 142,
        top: 82,
        width: 536,
        height: 536,
      });

      const resizeHandler = vi.fn();
      overlay.addEventListener('cropresize', resizeHandler);
      overlay.setAttribute('aspect-ratio', String(16 / 9));

      expect(overlay.width).toBe(736);
      expect(overlay.height).toBe(414);
      expect(resizeHandler).toHaveBeenCalledTimes(1);

      // Keyboard nudging via .crop-frame (1px and 10px with Shift)
      const frame = overlay.querySelector('.crop-frame') as HTMLElement;
      expect(frame).not.toBeNull();
      const startX = overlay.offsetX;
      const startY = overlay.offsetY;

      frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      expect(overlay.offsetX).toBe(startX + 1);

      frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }));
      expect(overlay.offsetY).toBe(startY + 10);

      // Switching to 'free' unlocks aspect ratio while preserving custom frame dimensions
      overlay.setAttribute('aspect-ratio', 'free');
      expect(overlay.aspectRatio).toBeNull();
      expect(overlay.width).toBe(736);
      expect(overlay.height).toBe(414);

      // Pointer drag on SE handle resizes freely
      const seHandle = overlay.querySelector('[data-handle="se"]') as HTMLElement;
      expect(seHandle).not.toBeNull();
      seHandle.dispatchEvent(
        new MouseEvent('pointerdown', { button: 0, clientX: 700, clientY: 500, bubbles: true }),
      );
      window.dispatchEvent(
        new MouseEvent('pointermove', { clientX: 650, clientY: 460, bubbles: true }),
      );
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
      expect(overlay.width).toBe(686);
      expect(overlay.height).toBe(374);

      // Reset returns to centered preset dimensions
      overlay.setAttribute('aspect-ratio', '1');
      overlay.resetBox();
      expect(overlay.width).toBe(536);
      expect(overlay.offsetX).toBe(132);
    });
  });

  describe('FileDrop', () => {
    it('handles dragenter, dragleave underflow safety, drop, and invalid drop errors', async () => {
      const drop = document.createElement('file-drop') as FileDrop;
      expect(drop).toBeInstanceOf(FileDrop);
      drop.accept = 'image/*';
      document.body.appendChild(drop);

      // Extra dragleave before dragenter should never underflow and lock classes
      drop.dispatchEvent(new Event('dragleave'));
      expect(drop.classList.contains('drop-valid')).toBe(false);

      const enterValid = new Event('dragenter') as DragEvent;
      Object.defineProperty(enterValid, 'dataTransfer', {
        value: { items: [{ kind: 'file', type: 'image/png' }], files: [] },
      });
      drop.dispatchEvent(enterValid);
      expect(drop.classList.contains('drop-valid')).toBe(true);

      drop.dispatchEvent(new Event('dragleave'));
      expect(drop.classList.contains('drop-valid')).toBe(false);

      const fileDropEvents: FileDropEvent[] = [];
      const errorEvents: FileDropErrorEvent[] = [];
      drop.addEventListener('filedrop', (e) => fileDropEvents.push(e as FileDropEvent));
      drop.addEventListener('filedroperror', (e) => errorEvents.push(e as FileDropErrorEvent));

      const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'pic.png', {
        type: 'image/png',
      });
      const dropEvent = new Event('drop') as DragEvent;
      Object.defineProperty(dropEvent, 'dataTransfer', {
        value: { items: [], files: [pngFile] },
      });
      drop.dispatchEvent(dropEvent);
      await Promise.resolve();

      expect(fileDropEvents).toHaveLength(1);
      expect(fileDropEvents[0].action).toBe('drop');
      expect(fileDropEvents[0].file.name).toBe('pic.png');

      // Dropping an unsupported text file emits filedroperror
      const txtFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
      const badDrop = new Event('drop') as DragEvent;
      Object.defineProperty(badDrop, 'dataTransfer', {
        value: { items: [], files: [txtFile] },
      });
      drop.dispatchEvent(badDrop);
      await Promise.resolve();

      expect(errorEvents).toHaveLength(1);
      expect(errorEvents[0].detail.message).toContain('Unsupported file type');

      // Dropping a file with empty MIME type but valid PNG magic bytes succeeds via sniffing
      const unknownMimePng = new File(
        [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
        'mystery',
        { type: '' },
      );
      const sniffDrop = new Event('drop') as DragEvent;
      Object.defineProperty(sniffDrop, 'dataTransfer', {
        value: { items: [], files: [unknownMimePng] },
      });
      drop.dispatchEvent(sniffDrop);
      await vi.waitFor(() => {
        expect(fileDropEvents).toHaveLength(2);
      });
      expect(fileDropEvents[1].file.name).toBe('mystery');
    });

    it('handles global document paste while ignoring text input targets', async () => {
      const drop = document.createElement('file-drop') as FileDrop;
      drop.accept = 'image/*';
      drop.setAttribute('global-paste', '');

      const textInput = document.createElement('input');
      textInput.type = 'text';
      document.body.append(drop, textInput);

      const pastedFiles: File[] = [];
      drop.addEventListener('filedrop', (e) => pastedFiles.push((e as FileDropEvent).file));

      const png = new File([new Uint8Array([1, 2, 3])], 'clip.png', { type: 'image/png' });

      // Paste inside text input is ignored
      const inputPaste = new Event('paste', { bubbles: true }) as ClipboardEvent;
      Object.defineProperty(inputPaste, 'clipboardData', {
        value: { items: [], files: [png] },
      });
      textInput.dispatchEvent(inputPaste);
      await Promise.resolve();
      expect(pastedFiles).toHaveLength(0);

      // Paste on document body triggers filedrop
      const docPaste = new Event('paste', { bubbles: true }) as ClipboardEvent;
      Object.defineProperty(docPaste, 'clipboardData', {
        value: { items: [], files: [png] },
      });
      document.body.dispatchEvent(docPaste);
      await Promise.resolve();
      expect(pastedFiles).toHaveLength(1);
      expect(pastedFiles[0].name).toBe('clip.png');
    });
  });

  describe('PinchZoom', () => {
    it('prevents zero or negative scale on aggressive wheel zoom and avoids edge drift', () => {
      const pz = document.createElement('pinch-zoom') as PinchZoom;
      expect(pz).toBeInstanceOf(PinchZoom);
      mockElementRect(pz, { left: 0, top: 0, width: 800, height: 600 });

      const canvas = document.createElement('canvas');
      canvas.width = 400;
      canvas.height = 400;
      pz.appendChild(canvas);
      document.body.appendChild(pz);

      pz.minScale = 0.2;
      pz.maxScale = 5;
      pz.setTransform({ x: 100, y: 100, scale: 1 });

      // Huge positive deltaY (which previously yielded scaleDiff <= 0!)
      const hugeZoomOut = new WheelEvent('wheel', {
        deltaY: 5000,
        ctrlKey: true,
        clientX: 400,
        clientY: 300,
        cancelable: true,
      });
      pz.dispatchEvent(hugeZoomOut);
      expect(pz.scale).toBe(0.2);
      expect(Number.isFinite(pz.x)).toBe(true);
      expect(Number.isFinite(pz.y)).toBe(true);

      // Another zoom-out while already at minScale should not drift x/y
      const prevX = pz.x;
      const prevY = pz.y;
      pz.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: 1200,
          clientX: 700,
          clientY: 500,
          cancelable: true,
        }),
      );
      expect(pz.scale).toBe(0.2);
      expect(pz.x).toBe(prevX);
      expect(pz.y).toBe(prevY);

      pz.zoomBy(2);
      expect(pz.scale).toBeCloseTo(0.4);
      pz.panBy(25, -15);
      expect(pz.x).not.toBe(prevX);
    });
  });

  describe('PointerTracker', () => {
    it('cleans up tracked pointers on pointercancel so gestures never lock up', () => {
      // Ensure PointerEvent exists in test window
      const OrigPointerEvent = globalThis.PointerEvent;
      class MockPointerEvent extends MouseEvent {
        pointerId: number;
        constructor(type: string, init: PointerEventInit = {}) {
          super(type, init);
          this.pointerId = init.pointerId ?? 1;
        }
      }
      vi.stubGlobal('PointerEvent', MockPointerEvent);

      try {
        const el = document.createElement('div');
        document.body.appendChild(el);
        const startCalls: number[] = [];
        const endCalls: number[] = [];
        const tracker = new PointerTracker(el, {
          start: (p) => {
            startCalls.push(p.id);
            return true;
          },
          end: (p) => {
            endCalls.push(p.id);
          },
        });

        el.dispatchEvent(new MockPointerEvent('pointerdown', { button: 0, pointerId: 10 }));
        expect(tracker.currentPointers).toHaveLength(1);

        el.dispatchEvent(new MockPointerEvent('pointercancel', { button: 0, pointerId: 10 }));
        expect(tracker.currentPointers).toHaveLength(0);
        expect(endCalls).toEqual([10]);

        tracker.destroy();
      } finally {
        vi.stubGlobal('PointerEvent', OrigPointerEvent);
      }
    });
  });
});
