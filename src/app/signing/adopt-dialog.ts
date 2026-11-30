import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { SignatureValue, initialsFrom } from './apply-logic';
import { SignatureView } from './signature-view';
import { SigningStore } from './signing-store';

type Tab = 'saved' | 'draw' | 'type' | 'upload';

const MAX_UPLOAD_BYTES = 1024 * 1024;

@Component({
  selector: 'app-adopt-dialog',
  imports: [SignatureView],
  templateUrl: './adopt-dialog.html',
  styleUrl: './adopt-dialog.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdoptDialog {
  protected readonly store = inject(SigningStore);

  private readonly dialogRef = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('pad');

  protected readonly state = this.store.dialog;
  protected readonly tab = signal<Tab>('draw');
  protected readonly typed = signal('');
  protected readonly uploaded = signal<string | null>(null);
  protected readonly uploadError = signal<string | null>(null);
  protected readonly hasInk = signal(false);
  protected readonly alsoInitials = signal(true);
  protected readonly keepOnFile = signal(false);

  private drawing = false;

  protected readonly kind = computed(() => this.state()?.kind ?? 'signature');

  /** The signature on file is offered inside the dialog in the enhanced experience. */
  protected readonly savedValue = computed<SignatureValue | null>(() =>
    this.store.enhanced() ? (this.store.saved()?.[this.kind()] ?? null) : null,
  );

  protected readonly tabs = computed<Tab[]>(() =>
    this.savedValue() ? ['saved', 'draw', 'type', 'upload'] : ['draw', 'type', 'upload'],
  );

  protected readonly value = computed<SignatureValue | null>(() => {
    switch (this.tab()) {
      case 'saved':
        return this.savedValue();
      case 'type': {
        const text = this.typed().trim();
        return text ? { method: 'type', text } : null;
      }
      case 'upload': {
        const image = this.uploaded();
        return image ? { method: 'upload', image } : null;
      }
      case 'draw':
        // The image is read from the canvas when the signer confirms.
        return this.hasInk() ? { method: 'draw' } : null;
    }
  });

  protected readonly scopeCount = computed(() => {
    const s = this.state();
    return s ? this.store.dialogScopeCount(s) : 0;
  });

  /** Sentence that states, before confirming, how far the signature will spread. */
  protected readonly scopeText = computed(() => {
    const s = this.state();
    if (!s) {
      return '';
    }
    const n = this.scopeCount();
    if (s.scope === 'override') {
      return this.store.t('scopeOverride');
    }
    if (n === 0) {
      return this.store.t('scopeAdoptOnly');
    }
    if (n > 1) {
      return this.store.t(s.kind === 'signature' ? 'scopeAllSignature' : 'scopeAllInitial', { n });
    }
    const others = Math.max(
      (s.kind === 'signature' ? this.store.signaturesLeft() : this.store.initialsLeft()) - 1,
      0,
    );
    return others > 0 ? this.store.t('scopeOneMore', { n: others }) : this.store.t('scopeOneLast');
  });

  protected readonly confirmLabel = computed(() => {
    if (!this.store.enhanced()) {
      return this.store.t('adopt');
    }
    const n = this.scopeCount();
    return n > 1
      ? this.store.t('adoptN', { n })
      : n === 1
        ? this.store.t('adoptOne')
        : this.store.t('adopt');
  });

  /** Initials suggested from the typed name (enhanced, signature dialog, none adopted yet). */
  protected readonly suggestedInitials = computed(() => {
    const s = this.state();
    if (
      !this.store.enhanced() ||
      !s ||
      s.kind !== 'signature' ||
      s.scope === 'override' ||
      this.tab() !== 'type' ||
      this.store.adopted().initial ||
      this.store.initialCount() === 0
    ) {
      return '';
    }
    return initialsFrom(this.typed());
  });

  constructor() {
    effect(() => {
      const s = this.state();
      const el = this.dialogRef().nativeElement;
      if (s && !el.open) {
        this.prepare();
        el.showModal();
      } else if (!s && el.open) {
        el.close();
      }
    });
  }

  private prepare(): void {
    const name = this.store.signerName();
    this.typed.set(this.kind() === 'signature' ? name : initialsFrom(name));
    this.uploaded.set(null);
    this.uploadError.set(null);
    this.hasInk.set(false);
    this.alsoInitials.set(true);
    this.keepOnFile.set(false);
    this.tab.set(this.tabs()[0]);
    queueMicrotask(() => this.clearPad());
  }

  protected tabLabel(tab: Tab): string {
    const key = { saved: 'tabSaved', draw: 'tabDraw', type: 'tabType', upload: 'tabUpload' }[tab];
    return this.store.t(key);
  }

  protected onTabKey(event: KeyboardEvent): void {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) {
      return;
    }
    event.preventDefault();
    const list = this.tabs();
    const rtl = this.store.lang() === 'ar';
    const current = list.indexOf(this.tab());
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = list.length - 1;
    else {
      const forward = (event.key === 'ArrowRight') !== rtl;
      next = (current + (forward ? 1 : -1) + list.length) % list.length;
    }
    this.tab.set(list[next]);
    const host = event.currentTarget as HTMLElement;
    queueMicrotask(() => host.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  }

  // ---- draw ---------------------------------------------------------------

  protected startStroke(event: PointerEvent): void {
    const canvas = this.canvasRef()?.nativeElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    const styles = getComputedStyle(canvas);
    ctx.strokeStyle = styles.getPropertyValue('--color-ink').trim();
    ctx.lineWidth = parseFloat(styles.getPropertyValue('--ink-width')) || 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const p = this.point(canvas, event);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    this.drawing = true;
  }

  protected moveStroke(event: PointerEvent): void {
    if (!this.drawing) {
      return;
    }
    const canvas = this.canvasRef()?.nativeElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      return;
    }
    const p = this.point(canvas, event);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    this.hasInk.set(true);
  }

  protected endStroke(): void {
    this.drawing = false;
  }

  protected clearPad(): void {
    const canvas = this.canvasRef()?.nativeElement;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    this.hasInk.set(false);
  }

  private point(canvas: HTMLCanvasElement, event: PointerEvent): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  // ---- upload -------------------------------------------------------------

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    this.uploaded.set(null);
    this.uploadError.set(null);
    if (!file) {
      return;
    }
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      this.uploadError.set(this.store.t('uploadNotImage'));
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      this.uploadError.set(this.store.t('uploadTooBig'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => this.uploaded.set(String(reader.result));
    reader.readAsDataURL(file);
  }

  // ---- confirm / cancel ---------------------------------------------------

  protected confirm(event?: Event): void {
    event?.preventDefault();
    let value = this.value();
    if (!value) {
      return;
    }
    if (this.tab() === 'draw') {
      const image = this.canvasRef()?.nativeElement.toDataURL('image/png');
      if (!image) {
        return;
      }
      value = { method: 'draw', image };
    }
    const initials = this.suggestedInitials();
    this.store.confirmAdopt(value, {
      alsoInitials:
        initials && this.alsoInitials() ? { method: 'type', text: initials } : undefined,
      keepOnFile: this.keepOnFile(),
    });
  }

  /** Native close (Escape, or the cancel button) clears the store state. */
  protected onClose(): void {
    if (this.state()) {
      this.store.dialog.set(null);
    }
  }

  protected cancel(): void {
    this.store.dialog.set(null);
  }
}
