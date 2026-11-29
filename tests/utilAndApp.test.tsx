import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/components/App';
import {
  decodeImageFile,
  getSupportedExportFormats,
  sniffMimeType,
  supportsCanvasMimeType,
} from '../src/lib/util';

function makeMockBitmap(width = 800, height = 600): ImageBitmap {
  return {
    width,
    height,
    close: vi.fn(),
  } as unknown as ImageBitmap;
}

describe('Image decoding & App workflow', () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);

    // Mock 2D canvas context in jsdom
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      return {
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        fillRect: vi.fn(),
        fillStyle: '',
      } as unknown as CanvasRenderingContext2D;
    });

    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb, type) => {
      cb(new Blob(['fake-image-bytes'], { type: type ?? 'image/png' }));
    });

    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => {
      return 'data:image/png;base64,AAAA';
    });
  });

  afterEach(() => {
    render(null, root);
    root.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('sniffs common image formats and PDFs accurately', async () => {
    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])]);
    const jpg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]);
    const webp = new Blob(['RIFF\x00\x00\x00\x00WEBPVP8L']);
    const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>']);
    const pdf = new Blob(['%PDF-1.7']);

    expect(await sniffMimeType(png)).toBe('image/png');
    expect(await sniffMimeType(jpg)).toBe('image/jpeg');
    expect(await sniffMimeType(webp)).toBe('image/webp');
    expect(await sniffMimeType(svg)).toBe('image/svg+xml');
    expect(await sniffMimeType(pdf)).toBe('application/pdf');
  });

  it('rejects empty and non-image files with descriptive errors', async () => {
    const empty = new File([], 'empty.png', { type: 'image/png' });
    await expect(decodeImageFile(empty)).rejects.toThrow('empty');

    const text = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    await expect(decodeImageFile(text)).rejects.toThrow('Unsupported file type');
  });

  it('loads images, closes replaced ImageBitmaps, handles decode errors, and exports cleanly', async () => {
    const firstBitmap = makeMockBitmap(1200, 800);
    const secondBitmap = makeMockBitmap(640, 640);

    const createBitmapMock = vi
      .fn()
      .mockResolvedValueOnce(firstBitmap)
      .mockRejectedValueOnce(new Error('bad file'))
      .mockResolvedValueOnce(secondBitmap);
    vi.stubGlobal('createImageBitmap', createBitmapMock);

    const createObjectUrlMock = vi.fn(() => 'blob:mock-url');
    const revokeObjectUrlMock = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjectUrlMock,
      revokeObjectURL: revokeObjectUrlMock,
    });

    render(<App />, root);

    const cropBtn = root.querySelector('#crop') as HTMLButtonElement;
    const fileInput = root.querySelector('#file-input') as HTMLInputElement;
    expect(cropBtn.disabled).toBe(true);
    expect(root.querySelector('h1')?.textContent).toBe('Image Crop');

    // Mock geometry for stage & overlay
    const pz = root.querySelector('pinch-zoom') as HTMLElement;
    const overlay = root.querySelector('crop-overlay') as HTMLElement;
    vi.spyOn(pz, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 60,
      width: 800,
      height: 600,
      right: 800,
      bottom: 660,
      x: 0,
      y: 60,
      toJSON: () => ({}),
    });
    vi.spyOn(overlay, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 60,
      width: 800,
      height: 600,
      right: 800,
      bottom: 660,
      x: 0,
      y: 60,
      toJSON: () => ({}),
    });
    window.dispatchEvent(new Event('resize'));

    // Upload first image
    const file1 = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'photo.png', {
      type: 'image/png',
    });
    Object.defineProperty(fileInput, 'files', { value: [file1], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      expect(cropBtn.disabled).toBe(false);
    });
    expect(root.textContent).toContain('Source: 1200 × 800 px');

    // Upload invalid/corrupt file -> shows accessible error alert without closing first bitmap
    const badFile = new File([new Uint8Array([1, 2, 3, 4])], 'broken.png', { type: 'image/png' });
    Object.defineProperty(fileInput, 'files', { value: [badFile], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      expect(root.querySelector('[role="alert"]')).not.toBeNull();
    });
    expect(firstBitmap.close).not.toHaveBeenCalled();

    // Dismiss alert
    (root.querySelector('[aria-label="Dismiss error"]') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(root.querySelector('[role="alert"]')).toBeNull();
    });

    // Export crop -> triggers download anchor and cleans up DOM + revokes URL
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    cropBtn.click();
    await vi.waitFor(() => {
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    });
    expect(document.body.querySelectorAll('a[download]').length).toBe(0);

    // Replace with second image -> closes firstBitmap
    const file2 = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'second.png', {
      type: 'image/png',
    });
    Object.defineProperty(fileInput, 'files', { value: [file2], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      expect(firstBitmap.close).toHaveBeenCalledTimes(1);
    });

    // Unmount closes active secondBitmap
    render(null, root);
    expect(secondBitmap.close).toHaveBeenCalledTimes(1);
  });

  it('prevents stale async decode race conditions and fills white background for JPEG export', async () => {
    let resolveSlow!: (bmp: ImageBitmap) => void;
    const slowBitmap = makeMockBitmap(200, 200);
    const fastBitmap = makeMockBitmap(500, 500);

    const createBitmapMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<ImageBitmap>((r) => {
            resolveSlow = r;
          }),
      )
      .mockResolvedValueOnce(fastBitmap);
    vi.stubGlobal('createImageBitmap', createBitmapMock);

    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-url'),
      revokeObjectURL: vi.fn(),
    });

    const fillRectSpy = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      return {
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        fillRect: fillRectSpy,
        fillStyle: '',
      } as unknown as CanvasRenderingContext2D;
    });

    render(<App />, root);
    const fileInput = root.querySelector('#file-input') as HTMLInputElement;
    const pz = root.querySelector('pinch-zoom') as HTMLElement;
    const overlay = root.querySelector('crop-overlay') as HTMLElement;
    vi.spyOn(pz, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 600,
      height: 600,
      right: 600,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.spyOn(overlay, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 600,
      height: 600,
      right: 600,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    window.dispatchEvent(new Event('resize'));

    const fileSlow = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'slow.png', {
      type: 'image/png',
    });
    const fileFast = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'fast.png', {
      type: 'image/png',
    });

    Object.defineProperty(fileInput, 'files', { value: [fileSlow], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await Promise.resolve();

    Object.defineProperty(fileInput, 'files', { value: [fileFast], configurable: true });
    fileInput.dispatchEvent(new Event('change'));

    await vi.waitFor(() => {
      expect(root.textContent).toContain('Source: 500 × 500 px');
    });

    // Now the older slow decode completes — it must be closed and ignored!
    resolveSlow(slowBitmap);
    await Promise.resolve();
    await Promise.resolve();
    expect(slowBitmap.close).toHaveBeenCalledTimes(1);
    expect(root.textContent).toContain('Source: 500 × 500 px');

    // Keyboard zoom in / reset on stage + arrow nudging of crop frame
    const zoomTextBefore = root.querySelector('[aria-label="Zoom percentage"]')?.textContent;
    pz.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));
    await vi.waitFor(() => {
      expect(root.querySelector('[aria-label="Zoom percentage"]')?.textContent).not.toBe(
        zoomTextBefore,
      );
    });

    // Arrow nudge updates crop frame coordinates (1px and Shift+Arrow 10px)
    const overlayEl = root.querySelector('crop-overlay') as unknown as { offsetX: number; offsetY: number };
    const beforeFrameX = overlayEl.offsetX;
    const beforeFrameY = overlayEl.offsetY;
    pz.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    pz.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }));
    await vi.waitFor(() => {
      expect(root.textContent).toContain(`Frame: (${beforeFrameX + 1}, ${beforeFrameY + 10})`);
    });

    pz.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true }));
    await vi.waitFor(() => {
      expect(root.querySelector('[aria-label="Zoom percentage"]')?.textContent).toBe(
        zoomTextBefore,
      );
    });

    // Live estimated output byte size preview appears
    await vi.waitFor(() => {
      expect(root.querySelector('[aria-label="Estimated output size"]')?.textContent).toContain(
        'Est: ~16 B',
      );
    });

    // Copy to clipboard writes ClipboardItem
    const clipboardWrite = vi.fn().mockResolvedValue(undefined);
    class MockClipboardItem {
      items: Record<string, Blob>;
      constructor(items: Record<string, Blob>) {
        this.items = items;
      }
    }
    vi.stubGlobal('ClipboardItem', MockClipboardItem);
    Object.defineProperty(navigator, 'clipboard', {
      value: { write: clipboardWrite },
      configurable: true,
    });

    (root.querySelector('#copy') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(clipboardWrite).toHaveBeenCalledTimes(1);
    });

    // Select JPEG export format and verify fillRect white backdrop runs
    const formatSelect = root.querySelector('#format-select') as HTMLSelectElement;
    formatSelect.value = 'image/jpeg';
    formatSelect.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 20));

    let downloadedName = '';
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedName = this.download;
    });
    (root.querySelector('#crop') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    });
    expect(downloadedName).toBe('fast-cropped.jpg');
    expect(fillRectSpy).toHaveBeenCalledTimes(1);
  });

  it('detects AVIF canvas encoding support dynamically', () => {
    const toDataUrlSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockImplementation((type) =>
        type === 'image/avif' ? 'data:image/avif;base64,AAAA' : 'data:image/png;base64,AAAA',
      );

    expect(supportsCanvasMimeType('image/avif')).toBe(true);
    expect(getSupportedExportFormats()).toContain('image/avif');

    toDataUrlSpy.mockImplementation(() => 'data:image/png;base64,AAAA');
    expect(supportsCanvasMimeType('image/avif')).toBe(false);
    expect(getSupportedExportFormats()).not.toContain('image/avif');
  });
});
