import { matchesAccept } from '../../../../lib/cropMath';
import { sniffMimeType } from '../../../../lib/util';
import './styles.css';

function extractFiles(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];

  const files: File[] = [];
  if (data.items && data.items.length > 0) {
    for (const item of Array.from(data.items)) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
  }
  if (files.length === 0 && data.files && data.files.length > 0) {
    files.push(...Array.from(data.files));
  }
  return files;
}

function hasPotentiallyMatchingDragItem(data: DataTransfer | null | undefined, accept: string): boolean {
  if (!data) return true;

  if (data.items && data.items.length > 0) {
    const items = Array.from(data.items);
    const fileItems = items.filter((item) => item.kind === 'file');
    if (fileItems.length === 0) return false;
    return fileItems.some((item) => !item.type || matchesAccept({ type: item.type }, accept));
  }

  if (data.files && data.files.length > 0) {
    return Array.from(data.files).some((file) => !file.type || matchesAccept(file, accept));
  }

  // Safari and some drag sources omit item metadata until drop.
  return true;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['file', 'button', 'submit', 'reset', 'checkbox', 'radio', 'range'].includes(target.type);
  }
  return false;
}

interface FileDropEventInit extends EventInit {
  action: FileDropAccept;
  file: File;
}

export type FileDropAccept = 'drop' | 'paste';

export class FileDropEvent extends Event {
  private _action: FileDropAccept;
  private _file: File;

  constructor(typeArg: string, eventInitDict: FileDropEventInit) {
    super(typeArg, eventInitDict);
    this._file = eventInitDict.file;
    this._action = eventInitDict.action;
  }

  get action(): FileDropAccept {
    return this._action;
  }

  get file(): File {
    return this._file;
  }
}

export class FileDropErrorEvent extends CustomEvent<{ message: string }> {
  constructor(message: string) {
    super('filedroperror', { detail: { message }, bubbles: true });
  }
}

export class FileDrop extends HTMLElement {
  private _dragEnterCount = 0;
  private _globalPasteConnected = false;

  constructor() {
    super();
    this.addEventListener('dragover', this._onDragOver);
    this.addEventListener('drop', this._onDrop);
    this.addEventListener('dragenter', this._onDragEnter);
    this.addEventListener('dragend', this._reset);
    this.addEventListener('dragleave', this._onDragLeave);
    this.addEventListener('paste', this._onLocalPaste);
  }

  get accept(): string {
    return this.getAttribute('accept') || '';
  }

  set accept(val: string) {
    this.setAttribute('accept', val);
  }

  connectedCallback(): void {
    window.addEventListener('blur', this._reset);
    if (!this._globalPasteConnected) {
      document.addEventListener('paste', this._onDocumentPaste);
      this._globalPasteConnected = true;
    }
  }

  disconnectedCallback(): void {
    window.removeEventListener('blur', this._reset);
    if (this._globalPasteConnected) {
      document.removeEventListener('paste', this._onDocumentPaste);
      this._globalPasteConnected = false;
    }
    this._reset();
  }

  private _onDragOver = (event: DragEvent): void => {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  };

  private _onDragEnter = (event: DragEvent): void => {
    this._dragEnterCount += 1;
    if (this._dragEnterCount > 1) return;

    const validDrop = hasPotentiallyMatchingDragItem(event.dataTransfer, this.accept);
    this.classList.toggle('drop-valid', validDrop);
    this.classList.toggle('drop-invalid', !validDrop);
  };

  private _onDragLeave = (): void => {
    this._dragEnterCount = Math.max(0, this._dragEnterCount - 1);
    if (this._dragEnterCount === 0) {
      this._reset();
    }
  };

  private _onDrop = (event: DragEvent): void => {
    event.preventDefault();
    this._reset();
    void this._handleTransfer(event.dataTransfer, 'drop');
  };

  private _onLocalPaste = (event: ClipboardEvent): void => {
    // Prevent double-handling when bubbling to document listener.
    event.stopPropagation();
    void this._handleTransfer(event.clipboardData, 'paste');
  };

  private _onDocumentPaste = (event: ClipboardEvent): void => {
    if (!this.hasAttribute('global-paste')) return;
    if (isEditableTarget(event.target)) return;
    if (event.target instanceof Node && this.contains(event.target)) return;
    void this._handleTransfer(event.clipboardData, 'paste');
  };

  private async _handleTransfer(
    data: DataTransfer | null | undefined,
    action: FileDropAccept,
  ): Promise<void> {
    const files = extractFiles(data);
    if (files.length === 0) {
      if (action === 'drop') {
        this.dispatchEvent(new FileDropErrorEvent('No file was found in the dropped item.'));
      }
      return;
    }

    let match = files.find((file) => matchesAccept(file, this.accept));

    if (!match) {
      for (const file of files) {
        if (!file.type) {
          const sniffedType = await sniffMimeType(file);
          if (sniffedType && matchesAccept({ name: file.name, type: sniffedType }, this.accept)) {
            match = file;
            break;
          }
        }
      }
    }

    if (!match) {
      this.dispatchEvent(
        new FileDropErrorEvent('Unsupported file type. Please provide an image file.'),
      );
      return;
    }

    this.dispatchEvent(new FileDropEvent('filedrop', { action, file: match }));
  }

  private _reset = (): void => {
    this._dragEnterCount = 0;
    this.classList.remove('drop-valid');
    this.classList.remove('drop-invalid');
  };
}

if (!customElements.get('file-drop')) {
  customElements.define('file-drop', FileDrop);
}
