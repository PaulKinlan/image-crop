import { Component } from 'preact';
import {
  ASPECT_PRESET_OPTIONS,
  buildOutputFilename,
  computeCropRegion,
  computeFitTransform,
  formatByteSize,
  resolveAspectRatio,
  type AspectPreset,
  type CropRegionResult,
  type ExportFormat,
} from '../../lib/cropMath';
import {
  copyBlobToClipboard,
  decodeImageFile,
  drawBitmapToCanvas,
  exportCanvasToBlob,
  getSupportedExportFormats,
  linkRef,
  triggerBlobDownload,
} from '../../lib/util';
import type CropOverlay from './custom-els/CropOverlay';
import './custom-els/CropOverlay';
import { type FileDropErrorEvent, type FileDropEvent } from './custom-els/FileDrop';
import './custom-els/FileDrop';
import type PinchZoom from './custom-els/PinchZoom';
import './custom-els/PinchZoom';
import style from './style.module.scss';

type Props = Record<string, never>;

interface CropDimensions {
  width: number;
  height: number;
}

interface CropFrameOffset {
  x: number;
  y: number;
}

interface State {
  image?: ImageBitmap;
  fileName?: string;
  loaded: boolean;
  isExporting: boolean;
  isCopying: boolean;
  error?: string;
  statusMessage: string;
  aspectPreset: AspectPreset;
  exportFormat: ExportFormat;
  supportedFormats: ExportFormat[];
  zoomScale: number;
  outputDimensions?: CropDimensions;
  frameOffset?: CropFrameOffset;
  estimatedBytes?: number;
  isEstimating: boolean;
}

const FORMAT_LABELS: Record<ExportFormat, string> = {
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/jpeg': 'JPEG',
  'image/avif': 'AVIF',
};

export default class App extends Component<Props, State> {
  state: State = {
    loaded: false,
    isExporting: false,
    isCopying: false,
    statusMessage: '',
    aspectPreset: '1:1',
    exportFormat: 'image/png',
    supportedFormats: getSupportedExportFormats(),
    zoomScale: 1,
    isEstimating: false,
  };

  canvas?: HTMLCanvasElement;
  cropOverlay?: CropOverlay;
  pinchZoom?: PinchZoom;
  fileInput?: HTMLInputElement;

  private _loadToken = 0;
  private _estimateToken = 0;
  private _estimateTimer?: number;

  componentDidUpdate(_prevProps: Props, prevState: State): void {
    const { image, aspectPreset, exportFormat } = this.state;

    if (image && prevState.image !== image) {
      if (this.canvas) {
        drawBitmapToCanvas(this.canvas, image);
      }
      this.cropOverlay?.resetBox();
      this.fitImageToCrop(image);
      if (prevState.image && prevState.image !== image) {
        prevState.image.close();
      }
      return;
    }

    if (image && (prevState.aspectPreset !== aspectPreset || prevState.exportFormat !== exportFormat)) {
      this.updateReadouts();
      this.scheduleSizeEstimate();
    }
  }

  componentWillUnmount(): void {
    this._loadToken += 1;
    this._estimateToken += 1;
    if (this._estimateTimer !== undefined) {
      window.clearTimeout(this._estimateTimer);
      this._estimateTimer = undefined;
    }
    this.state.image?.close();
  }

  private fitImageToCrop(image: ImageBitmap): void {
    if (!this.pinchZoom || !this.cropOverlay) return;

    const cropBox = {
      width: this.cropOverlay.width,
      height: this.cropOverlay.height,
      offsetX: this.cropOverlay.offsetX,
      offsetY: this.cropOverlay.offsetY,
    };

    const fit = computeFitTransform(image.width, image.height, cropBox, 'cover');
    this.pinchZoom.minScale = Math.min(0.05, fit.scale * 0.25);
    this.pinchZoom.maxScale = Math.max(25, fit.scale * 25);
    this.pinchZoom.setTransform({
      x: fit.x,
      y: fit.y,
      scale: fit.scale,
      allowChangeEvent: false,
    });
    this.updateReadouts();
    this.scheduleSizeEstimate();
  }

