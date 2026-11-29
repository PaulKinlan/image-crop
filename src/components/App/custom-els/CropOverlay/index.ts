import { computeCropBox, type Rect } from '../../../../lib/cropMath';
import './styles.css';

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
  private _aspectRatio = 1;
  private _resizeObserver?: ResizeObserver;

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

  get aspectRatio(): number {
    return this._aspectRatio;
  }

  set aspectRatio(value: number) {
    if (!Number.isFinite(value) || value <= 0 || value === this._aspectRatio) return;
    this._aspectRatio = value;
    this._updateSize();
  }

  attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null): void {
    if (name === 'aspect-ratio') {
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

  private _updateSize = (): void => {
    const rect = this.getBoundingClientRect();
    const containerWidth = rect.width || this.clientWidth || window.innerWidth;
    const containerHeight = rect.height || this.clientHeight || window.innerHeight;

    const prevW = this._width;
    const prevH = this._height;
    const prevX = this._offsetX;
    const prevY = this._offsetY;

    const box = computeCropBox(containerWidth, containerHeight, this._aspectRatio);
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

    if (prevW !== box.width || prevH !== box.height || prevX !== box.offsetX || prevY !== box.offsetY) {
      this.dispatchEvent(
        new CustomEvent('cropresize', {
          bubbles: true,
          detail: box,
        }),
      );
    }
  };

  connectedCallback(): void {
    this._updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(this._updateSize);
      this._resizeObserver.observe(this);
    }
    window.addEventListener('resize', this._updateSize);
  }

  disconnectedCallback(): void {
    this._resizeObserver?.disconnect();
    this._resizeObserver = undefined;
    window.removeEventListener('resize', this._updateSize);
  }
}

if (!customElements.get('crop-overlay')) {
  customElements.define('crop-overlay', CropOverlay);
}
