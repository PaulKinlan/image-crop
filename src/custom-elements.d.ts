import type { JSX as PreactJSX } from 'preact';
import type CropOverlay from './components/App/custom-els/CropOverlay';
import type { FileDrop, FileDropEvent, FileDropErrorEvent } from './components/App/custom-els/FileDrop';
import type PinchZoom from './components/App/custom-els/PinchZoom';

declare global {
  interface HTMLElementEventMap {
    filedrop: FileDropEvent;
    filedroperror: FileDropErrorEvent;
    cropresize: CustomEvent<{ width: number; height: number; offsetX: number; offsetY: number }>;
  }
}

declare module 'preact' {
  namespace JSX {
    interface IntrinsicElements {
      'file-drop': PreactJSX.HTMLAttributes<FileDrop> & {
        accept?: string;
        'global-paste'?: boolean;
        onfiledrop?: (event: FileDropEvent) => void;
        onfiledroperror?: (event: FileDropErrorEvent) => void;
      };
      'crop-overlay': PreactJSX.HTMLAttributes<CropOverlay> & {
        'aspect-ratio'?: string | number;
        oncropresize?: (
          event: CustomEvent<{ width: number; height: number; offsetX: number; offsetY: number }>,
        ) => void;
      };
      'pinch-zoom': PreactJSX.HTMLAttributes<PinchZoom> & {
        onchange?: (event: Event) => void;
      };
    }
  }
}