  private updateReadouts = (): void => {
    const { image } = this.state;
    if (!image || !this.pinchZoom || !this.cropOverlay) return;

    const scale = this.pinchZoom.scale;
    const outputWidth =
      this.cropOverlay.width > 0 && scale > 0
        ? Math.max(1, Math.round(this.cropOverlay.width / scale))
        : image.width;
    const outputHeight =
      this.cropOverlay.height > 0 && scale > 0
        ? Math.max(1, Math.round(this.cropOverlay.height / scale))
        : image.height;
    const frameX = Math.round(this.cropOverlay.offsetX);
    const frameY = Math.round(this.cropOverlay.offsetY);

    this.setState((prev) => {
      if (
        prev.zoomScale === scale &&
        prev.outputDimensions?.width === outputWidth &&
        prev.outputDimensions?.height === outputHeight &&
        prev.frameOffset?.x === frameX &&
        prev.frameOffset?.y === frameY
      ) {
        return null;
      }
      return {
        zoomScale: scale,
        outputDimensions: { width: outputWidth, height: outputHeight },
        frameOffset: { x: frameX, y: frameY },
      };
    });
  };

  private renderExportCanvas():
    | { ok: true; canvas: HTMLCanvasElement; region: Extract<CropRegionResult, { valid: true }> }
    | { ok: false; reason: string } {
    const { image, exportFormat } = this.state;
    if (!image || !this.pinchZoom || !this.cropOverlay) {
      return { ok: false, reason: 'Load an image before exporting.' };
    }

    const stageRect = this.pinchZoom.getBoundingClientRect();
    const cropRect = this.cropOverlay.getCropRect();
    const contentOffset = this.pinchZoom.getContentOffset();

    const region = computeCropRegion({
      imageWidth: image.width,
      imageHeight: image.height,
      stageRect: {
        left: stageRect.left,
        top: stageRect.top,
        width: stageRect.width,
        height: stageRect.height,
      },
      cropRect,
      transform: {
        x: this.pinchZoom.x,
        y: this.pinchZoom.y,
        scale: this.pinchZoom.scale,
      },
      contentOffsetX: contentOffset.x,
      contentOffsetY: contentOffset.y,
    });

    if (!region.valid) {
      return { ok: false, reason: region.reason };
    }

    const outputCanvas = document.createElement('canvas');
    outputCanvas.width = region.outputWidth;
    outputCanvas.height = region.outputHeight;

    const ctx = outputCanvas.getContext('2d');
    if (!ctx) {
      return { ok: false, reason: 'Could not initialize export canvas.' };
    }

    if (exportFormat === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outputCanvas.width, outputCanvas.height);
    }

    ctx.drawImage(
      image,
      region.sx,
      region.sy,
      region.sw,
      region.sh,
      region.dx,
      region.dy,
      region.dw,
      region.dh,
    );

