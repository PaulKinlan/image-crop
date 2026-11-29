const enum Button {
  Left = 0,
}

export class Pointer {
  /** x offset from the top of the document */
  pageX: number;
  /** y offset from the top of the document */
  pageY: number;
  /** x offset from the top of the viewport */
  clientX: number;
  /** y offset from the top of the viewport */
  clientY: number;
  /** ID for this pointer */
  id = -1;

  constructor(nativePointer: Touch | PointerEvent | MouseEvent) {
    this.pageX = nativePointer.pageX;
    this.pageY = nativePointer.pageY;
    this.clientX = nativePointer.clientX;
    this.clientY = nativePointer.clientY;

    if (typeof Touch !== 'undefined' && nativePointer instanceof Touch) {
      this.id = nativePointer.identifier;
    } else if (isPointerEvent(nativePointer)) {
      this.id = nativePointer.pointerId;
    }
  }
}

const isPointerEvent = (event: unknown): event is PointerEvent =>
  typeof PointerEvent !== 'undefined' && event instanceof PointerEvent;

const noop = () => {};

export type InputEvent = TouchEvent | PointerEvent | MouseEvent;
type StartCallback = (pointer: Pointer, event: InputEvent) => boolean;
type MoveCallback = (previousPointers: Pointer[], event: InputEvent) => void;
type EndCallback = (pointer: Pointer, event: InputEvent) => void;

interface PointerTrackerCallbacks {
  start?: StartCallback;
  move?: MoveCallback;
  end?: EndCallback;
}

/**
 * Track mouse/touch/pointer interactions across an element with proper cancel cleanup.
 */
export class PointerTracker {
  readonly startPointers: Pointer[] = [];
  readonly currentPointers: Pointer[] = [];

  private _startCallback: StartCallback;
  private _moveCallback: MoveCallback;
  private _endCallback: EndCallback;
  private _usesPointerEvents: boolean;

  constructor(
    private _element: HTMLElement,
    callbacks: PointerTrackerCallbacks,
  ) {
    const { start = () => true, move = noop, end = noop } = callbacks;

    this._startCallback = start;
    this._moveCallback = move;
    this._endCallback = end;
    this._usesPointerEvents = typeof PointerEvent !== 'undefined';

    if (this._usesPointerEvents) {
      this._element.addEventListener('pointerdown', this._pointerStart);
    } else {
      this._element.addEventListener('mousedown', this._pointerStart);
      this._element.addEventListener('touchstart', this._touchStart);
      this._element.addEventListener('touchmove', this._move);
      this._element.addEventListener('touchend', this._touchEnd);
      this._element.addEventListener('touchcancel', this._touchEnd);
    }
  }

  destroy(): void {
    if (this._usesPointerEvents) {
      this._element.removeEventListener('pointerdown', this._pointerStart);
      this._element.removeEventListener('pointermove', this._move);
      this._element.removeEventListener('pointerup', this._pointerEnd);
      this._element.removeEventListener('pointercancel', this._pointerEnd);
      this._element.removeEventListener('lostpointercapture', this._pointerEnd);
    } else {
      this._element.removeEventListener('mousedown', this._pointerStart);
      this._element.removeEventListener('touchstart', this._touchStart);
      this._element.removeEventListener('touchmove', this._move);
      this._element.removeEventListener('touchend', this._touchEnd);
      this._element.removeEventListener('touchcancel', this._touchEnd);
      window.removeEventListener('mousemove', this._move);
      window.removeEventListener('mouseup', this._pointerEnd);
    }
    this.currentPointers.length = 0;
    this.startPointers.length = 0;
  }

  private _triggerPointerStart(pointer: Pointer, event: InputEvent): boolean {
    if (!this._startCallback(pointer, event)) return false;
    this.currentPointers.push(pointer);
    this.startPointers.push(pointer);
    return true;
  }

  private _pointerStart = (event: PointerEvent | MouseEvent): void => {
    if (event.button !== Button.Left) return;
    if (!this._triggerPointerStart(new Pointer(event), event)) return;

    if (isPointerEvent(event)) {
      try {
        this._element.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic or detached pointers may reject pointer capture.
      }
      this._element.addEventListener('pointermove', this._move);
      this._element.addEventListener('pointerup', this._pointerEnd);
      this._element.addEventListener('pointercancel', this._pointerEnd);
      this._element.addEventListener('lostpointercapture', this._pointerEnd);
    } else {
      window.addEventListener('mousemove', this._move);
      window.addEventListener('mouseup', this._pointerEnd);
    }
  };

  private _touchStart = (event: TouchEvent): void => {
    for (const touch of Array.from(event.changedTouches)) {
      this._triggerPointerStart(new Pointer(touch), event);
    }
  };

  private _move = (event: PointerEvent | MouseEvent | TouchEvent): void => {
    const previousPointers = this.currentPointers.slice();
    const changedPointers =
      'changedTouches' in event
        ? Array.from(event.changedTouches).map((t) => new Pointer(t))
        : [new Pointer(event)];

    let shouldCallback = false;

    for (const pointer of changedPointers) {
      const index = this.currentPointers.findIndex((p) => p.id === pointer.id);
      if (index === -1) continue;
      shouldCallback = true;
      this.currentPointers[index] = pointer;
    }

    if (!shouldCallback) return;

    this._moveCallback(previousPointers, event);
  };

  private _triggerPointerEnd(pointer: Pointer, event: InputEvent): boolean {
    const index = this.currentPointers.findIndex((p) => p.id === pointer.id);
    if (index === -1) return false;

    this.currentPointers.splice(index, 1);
    this.startPointers.splice(index, 1);

    this._endCallback(pointer, event);
    return true;
  }

  private _pointerEnd = (event: PointerEvent | MouseEvent): void => {
    if (!this._triggerPointerEnd(new Pointer(event), event)) return;

    if (isPointerEvent(event)) {
      if (this.currentPointers.length) return;
      this._element.removeEventListener('pointermove', this._move);
      this._element.removeEventListener('pointerup', this._pointerEnd);
      this._element.removeEventListener('pointercancel', this._pointerEnd);
      this._element.removeEventListener('lostpointercapture', this._pointerEnd);
    } else {
      window.removeEventListener('mousemove', this._move);
      window.removeEventListener('mouseup', this._pointerEnd);
    }
  };

  private _touchEnd = (event: TouchEvent): void => {
    for (const touch of Array.from(event.changedTouches)) {
      this._triggerPointerEnd(new Pointer(touch), event);
    }
  };
}
