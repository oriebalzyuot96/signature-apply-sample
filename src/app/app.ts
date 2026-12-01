import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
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
import { Lang } from './i18n';
import { AdoptDialog } from './signing/adopt-dialog';
import { SignatureView } from './signing/signature-view';
import { OffIdea, PAGE_COUNT, SigningStore, Theme, Variant } from './signing/signing-store';

interface PageView {
  n: number;
  title: string;
  paragraphs: string[];
  signatures: { id: string; caption: string }[];
  initialId: string;
}

const CLAUSE_POOL = 6;
/** Pause before the next field's dialog opens by itself (current UAT behaviour). */
const UAT_CHAIN_MS = 350;
/** Press-and-hold: wait this long, then sign one field per step. */
const HOLD_DELAY_MS = 450;
const HOLD_STEP_MS = 140;
/** Idea "read": a page is signed after it has been in view this long. */
const READ_DWELL_MS = 500;
/** Keyboard nudge for move / resize handles, in CSS pixels. */
const NUDGE = 8;
/** Idea "auto": one field per step until paused. */
const AUTO_STEP_MS = 220;

@Component({
  selector: 'app-root',
  imports: [AdoptDialog, NgTemplateOutlet, SignatureView],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly store = inject(SigningStore);
  private readonly document = inject(DOCUMENT);
  private readonly actionsRef = viewChild.required<ElementRef<HTMLDialogElement>>('actions');

  protected readonly pageCount = PAGE_COUNT;
  protected readonly lastFieldId = signal<string | undefined>(undefined);
  private dialogFieldId: string | null = null;
  private holdDelay?: ReturnType<typeof setTimeout>;
  private holdRepeat?: ReturnType<typeof setInterval>;
  private autoTimer?: ReturnType<typeof setInterval>;
  protected readonly autoRunning = signal(false);
  /** While dragging over the page strip: the value being painted. */
  private paintValue: boolean | null = null;

  protected readonly ideas: readonly { id: OffIdea; title: string; note: string }[] = [
    { id: 'press', title: 'ideaPress', note: 'ideaPressNote' },
    { id: 'page', title: 'ideaPage', note: 'ideaPageNote' },
    { id: 'auto', title: 'ideaAuto', note: 'ideaAutoNote' },
    { id: 'pick', title: 'ideaPick', note: 'ideaPickNote' },
    { id: 'check', title: 'ideaCheck', note: 'ideaCheckNote' },
    { id: 'grid', title: 'ideaGrid', note: 'ideaGridNote' },
    { id: 'tap', title: 'ideaTap', note: 'ideaTapNote' },
    { id: 'read', title: 'ideaRead', note: 'ideaReadNote' },
  ];
  protected readonly pageNumbers = Array.from({ length: PAGE_COUNT }, (_, i) => i + 1);

  protected readonly cases = [
    { key: 'caseSavedForce', saved: true, force: true },
    { key: 'caseSavedNoForce', saved: true, force: false },
    { key: 'caseEmptyForce', saved: false, force: true },
    { key: 'caseEmptyNoForce', saved: false, force: false },
  ] as const;

  /** Page skeleton: which fields sit on which page. Rebuilt only when the language changes. */
  protected readonly pages = computed<PageView[]>(() => {
    const t = (key: string, params?: Record<string, string | number>) => this.store.t(key, params);
    const byPage = new Map<number, { signatures: string[]; initial: string }>();
    for (const f of this.layout) {
      const entry = byPage.get(f.page) ?? { signatures: [], initial: '' };
      if (f.kind === 'signature') entry.signatures.push(f.id);
      else entry.initial = f.id;
      byPage.set(f.page, entry);
    }
    const pages: PageView[] = [];
    for (let n = 1; n <= PAGE_COUNT; n++) {
      const entry = byPage.get(n)!;
      const last = n === PAGE_COUNT;
      pages.push({
        n,
        title: n === 1 ? t('docTitle') : t('clauseTitle', { n: n - 1 }),
        paragraphs:
          n === 1
            ? [t('docIntro1'), t('docIntro2', { pages: PAGE_COUNT })]
            : [t(`clause${n % CLAUSE_POOL}`), t(`clause${(n + 3) % CLAUSE_POOL}`)],
        signatures: entry.signatures.map((id) => ({
          id,
          caption: last ? t('capAgreement') : t('capSection'),
        })),
        initialId: entry.initial,
      });
    }
    return pages;
  });

  /** Field positions never change during a session, so read them once. */
  private readonly layout = this.store.fields().map(({ id, kind, page }) => ({ id, kind, page }));

  protected readonly done = computed(() => this.store.total() - this.store.left());
  protected readonly percent = computed(() =>
    Math.round((this.done() / Math.max(this.store.total(), 1)) * 100),
  );

  protected readonly actionField = computed(() => {
    const id = this.store.actionsFor();
    return id ? this.store.field(id) : undefined;
  });

  constructor() {
    effect(() => {
      const lang = this.store.lang();
      const root = this.document.documentElement;
      root.lang = lang;
      root.dir = lang === 'ar' ? 'rtl' : 'ltr';
      this.document.title = this.store.t('appTitle');
    });
    effect(() => {
      this.document.documentElement.dataset['theme'] = this.store.theme();
    });
    effect(() => {
      const el = this.actionsRef().nativeElement;
      const open = !!this.store.actionsFor();
      if (open && !el.open) el.showModal();
      else if (!open && el.open) el.close();
    });
    effect(() => {
      // When the adopt dialog closes, put focus back on the field it was opened for.
      const state = this.store.dialog();
      if (state) {
        this.dialogFieldId = state.fieldId;
      } else if (this.dialogFieldId) {
        const id = this.dialogFieldId;
        this.dialogFieldId = null;
        setTimeout(() => {
          // Guided cycle: once the field is filled, go on to the next empty one.
          const filled = !!this.store.field(id)?.value;
          const moved = filled && this.store.autoAdvance() && this.store.focusNext(id);
          if (!moved) {
            this.focusField(id, 'nearest');
          }
          // Current UAT behaviour with force apply off: after a field is saved, the
          // dialog of the next empty field opens by itself, one field after another.
          if (
            filled &&
            !this.store.enhanced() &&
            !this.store.forceApply() &&
            this.store.autoAdvance()
          ) {
            const nextId = this.store.nextEmptyId(id);
            if (nextId) {
              setTimeout(() => this.store.activate(nextId), UAT_CHAIN_MS);
            }
          }
        });
      }
    });
    effect(() => {
      const request = this.store.scrollRequest();
      if (request) {
        queueMicrotask(() =>
          this.document
            .getElementById(`field-${request.id}`)
            ?.scrollIntoView({ block: 'center', behavior: 'instant' }),
        );
      }
    });
    effect(() => {
      const request = this.store.focusRequest();
      if (request) {
        queueMicrotask(() => this.focusField(request.id));
      }
    });
  }

  /** "Signature 3 of 200, page 3" for the guided dock. */
  protected dockLabel(): string {
    const f = this.store.current();
    if (!f) {
      return '';
    }
    return this.store.t('dockNext', {
      kind: this.store.t(f.kind === 'signature' ? 'fieldSignature' : 'fieldInitial'),
      n: this.store.ordinal(f.id),
      total: f.kind === 'signature' ? this.store.signatureCount() : this.store.initialCount(),
      page: f.page,
    });
  }

  protected dockAction(): string {
    const f = this.store.current();
    if (this.store.currentReady() || !f) {
      return this.store.t(this.store.offIdea() === 'page' ? 'signThisPage' : 'signAndNext');
    }
    return this.store.t(f.kind === 'signature' ? 'createSignature' : 'createInitials');
  }

  /** Pointer press: sign one field now, and keep signing one by one while it is held. */
  protected holdStart(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    this.holdEnd();
    this.store.beginRun();
    if (!this.store.signCurrent()) {
      this.holdEnd();
      return;
    }
    this.holdDelay = setTimeout(() => {
      this.holdRepeat = setInterval(() => {
        if (!this.store.signCurrent()) {
          this.holdEnd();
        }
      }, HOLD_STEP_MS);
    }, HOLD_DELAY_MS);
  }

  protected holdEnd(): void {
    clearTimeout(this.holdDelay);
    clearInterval(this.holdRepeat);
    this.holdDelay = undefined;
    this.holdRepeat = undefined;
    this.store.endRun();
  }

  /** Keyboard activation (Enter / Space) arrives as a click with no pointer detail. */
  protected dockClick(event: MouseEvent): void {
    if (event.detail === 0) {
      this.store.signCurrent();
    }
  }

  protected fieldLabel(id: string): string {
    const f = this.store.field(id);
    if (!f) {
      return '';
    }
    const kind = this.store.t(f.kind === 'signature' ? 'fieldSignature' : 'fieldInitial');
    const total = f.kind === 'signature' ? this.store.signatureCount() : this.store.initialCount();
    return this.store.t(f.value ? 'fieldAriaFilled' : 'fieldAriaEmpty', {
      kind,
      n: this.store.ordinal(id),
      total,
      page: f.page,
    });
  }

  protected activate(id: string): void {
    this.lastFieldId.set(id);
    this.store.activate(id);
  }

  // ---- move and resize handles ----------------------------------------------------

  private drag: {
    id: string;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    dx: number;
    dy: number;
    w: number;
    h: number;
    minDx: number;
    maxDx: number;
    minDy: number;
    maxDy: number;
  } | null = null;

  protected boxTransform(id: string): string | null {
    const box = this.store.boxes()[id];
    return box && (box.dx || box.dy) ? `translate(${box.dx}px, ${box.dy}px)` : null;
  }

  /** A typed signature grows and shrinks with the field. */
  protected signatureSize(id: string): string | null {
    const h = this.store.boxes()[id]?.h;
    return h ? `${Math.round(h * 0.4)}px` : null;
  }

  protected handleDown(event: PointerEvent, id: string, mode: 'move' | 'resize'): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.drag = this.dragStart(id, mode, event.clientX, event.clientY);
    this.store.beginBoxEdit();
  }

  protected handleMove(event: PointerEvent): void {
    const d = this.drag;
    if (!d) {
      return;
    }
    const moveX = event.clientX - d.startX;
    const moveY = event.clientY - d.startY;
    if (d.mode === 'move') {
      this.store.moveTo(
        d.id,
        Math.min(Math.max(d.dx + moveX, d.minDx), d.maxDx),
        Math.min(Math.max(d.dy + moveY, d.minDy), d.maxDy),
      );
    } else {
      // The resize handle sits on the inline-end corner, which is the left one in RTL.
      const rtl = this.store.lang() === 'ar';
      this.store.resizeTo(d.id, d.w + (rtl ? -moveX : moveX), d.h + moveY);
    }
  }

  protected handleUp(): void {
    const d = this.drag;
    if (d) {
      this.drag = null;
      this.store.endBoxEdit(d.id, d.mode);
    }
  }

  /** Arrow keys on a handle move or resize the field in small steps. */
  protected handleKey(event: KeyboardEvent, id: string, mode: 'move' | 'resize'): void {
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-NUDGE, 0],
      ArrowRight: [NUDGE, 0],
      ArrowUp: [0, -NUDGE],
      ArrowDown: [0, NUDGE],
    };
    const delta = step[event.key];
    if (!delta) {
      return;
    }
    event.preventDefault();
    const d = this.dragStart(id, mode, 0, 0);
    if (!d) {
      return;
    }
    this.store.beginBoxEdit();
    this.drag = d;
    this.handleMove({ clientX: delta[0], clientY: delta[1] } as PointerEvent);
    this.handleUp();
  }

  private dragStart(id: string, mode: 'move' | 'resize', startX: number, startY: number) {
    const el = this.document.getElementById(`field-${id}`);
    const page = el?.closest('.page');
    if (!el || !page) {
      return null;
    }
    const rect = el.getBoundingClientRect();
    const bounds = page.getBoundingClientRect();
    const box = this.store.box(id);
    return {
      id,
      mode,
      startX,
      startY,
      dx: box.dx,
      dy: box.dy,
      w: rect.width,
      h: rect.height,
      // A field can be moved anywhere on its own page, not off it.
      minDx: box.dx + (bounds.left - rect.left),
      maxDx: box.dx + (bounds.right - rect.right),
      minDy: box.dy + (bounds.top - rect.top),
      maxDy: box.dy + (bounds.bottom - rect.bottom),
    };
  }

  protected movableNote(): string {
    if (!this.store.enhanced()) {
      return this.store.t('movableNoteBaseline');
    }
    return this.store.t(this.store.forceApply() ? 'movableNoteForce' : 'movableNoteNoForce');
  }

  protected sizeAllCount(id: string): number {
    const f = this.store.field(id);
    return f?.kind === 'initial' ? this.store.initialCount() : this.store.signatureCount();
  }

  protected setIdea(idea: OffIdea): void {
    this.stopAuto();
    this.store.offIdea.set(idea);
    this.store.restart();
    this.scrollToPage(1);
  }

  /** Idea "auto": sign field after field until paused, nothing left, or a dialog is needed. */
  protected toggleAuto(): void {
    if (this.autoRunning()) {
      this.stopAuto();
      return;
    }
    this.store.beginRun();
    this.autoRunning.set(true);
    const step = () => {
      if (!this.store.signCurrent()) {
        this.stopAuto();
      }
    };
    step();
    if (this.autoRunning()) {
      this.autoTimer = setInterval(step, AUTO_STEP_MS);
    }
  }

  // ---- idea "read": sign pages as they are scrolled through --------------------------

  protected readonly readArmed = signal(false);
  private readObserver?: IntersectionObserver;
  private readonly readTimers = new Map<number, ReturnType<typeof setTimeout>>();

  protected toggleRead(): void {
    if (this.readArmed()) {
      this.stopRead();
      return;
    }
    if (!this.store.ensureAdopted()) {
      return;
    }
    this.store.beginRun();
    this.readArmed.set(true);
    this.readObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const page = Number(entry.target.id.replace('page-', ''));
          clearTimeout(this.readTimers.get(page));
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            this.readTimers.set(
              page,
              setTimeout(() => {
                this.store.signPages(new Set([page]));
                if (this.store.left() === 0) {
                  this.stopRead();
                }
              }, READ_DWELL_MS),
            );
          }
        }
      },
      { threshold: [0.6] },
    );
    this.document.querySelectorAll('.page').forEach((el) => this.readObserver?.observe(el));
  }

  protected stopRead(): void {
    this.readObserver?.disconnect();
    this.readObserver = undefined;
    this.readTimers.forEach((timer) => clearTimeout(timer));
    this.readTimers.clear();
    if (this.readArmed()) {
      this.readArmed.set(false);
    }
    this.store.endRun();
  }

  // ---- idea "tap": a click anywhere on the page signs it -----------------------------

  protected pageClick(event: MouseEvent, page: number): void {
    if (!this.store.guided() || !['tap', 'grid'].includes(this.store.offIdea())) {
      return;
    }
    // Fields and handles keep their own behaviour.
    if ((event.target as HTMLElement).closest('button')) {
      return;
    }
    this.store.signPages(new Set([page]));
  }

  // ---- idea "check": a tick box on each page signs it --------------------------------

  protected acceptPage(event: Event, page: number): void {
    const input = event.target as HTMLInputElement;
    if (!this.store.signPages(new Set([page]))) {
      // The dialog had to open first; the box is ticked once the page is really signed.
      input.checked = false;
    }
  }

  /** Ideas with no dock button: the signer acts on the pages themselves. */
  protected passiveIdea(): boolean {
    return ['tap', 'check', 'grid'].includes(this.store.offIdea());
  }

  /** Idea "grid": the document is shown as small cards, many per screen. */
  protected gridMode(): boolean {
    return this.store.enhanced() && !this.store.forceApply() && this.store.offIdea() === 'grid';
  }

  protected stopAuto(): void {
    if (this.readArmed()) {
      this.stopRead();
    }
    clearInterval(this.autoTimer);
    this.autoTimer = undefined;
    if (this.autoRunning()) {
      this.autoRunning.set(false);
    }
    this.store.endRun();
  }

  /** Page strip: a press toggles a page (Shift extends), dragging paints the same value. */
  protected chipDown(event: PointerEvent, page: number): void {
    if (event.button !== 0) {
      return;
    }
    this.paintValue = !this.store.pickedPages().has(page);
    this.store.pickPage(page, event.shiftKey, this.paintValue);
  }

  protected chipEnter(event: PointerEvent, page: number): void {
    if (event.buttons === 1 && this.paintValue !== null) {
      this.store.pickPage(page, false, this.paintValue);
    }
  }

  protected chipClick(event: MouseEvent, page: number): void {
    if (event.detail === 0) {
      this.store.pickPage(page, event.shiftKey);
    }
  }

  protected chipLabel(page: number): string {
    const left = this.store.leftByPage().get(page) ?? 0;
    return this.store.t(left ? 'chipLeft' : 'chipDone', { page, n: left });
  }

  protected pageDockLabel(): string {
    const f = this.store.current();
    return f
      ? this.store.t('dockNextPage', { page: f.page, n: this.store.leftByPage().get(f.page) ?? 0 })
      : '';
  }

  protected setCase(saved: boolean, force: boolean): void {
    this.stopAuto();
    this.store.setScenario({ hasSaved: saved, forceApply: force });
    this.scrollToPage(1);
  }

  protected setVariant(variant: Variant): void {
    this.stopAuto();
    this.store.setScenario({ variant });
    this.scrollToPage(1);
  }

  protected setLang(lang: Lang): void {
    this.store.lang.set(lang);
  }

  protected setTheme(theme: Theme): void {
    this.store.theme.set(theme);
  }

  protected restart(): void {
    this.stopAuto();
    this.store.restart();
    this.scrollToPage(1);
  }

  protected next(): void {
    this.store.focusNext(this.lastFieldId());
  }

  protected goToPage(event: Event, input: HTMLInputElement): void {
    event.preventDefault();
    const n = Math.min(Math.max(Math.trunc(Number(input.value)) || 1, 1), PAGE_COUNT);
    input.value = String(n);
    this.scrollToPage(n);
  }

  protected closeActions(): void {
    if (this.store.actionsFor()) {
      this.store.actionsFor.set(null);
    }
  }

  private scrollToPage(n: number): void {
    this.document.getElementById(`page-${n}`)?.scrollIntoView({ block: 'start' });
  }

  protected changeAllCount(id: string): number {
    const f = this.store.field(id);
    return f ? this.store.dialogScopeCount({ fieldId: id, kind: f.kind, scope: 'all' }) : 0;
  }

  private focusField(id: string, block: ScrollLogicalPosition = 'center'): void {
    const el = this.document.getElementById(`field-${id}`);
    if (el) {
      this.lastFieldId.set(id);
      el.scrollIntoView({ block });
      el.focus({ preventScroll: true });
    }
  }
}
