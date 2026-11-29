import { Component } from 'preact';
import {
  buildOutputFilename,
  computeCropRegion,
  computeFitTransform,
  resolveAspectRatio,
  type AspectPreset,
  type ExportFormat,
} from '../../lib/cropMath';
import {
  decodeImageFile,
  drawBitmapToCanvas,
  exportCanvasToBlob,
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

interface State {
  image?: ImageBitmap;
  fileName?: string;
  loaded: boolean;
  isExporting: boolean;
  error?: string;
  statusMessage: string;
  aspectPreset: AspectPreset;
  exportFormat: ExportFormat;
  zoomScale: number;
  outputDimensions?: CropDimensions;
}

export default class App extends Component<Props, State> {
  state: State = {
    loaded: false,
    isExporting: false,
    statusMessage: '',
    aspectPreset: '1:1',
    exportFormat: 'image/png',
    zoomScale: 1,
  };

  canvas?: HTMLCanvasElement;
  cropOverlay?: CropOverlay;
  pinchZoom?: PinchZoom;
  fileInput?: HTMLInputElement;

  private _loadToken = 0;

  componentDidUpdate(_prevProps: Props, prevState: State): void {
    const { image, aspectPreset } = this.state;

    if (image && prevState.image !== image) {
      if (this.canvas) {
        drawBitmapToCanvas(this.canvas, image);
      }
      this.fitImageToCrop(image);
      if (prevState.image && prevState.image !== image) {
        prevState.image.close();
      }
      return;
    }

    if (image && prevState.aspectPreset !== aspectPreset) {
      this.updateReadouts();
    }
  }

  componentWillUnmount(): void {
    this._loadToken += 1;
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

    this.setState((prev) => {
      if (
        prev.zoomScale === scale &&
        prev.outputDimensions?.width === outputWidth &&
        prev.outputDimensions?.height === outputHeight
      ) {
        return null;
      }
      return {
        zoomScale: scale,
        outputDimensions: { width: outputWidth, height: outputHeight },
      };
    });
  };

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
        requestAnimationFrame(() => this.updateReadouts());
      }
    });
  };

  onFormatChange = (event: Event): void => {
    const select = event.currentTarget as HTMLSelectElement;
    this.setState({ exportFormat: select.value as ExportFormat });
  };

  onTransformChange = (): void => {
    this.updateReadouts();
  };

  onCropResize = (): void => {
    if (this.state.image) {
      this.updateReadouts();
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
      this.fitImageToCrop(this.state.image);
    }
  };

  onStageKeyDown = (event: KeyboardEvent): void => {
    if (!this.state.loaded || !this.pinchZoom) return;
    const step = event.shiftKey ? 50 : 20;

    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        this.pinchZoom.panBy(-step, 0);
        break;
      case 'ArrowRight':
        event.preventDefault();
        this.pinchZoom.panBy(step, 0);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.pinchZoom.panBy(0, -step);
        break;
      case 'ArrowDown':
        event.preventDefault();
        this.pinchZoom.panBy(0, step);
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
    const { image, fileName, exportFormat, isExporting } = this.state;
    if (isExporting || !image || !this.pinchZoom || !this.cropOverlay) return;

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
      this.setState({ error: region.reason, statusMessage: region.reason });
      return;
    }

    this.setState({ isExporting: true, error: undefined });

    try {
      const outputCanvas = document.createElement('canvas');
      outputCanvas.width = region.outputWidth;
      outputCanvas.height = region.outputHeight;

      const ctx = outputCanvas.getContext('2d');
      if (!ctx) {
        throw new Error('Could not initialize export canvas.');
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

      const outputBlob = await exportCanvasToBlob(outputCanvas, exportFormat);
      const outputName = buildOutputFilename(fileName, exportFormat);
      triggerBlobDownload(outputBlob, outputName);

      this.setState({
        statusMessage: `Downloaded ${outputName} (${region.outputWidth} by ${region.outputHeight} pixels).`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to export cropped image.';
      this.setState({ error: message, statusMessage: message });
    } finally {
      this.setState({ isExporting: false });
    }
  };

  render(
    _props: Props,
    {
      loaded,
      isExporting,
      error,
      statusMessage,
      image,
      aspectPreset,
      exportFormat,
      zoomScale,
      outputDimensions,
    }: State,
  ) {
    const imageAttrs = image
      ? { width: image.width, height: image.height }
      : { width: 300, height: 200 };
    const aspectRatio = resolveAspectRatio(aspectPreset, image?.width, image?.height);

    return (
      <div class={style.app}>
        <header class={style.toolbar}>
          <div class={style.brand}>
            <h1 class={style.title}>Image Crop</h1>
          </div>

          <div class={style.actions}>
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
                <option value="1:1">1:1 Square</option>
                <option value="4:3">4:3</option>
                <option value="3:4">3:4</option>
                <option value="16:9">16:9</option>
                <option value="3:2">3:2</option>
                <option value="original">Original</option>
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
                <option value="image/png">PNG</option>
                <option value="image/jpeg">JPEG</option>
                <option value="image/webp">WebP</option>
              </select>
            </div>

            <button
              id="crop"
              type="button"
              class={style.primaryButton}
              onClick={this.onCropClicked}
              disabled={!loaded || isExporting}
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

        <main class={style.stage}>
          <file-drop
            class={style.dropzone}
            accept="image/*"
            global-paste
            onfiledrop={this.onFileDrop}
            onfiledroperror={this.onFileDropError}
          >
            <pinch-zoom
              ref={linkRef(this, 'pinchZoom')}
              onchange={this.onTransformChange}
              tabIndex={loaded ? 0 : -1}
              role={loaded ? 'region' : undefined}
              aria-label={
                loaded
                  ? 'Image crop canvas. Drag to pan, scroll or pinch to zoom, or use arrow keys, plus, minus, and zero.'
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
                    Supports PNG, JPEG, WebP, GIF, AVIF, and SVG. Cropping happens locally in your
                    browser.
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
          </file-drop>

          <crop-overlay
            ref={linkRef(this, 'cropOverlay')}
            aspect-ratio={aspectRatio}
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

          <div class={style.dimensions}>
            {loaded && image && outputDimensions
              ? `Source: ${image.width} × ${image.height} px · Crop: ${outputDimensions.width} × ${outputDimensions.height} px`
              : 'Ready — drag & drop, paste, or choose an image'}
          </div>
        </footer>

        <div aria-live="polite" class={style.visuallyHidden}>
          {statusMessage}
        </div>
      </div>
    );
  }
}
