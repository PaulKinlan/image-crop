import { clampTransform } from '../../../../lib/cropMath';
import { PointerTracker, type Pointer } from '../../../../lib/PointerTracker';
import './styles.css';

interface Point {
  clientX: number;
  clientY: number;
}

interface ApplyChangeOpts {
  panX?: number;
  panY?: number;
  scaleDiff?: number;
  originX?: number;
  originY?: number;
}

export interface SetTransformOpts {
  scale?: number;
  x?: number;
  y?: number;
  /**
   * Fire a 'change' event if values are different from current values
   */
  allowChangeEvent?: boolean;
}

function getDistance(a: Point, b?: Point): number {
  if (!b) return 0;
  return Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
}

function getMidpoint(a: Point, b?: Point): Point {
  if (!b) return a;
  return {
    clientX: (a.clientX + b.clientX) / 2,
    clientY: (a.clientY + b.clientY) / 2,
  };
}

export default class PinchZoom extends HTMLElement {
  private _positioningEl?: HTMLElement;
  private _x = 0;
  private _y = 0;
  private _scale = 1;
  private _minScale = 0.05;
  private _maxScale = 50;
  private _observer?: MutationObserver;
  private _pointerTracker?: PointerTracker;
  private _connected = false;

  constructor() {
    super();
  }

  connectedCallback(): void {
    if (this._connected) return;
    this._connected = true;

    this._observer = new MutationObserver(() => this._stageElChange());
    this._observer.observe(this, { childList: true });

    const pointerTracker = new PointerTracker(this, {
      start: (_pointer, event) => {
        if (pointerTracker.currentPointers.length === 2 || !this._positioningEl) return false;
        event.preventDefault();
        return true;
      },
      move: (previousPointers) => {
        this._onPointerMove(previousPointers, pointerTracker.currentPointers);
      },
    });
    this._pointerTracker = pointerTracker;

    this.addEventListener('wheel', this._onWheel, { passive: false });
    this._stageElChange();
  }

  disconnectedCallback(): void {
    this._connected = false;
    this._observer?.disconnect();
    this._observer = undefined;
    this._pointerTracker?.destroy();
    this._pointerTracker = undefined;
    this.removeEventListener('wheel', this._onWheel);
  }

  get x(): number {
    return this._x;
  }

  get y(): number {
    return this._y;
  }

  get scale(): number {
    return this._scale;
  }

  get minScale(): number {
    return this._minScale;
  }

  set minScale(value: number) {
    if (Number.isFinite(value) && value > 0) {
      this._minScale = value;
    }
  }

  get maxScale(): number {
    return this._maxScale;
  }

  set maxScale(value: number) {
    if (Number.isFinite(value) && value > 0) {
      this._maxScale = Math.max(this._minScale, value);
    }
  }

  getContentOffset(): { x: number; y: number } {
    if (!this._positioningEl) return { x: 0, y: 0 };
    return {
      x: this._positioningEl.offsetLeft,
      y: this._positioningEl.offsetTop,
    };
  }

  private _getContentSize(): { width: number; height: number } {
    if (!this._positioningEl) return { width: 0, height: 0 };
    const el = this._positioningEl;
    if (el instanceof HTMLCanvasElement) {
      return {
        width: el.offsetWidth || el.width,
        height: el.offsetHeight || el.height,
      };
    }
    const rect = el.getBoundingClientRect();
    return {
      width: el.offsetWidth || (this._scale > 0 ? rect.width / this._scale : 0),
      height: el.offsetHeight || (this._scale > 0 ? rect.height / this._scale : 0),
    };
  }

  /**
   * Update the stage with a given scale/x/y, clamped safely within bounds.
   */
  setTransform(opts: SetTransformOpts = {}): void {
    const {
      scale = this._scale,
      x = this._x,
      y = this._y,
      allowChangeEvent = false,
    } = opts;

    if (!this._positioningEl) {
      const clampedScale = Math.min(this._maxScale, Math.max(this._minScale, scale));
      this._updateTransform(clampedScale, x, y, allowChangeEvent);
      return;
    }

    const thisBounds = this.getBoundingClientRect();
    const contentSize = this._getContentSize();
    const contentOffset = this.getContentOffset();

    const clamped = clampTransform(
      { x, y, scale },
      {
        stageWidth: thisBounds.width || this.clientWidth,
        stageHeight: thisBounds.height || this.clientHeight,
        contentWidth: contentSize.width,
        contentHeight: contentSize.height,
        contentOffsetX: contentOffset.x,
        contentOffsetY: contentOffset.y,
        minScale: this._minScale,
        maxScale: this._maxScale,
      },
    );

    this._updateTransform(clamped.scale, clamped.x, clamped.y, allowChangeEvent);
  }

