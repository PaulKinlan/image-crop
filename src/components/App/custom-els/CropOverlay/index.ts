import {
  computeCropBox,
  constrainCropBoxToAspect,
  nudgeCropBox,
  resizeCropBox,
  type CropBox,
  type CropHandle,
  type Rect,
} from '../../../../lib/cropMath';
import './styles.css';

const RESIZE_HANDLES: readonly CropHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const MOVE_EDGES = ['top', 'right', 'bottom', 'left'] as const;

interface ActiveDrag {
  handle: CropHandle;
  startX: number;
  startY: number;
  startBox: CropBox;
}

/*
  Example Usage:
  <crop-overlay aspect-ratio="1"></crop-overlay>
*/
export default class CropOverlay extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['aspect-ratio'];
  }

  private _width = 0;
  private _height = 0;
  private _offsetX = 0;
  private _offsetY = 0;
  private _aspectRatio: number | null = 1;
  private _isCustom = false;
  private _resizeObserver?: ResizeObserver;
  private _frameEl?: HTMLDivElement;
  private _activeDrag?: ActiveDrag;

  get offsetX(): number {
    return this._offsetX;
  }

  get offsetY(): number {
    return this._offsetY;
  }

  get width(): number {
    return this._width;
  }

  get height(): number {
    return this._height;
  }

  get aspectRatio(): number | null {
    return this._aspectRatio;
  }

  set aspectRatio(value: number | null) {
    if (value !== null && (!Number.isFinite(value) || value <= 0)) return;
    if (value === this._aspectRatio) return;
    this._aspectRatio = value;
    this._updateSize();
  }

  get isCustom(): boolean {
    return this._isCustom;
  }

  attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null): void {
    if (name === 'aspect-ratio') {
      if (newValue === 'free') {
        this.aspectRatio = null;
        return;
      }
      const parsed = newValue ? Number(newValue) : 1;
      if (Number.isFinite(parsed) && parsed > 0) {
        this.aspectRatio = parsed;
      }
    }
  }

  getCropRect(): Rect {
    const rect = this.getBoundingClientRect();
    return {
      left: rect.left + this._offsetX,
      top: rect.top + this._offsetY,
      width: this._width,
      height: this._height,
    };
  }

  /**
   * Nudge the crop frame by (dx, dy) pixels within the stage bounds.
   */
  nudge(dx: number, dy: number): boolean {
    const { width: containerWidth, height: containerHeight } = this._getContainerSize();
    if (containerWidth <= 0 || containerHeight <= 0 || this._width <= 0 || this._height <= 0) {
      return false;
    }
    this._isCustom = true;
    const next = nudgeCropBox(
      {
        width: this._width,
        height: this._height,
        offsetX: this._offsetX,
        offsetY: this._offsetY,
      },
      dx,
      dy,
      containerWidth,
      containerHeight,
    );
    return this._applyBox(next, containerWidth, containerHeight);
  }

  /**
   * Reset any custom crop frame drag/nudge back to centered preset sizing.
   */
  resetBox(): void {
    this._isCustom = false;
    this._updateSize();
  }

  private _getContainerSize(): { width: number; height: number } {
    const rect = this.getBoundingClientRect();
    return {
      width: rect.width || this.clientWidth || window.innerWidth,
      height: rect.height || this.clientHeight || window.innerHeight,
    };
  }

  private _applyBox(box: CropBox, containerWidth: number, containerHeight: number): boolean {
    const prevW = this._width;
    const prevH = this._height;
    const prevX = this._offsetX;
    const prevY = this._offsetY;

    this._width = box.width;
    this._height = box.height;
    this._offsetX = box.offsetX;
    this._offsetY = box.offsetY;

    const borderRight = Math.max(0, Math.round(containerWidth - box.width - box.offsetX));
    const borderBottom = Math.max(0, Math.round(containerHeight - box.height - box.offsetY));

    this.style.borderLeftWidth = `${box.offsetX}px`;
    this.style.borderRightWidth = `${borderRight}px`;
    this.style.borderTopWidth = `${box.offsetY}px`;
    this.style.borderBottomWidth = `${borderBottom}px`;

    const changed =
      prevW !== box.width || prevH !== box.height || prevX !== box.offsetX || prevY !== box.offsetY;
    if (changed) {
      this.dispatchEvent(
        new CustomEvent('cropresize', {
          bubbles: true,
          detail: box,
        }),
      );
    }
    return changed;
  }

  private _updateSize = (): void => {
    const { width: containerWidth, height: containerHeight } = this._getContainerSize();

    let box: CropBox;
    if (this._isCustom && this._width > 0 && this._height > 0) {
      box = constrainCropBoxToAspect(
        {
          width: this._width,
          height: this._height,
          offsetX: this._offsetX,
          offsetY: this._offsetY,
        },
        this._aspectRatio,
        containerWidth,
        containerHeight,
      );
    } else if (this._aspectRatio === null && this._width > 0 && this._height > 0) {
      box = constrainCropBoxToAspect(
        {
          width: this._width,
          height: this._height,
          offsetX: this._offsetX,
          offsetY: this._offsetY,
        },
        null,
        containerWidth,
        containerHeight,
      );
    } else {
      box = computeCropBox(containerWidth, containerHeight, this._aspectRatio);
    }

    this._applyBox(box, containerWidth, containerHeight);
  };

  private _ensureFrameElement(): void {
    if (this._frameEl) return;

    const frame = document.createElement('div');
    frame.className = 'crop-frame';
    frame.tabIndex = 0;
    frame.setAttribute('role', 'region');
    frame.setAttribute(
      'aria-label',
      'Crop frame. Drag edges or corners to resize, drag border to move, or use arrow keys to nudge.',
    );

    const grid = document.createElement('div');
    grid.className = 'crop-grid';
    grid.setAttribute('aria-hidden', 'true');
    frame.appendChild(grid);

    for (const edge of MOVE_EDGES) {
      const moveBar = document.createElement('div');
      moveBar.className = `crop-move crop-move-${edge}`;
      moveBar.dataset.handle = 'move';
      moveBar.setAttribute('aria-hidden', 'true');
      frame.appendChild(moveBar);
    }

    for (const handle of RESIZE_HANDLES) {
      const knob = document.createElement('div');
      knob.className = `crop-handle crop-handle-${handle}`;
      knob.dataset.handle = handle;
      knob.setAttribute('aria-hidden', 'true');
      frame.appendChild(knob);
    }

    frame.addEventListener('pointerdown', this._onFramePointerDown);
    frame.addEventListener('keydown', this._onFrameKeyDown);

    this._frameEl = frame;
    this.appendChild(frame);
  }

  private _onFramePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    const handle = target?.dataset?.handle as CropHandle | undefined;
    if (!handle) return;

    event.preventDefault();
    event.stopPropagation();
    this._frameEl?.focus();

    this._activeDrag = {
      handle,
      startX: event.clientX,
      startY: event.clientY,
      startBox: {
        width: this._width,
        height: this._height,
        offsetX: this._offsetX,
        offsetY: this._offsetY,
      },
    };

    window.addEventListener('pointermove', this._onWindowPointerMove);
    window.addEventListener('pointerup', this._onWindowPointerUp);
    window.addEventListener('pointercancel', this._onWindowPointerUp);
  };

  private _onWindowPointerMove = (event: PointerEvent): void => {
    if (!this._activeDrag) return;
    const { width: containerWidth, height: containerHeight } = this._getContainerSize();
    const dx = event.clientX - this._activeDrag.startX;
    const dy = event.clientY - this._activeDrag.startY;

    this._isCustom = true;
    const next = resizeCropBox(
      this._activeDrag.startBox,
      this._activeDrag.handle,
      dx,
      dy,
      containerWidth,
      containerHeight,
      this._aspectRatio,
    );
    this._applyBox(next, containerWidth, containerHeight);
  };

  private _onWindowPointerUp = (): void => {
    this._activeDrag = undefined;
    window.removeEventListener('pointermove', this._onWindowPointerMove);
    window.removeEventListener('pointerup', this._onWindowPointerUp);
    window.removeEventListener('pointercancel', this._onWindowPointerUp);
  };

  private _onFrameKeyDown = (event: KeyboardEvent): void => {
    const step = event.shiftKey ? 10 : 1;
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        event.stopPropagation();
        this.nudge(-step, 0);
        break;
      case 'ArrowRight':
        event.preventDefault();
        event.stopPropagation();
        this.nudge(step, 0);
        break;
      case 'ArrowUp':
        event.preventDefault();
        event.stopPropagation();
        this.nudge(0, -step);
        break;
      case 'ArrowDown':
        event.preventDefault();
        event.stopPropagation();
        this.nudge(0, step);
        break;
      default:
        break;
    }
  };

  connectedCallback(): void {
    this._ensureFrameElement();
    this._updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(this._updateSize);
      this._resizeObserver.observe(this);
    }
    window.addEventListener('resize', this._updateSize);
  }

  disconnectedCallback(): void {
    this._onWindowPointerUp();
    this._resizeObserver?.disconnect();
    this._resizeObserver = undefined;
    window.removeEventListener('resize', this._updateSize);
  }
}

if (!customElements.get('crop-overlay')) {
  customElements.define('crop-overlay', CropOverlay);
}