    return { ok: true, canvas: outputCanvas, region };
  }

  private scheduleSizeEstimate = (): void => {
    if (this._estimateTimer !== undefined) {
      window.clearTimeout(this._estimateTimer);
      this._estimateTimer = undefined;
    }

    if (!this.state.image || !this.pinchZoom || !this.cropOverlay) {
      return;
    }

    const token = ++this._estimateToken;
    this.setState({ isEstimating: true });

    this._estimateTimer = window.setTimeout(() => {
      this._estimateTimer = undefined;
      void this.runSizeEstimate(token);
    }, 140);
  };

  private async runSizeEstimate(token: number): Promise<void> {
    if (token !== this._estimateToken) return;
    const rendered = this.renderExportCanvas();
    if (!rendered.ok) {
      if (token === this._estimateToken) {
        this.setState({ estimatedBytes: undefined, isEstimating: false });
      }
      return;
    }

    try {
      const blob = await exportCanvasToBlob(rendered.canvas, this.state.exportFormat);
      if (token !== this._estimateToken) return;
      this.setState({ estimatedBytes: blob.size, isEstimating: false });
    } catch {
      if (token !== this._estimateToken) return;
      this.setState({ estimatedBytes: undefined, isEstimating: false });
    }
  }

  private async loadImageFile(file: File): Promise<void> {
    const token = ++this._loadToken;
    try {
      const bitmap = await decodeImageFile(file);
      if (token !== this._loadToken) {
        bitmap.close();
        return;
      }
      this.setState({
        image: bitmap,
        fileName: file.name,
        loaded: true,
        error: undefined,
        statusMessage: `Loaded ${file.name || 'image'} (${bitmap.width} by ${bitmap.height} pixels).`,
      });
    } catch (err) {
      if (token !== this._loadToken) return;
      const message = err instanceof Error ? err.message : 'Could not load image.';
      this.setState({
        error: message,
        statusMessage: message,
      });
    }
  }

  onOpenFileClick = (): void => {
    this.fileInput?.click();
  };

  onFileChange = async (event: Event): Promise<void> => {
    const fileInput = event.currentTarget as HTMLInputElement;
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    await this.loadImageFile(file);
  };

  onFileDrop = async (event: FileDropEvent): Promise<void> => {
    if (!event.file) return;
    await this.loadImageFile(event.file);
  };

  onFileDropError = (event: FileDropErrorEvent): void => {
    const message = event.detail?.message || 'Unsupported file dropped.';
    this.setState({
      error: message,
      statusMessage: message,
    });
  };

  onClearError = (): void => {
    this.setState({ error: undefined });
  };

  onAspectChange = (event: Event): void => {
    const select = event.currentTarget as HTMLSelectElement;
    const aspectPreset = select.value as AspectPreset;
    this.setState({ aspectPreset }, () => {
      if (this.state.image) {
        requestAnimationFrame(() => {
          this.updateReadouts();
          this.scheduleSizeEstimate();
        });
      }
    });
  };

  onFormatChange = (event: Event): void => {
    const select = event.currentTarget as HTMLSelectElement;
    this.setState({ exportFormat: select.value as ExportFormat });
  };

  onTransformChange = (): void => {
    this.updateReadouts();
    this.scheduleSizeEstimate();
  };

  onCropResize = (): void => {
    if (this.state.image) {
      this.updateReadouts();
      this.scheduleSizeEstimate();
    }
  };

  onZoomIn = (): void => {
    this.pinchZoom?.zoomBy(1.25);
  };

  onZoomOut = (): void => {
    this.pinchZoom?.zoomBy(1 / 1.25);
  };

  onResetView = (): void => {
    if (this.state.image) {
      this.cropOverlay?.resetBox();
      this.fitImageToCrop(this.state.image);
      this.setState({ statusMessage: 'Reset crop frame and image fit.' });
    }
  };

  onStageKeyDown = (event: KeyboardEvent): void => {
    if (!this.state.loaded || !this.pinchZoom) return;
    const nudgeStep = event.shiftKey ? 10 : 1;

    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        if (this.cropOverlay?.nudge(-nudgeStep, 0)) {
          this.setState({
            statusMessage: `Moved crop frame left ${nudgeStep} px to (${Math.round(this.cropOverlay.offsetX)}, ${Math.round(this.cropOverlay.offsetY)}).`,
          });
        }
        break;
      case 'ArrowRight':
        event.preventDefault();
        if (this.cropOverlay?.nudge(nudgeStep, 0)) {
          this.setState({
            statusMessage: `Moved crop frame right ${nudgeStep} px to (${Math.round(this.cropOverlay.offsetX)}, ${Math.round(this.cropOverlay.offsetY)}).`,
          });
        }
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (this.cropOverlay?.nudge(0, -nudgeStep)) {
          this.setState({
            statusMessage: `Moved crop frame up ${nudgeStep} px to (${Math.round(this.cropOverlay.offsetX)}, ${Math.round(this.cropOverlay.offsetY)}).`,
          });
        }
        break;
      case 'ArrowDown':
        event.preventDefault();
        if (this.cropOverlay?.nudge(0, nudgeStep)) {
          this.setState({
            statusMessage: `Moved crop frame down ${nudgeStep} px to (${Math.round(this.cropOverlay.offsetX)}, ${Math.round(this.cropOverlay.offsetY)}).`,
          });
        }
        break;
      case '+':
      case '=':
        event.preventDefault();
        this.onZoomIn();
        break;
      case '-':
      case '_':
        event.preventDefault();
        this.onZoomOut();
        break;
      case '0':
        event.preventDefault();
        this.onResetView();
        break;
      default:
        break;
    }
  };

  onCropClicked = async (): Promise<void> => {
    const { fileName, exportFormat, isExporting } = this.state;
    if (isExporting) return;

    const rendered = this.renderExportCanvas();
    if (!rendered.ok) {
      this.setState({ error: rendered.reason, statusMessage: rendered.reason });
      return;
    }

    this.setState({ isExporting: true, error: undefined });

    try {
      const outputBlob = await exportCanvasToBlob(rendered.canvas, exportFormat);
      const outputName = buildOutputFilename(fileName, exportFormat);
      triggerBlobDownload(outputBlob, outputName);

      this.setState({
        estimatedBytes: outputBlob.size,
        isEstimating: false,
        statusMessage: `Downloaded ${outputName} (${rendered.region.outputWidth} by ${rendered.region.outputHeight} pixels, ${formatByteSize(outputBlob.size)}).`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to export cropped image.';
      this.setState({ error: message, statusMessage: message });
    } finally {
      this.setState({ isExporting: false });
    }
  };

  onCopyClicked = async (): Promise<void> => {
    const { exportFormat, isCopying } = this.state;
    if (isCopying) return;

    const rendered = this.renderExportCanvas();
    if (!rendered.ok) {
      this.setState({ error: rendered.reason, statusMessage: rendered.reason });
      return;
    }

    this.setState({ isCopying: true, error: undefined });

    try {
      const outputBlob = await exportCanvasToBlob(rendered.canvas, exportFormat);
      const copiedMime = await copyBlobToClipboard(outputBlob, rendered.canvas);
      const label = FORMAT_LABELS[copiedMime as ExportFormat] ?? copiedMime;
      this.setState({
        estimatedBytes: outputBlob.size,
        isEstimating: false,
        statusMessage: `Copied cropped ${label} to clipboard (${rendered.region.outputWidth} by ${rendered.region.outputHeight} pixels).`,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to copy cropped image to clipboard.';
      this.setState({ error: message, statusMessage: message });
    } finally {
      this.setState({ isCopying: false });
    }
  };

  render(
    _props: Props,
    {
      loaded,
      isExporting,
      isCopying,
      error,
      statusMessage,
      image,
      aspectPreset,
      exportFormat,
      supportedFormats,
      zoomScale,
      outputDimensions,
      frameOffset,
      estimatedBytes,
      isEstimating,
    }: State,
  ) {
    const imageAttrs = image
      ? { width: image.width, height: image.height }
      : { width: 300, height: 200 };
    const resolvedRatio = resolveAspectRatio(aspectPreset, image?.width, image?.height);
    const aspectRatioAttr = resolvedRatio === null ? 'free' : resolvedRatio;

    const sizeReadout = loaded
      ? isEstimating && estimatedBytes === undefined
        ? 'Est: …'
        : estimatedBytes !== undefined
          ? `Est: ~${formatByteSize(estimatedBytes)}`
          : 'Est: —'
      : '';

    return (
      <file-drop
        class={style.dropzone}
        accept="image/*"
        global-paste
        onfiledrop={this.onFileDrop}
        onfiledroperror={this.onFileDropError}
      >
        <div class={style.app}>
          <header class={style.toolbar}>
            <div class={style.brand}>
              <h1 class={style.title}>Image Crop</h1>
            </div>

            <div class={style.actions} role="toolbar" aria-label="Crop and export controls">
              <input
                ref={linkRef(this, 'fileInput')}
                id="file-input"
                type="file"
                accept="image/*"
                onChange={this.onFileChange}
                hidden
                aria-hidden="true"
                tabIndex={-1}
              />
              <button type="button" class={style.button} onClick={this.onOpenFileClick}>
                {loaded ? 'Replace Image' : 'Open Image'}
              </button>

              <div class={style.controlGroup}>
                <label for="aspect-select" class={style.fieldLabel}>
                  Ratio
                </label>
                <select
                  id="aspect-select"
                  class={style.select}
                  aria-label="Crop aspect ratio"
                  value={aspectPreset}
                  onChange={this.onAspectChange}
                >
                  {ASPECT_PRESET_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div class={style.controlGroup}>
                <label for="format-select" class={style.fieldLabel}>
                  Format
                </label>
                <select
                  id="format-select"
                  class={style.select}
                  aria-label="Export image format"
                  value={exportFormat}
                  onChange={this.onFormatChange}
                >
                  {supportedFormats.map((format) => (
                    <option key={format} value={format}>
                      {FORMAT_LABELS[format]}
                    </option>
                  ))}
                </select>
              </div>

              <button
                id="copy"
                type="button"
                class={style.button}
                onClick={this.onCopyClicked}
                disabled={!loaded || isExporting || isCopying}
              >
                {isCopying ? 'Copying…' : 'Copy'}
              </button>

              <button
                id="crop"
                type="button"
                class={style.primaryButton}
                onClick={this.onCropClicked}
                disabled={!loaded || isExporting || isCopying}
              >
                {isExporting ? 'Exporting…' : 'Crop & Download'}
              </button>
            </div>
          </header>

          {error ? (
            <div role="alert" class={style.errorBanner}>
              <span>{error}</span>
              <button
                type="button"
                class={style.dismissButton}
                onClick={this.onClearError}
                aria-label="Dismiss error"
              >
                ×
              </button>
            </div>
          ) : (
            <div aria-hidden="true" />
          )}

          <main class={style.stage} aria-label="Darkroom crop workspace">
            <pinch-zoom
              ref={linkRef(this, 'pinchZoom')}
              onchange={this.onTransformChange}
              tabIndex={loaded ? 0 : -1}
              role={loaded ? 'region' : undefined}
              aria-label={
                loaded
                  ? 'Image crop canvas. Drag to pan, scroll or pinch to zoom, arrow keys to nudge crop frame 1px (Shift+Arrow for 10px), plus, minus, and zero.'
                  : undefined
              }
              onKeyDown={this.onStageKeyDown}
            >
              <canvas
                ref={linkRef(this, 'canvas')}
                width={imageAttrs.width}
                height={imageAttrs.height}
              />
            </pinch-zoom>

            {!loaded && (
              <div class={style.emptyState}>
                <div class={style.emptyCard}>
                  <h2 class={style.emptyTitle}>Drop, paste, or choose an image</h2>
                  <p class={style.emptyHint}>
                    Drop anywhere on the page or press Ctrl/⌘+V. Supports PNG, JPEG, WebP, GIF,
                    AVIF, and SVG locally in your browser.
                  </p>
                  <button
                    type="button"
                    class={style.primaryButton}
                    onClick={this.onOpenFileClick}
                  >
                    Choose an image
                  </button>
                </div>
              </div>
            )}

            <crop-overlay
              ref={linkRef(this, 'cropOverlay')}
              aspect-ratio={aspectRatioAttr}
              data-empty={loaded ? 'false' : 'true'}
              oncropresize={this.onCropResize}
            />
          </main>

          <footer class={style.statusBar}>
            <div class={style.zoomGroup}>
              <button
                type="button"
                class={style.iconButton}
                onClick={this.onZoomOut}
                disabled={!loaded}
                aria-label="Zoom out"
              >
                −
              </button>
              <span class={style.zoomValue} aria-label="Zoom percentage">
                {Math.round(zoomScale * 100)}%
              </span>
              <button
                type="button"
                class={style.iconButton}
                onClick={this.onZoomIn}
                disabled={!loaded}
                aria-label="Zoom in"
              >
                +
              </button>
              <button
                type="button"
                class={style.button}
                onClick={this.onResetView}
                disabled={!loaded}
              >
                Fit
              </button>
            </div>

            <div class={style.readoutGroup}>
              <div class={style.dimensions}>
                {loaded && image && outputDimensions
                  ? `Source: ${image.width} × ${image.height} px · Crop: ${outputDimensions.width} × ${outputDimensions.height} px${
                      frameOffset ? ` · Frame: (${frameOffset.x}, ${frameOffset.y})` : ''
                    }`
                  : 'Ready — drag & drop anywhere, paste (Ctrl/⌘+V), or choose an image'}
              </div>
              {sizeReadout && (
                <span class={style.sizeEstimate} aria-label="Estimated output size">
                  {sizeReadout}
                </span>
              )}
            </div>
          </footer>

          <div aria-live="polite" class={style.visuallyHidden}>
            {statusMessage}
          </div>
        </div>
      </file-drop>
    );
  }
}