  zoomBy(scaleDiff: number, originX?: number, originY?: number): void {
    if (!Number.isFinite(scaleDiff) || scaleDiff <= 0) return;
    const rect = this.getBoundingClientRect();
    const width = rect.width || this.clientWidth;
    const height = rect.height || this.clientHeight;
    this._applyChange({
      scaleDiff,
      originX: originX ?? width / 2,
      originY: originY ?? height / 2,
    });
  }

  panBy(panX: number, panY: number): void {
    this._applyChange({ panX, panY });
  }

  private _updateTransform(
    scale: number,
    x: number,
    y: number,
    allowChangeEvent: boolean,
  ): void {
    if (scale === this._scale && x === this._x && y === this._y) return;

    this._x = x;
    this._y = y;
    this._scale = scale;

    this.style.setProperty('--x', `${this._x}px`);
    this.style.setProperty('--y', `${this._y}px`);
    this.style.setProperty('--scale', `${this._scale}`);

    if (allowChangeEvent) {
      this.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  private _stageElChange(): void {
    this._positioningEl = undefined;

    if (this.children.length === 0) {
      return;
    }

    const first = this.children[0];
    if (first instanceof HTMLElement) {
      this._positioningEl = first;
    }

    if (this.children.length > 1) {
      console.warn('<pinch-zoom> must not have more than one child.');
    }

    this.setTransform();
  }

  private _onWheel = (event: WheelEvent): void => {
    event.preventDefault();

    const thisRect = this.getBoundingClientRect();
    let { deltaY } = event;
    const { ctrlKey, deltaMode } = event;

    if (deltaMode === 1) {
      deltaY *= 15;
    } else if (deltaMode === 2) {
      deltaY *= 300;
    }

    const divisor = ctrlKey ? 100 : 300;
    const scaleDiff = Math.exp(-deltaY / divisor);

    this._applyChange({
      scaleDiff,
      originX: event.clientX - thisRect.left,
      originY: event.clientY - thisRect.top,
    });
  };

  private _onPointerMove(previousPointers: Pointer[], currentPointers: Pointer[]): void {
    const thisRect = this.getBoundingClientRect();

    const prevMidpoint = getMidpoint(previousPointers[0], previousPointers[1]);
    const newMidpoint = getMidpoint(currentPointers[0], currentPointers[1]);

    const originX = prevMidpoint.clientX - thisRect.left;
    const originY = prevMidpoint.clientY - thisRect.top;

    const prevDistance = getDistance(previousPointers[0], previousPointers[1]);
    const newDistance = getDistance(currentPointers[0], currentPointers[1]);
    const scaleDiff = prevDistance > 0 ? newDistance / prevDistance : 1;

    this._applyChange({
      originX,
      originY,
      scaleDiff,
      panX: newMidpoint.clientX - prevMidpoint.clientX,
      panY: newMidpoint.clientY - prevMidpoint.clientY,
    });
  }

  private _applyChange(opts: ApplyChangeOpts = {}): void {
    const { panX = 0, panY = 0, originX = 0, originY = 0, scaleDiff = 1 } = opts;

    const rawNextScale = this._scale * (Number.isFinite(scaleDiff) && scaleDiff > 0 ? scaleDiff : 1);
    const clampedScale = Math.min(this._maxScale, Math.max(this._minScale, rawNextScale));
    const effectiveScaleDiff = this._scale > 0 ? clampedScale / this._scale : 1;

    const nextX = originX - (originX - this._x) * effectiveScaleDiff + panX;
    const nextY = originY - (originY - this._y) * effectiveScaleDiff + panY;

    this.setTransform({
      scale: clampedScale,
      x: nextX,
      y: nextY,
      allowChangeEvent: true,
    });
  }
}

if (!customElements.get('pinch-zoom')) {
  customElements.define('pinch-zoom', PinchZoom);
}
