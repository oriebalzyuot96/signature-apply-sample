import { Injectable, computed, signal } from '@angular/core';
import { Lang, translate } from '../i18n';
import {
  ApplyResult,
  EMPTY_BOX,
  FieldBox,
  FieldBoxes,
  SizeLimits,
  clampSize,
  spreadSize,
  FieldKind,
  SignField,
  SignatureValue,
  applyAdopted,
  applyToKind,
  applyToPages,
  replaceFilled,
  clearField,
  countOfKind,
  fillPages,
  initialsFrom,
  nextEmpty,
  overrideField,
  remaining,
} from './apply-logic';

export type Variant = 'baseline' | 'enhanced';
export type Theme = 'light' | 'dark';
/**
 * Ideas for force apply off on a long document. None of them is "apply to all":
 * - press: one press signs one field, hold to keep going
 * - page : one press signs the fields of one page
 * - auto : the fields are signed one after another until the signer pauses
 * - pick : the signer picks pages on a page strip and signs the picked ones
 * - check: a tick box on each page ("I accept this page") signs that page
 * - grid : pages are shown small, many per screen, and a click signs a page
 * - tap  : a click anywhere on a page signs that page
 * - read : pages are signed as the signer scrolls through them
 */
export type OffIdea = 'press' | 'page' | 'auto' | 'pick' | 'check' | 'grid' | 'tap' | 'read';

export type Adopted = Record<FieldKind, SignatureValue | null>;

/** Why the adopt dialog is open, which decides how far the new value spreads. */
export type DialogScope =
  /** Follow the force-apply setting. */
  | 'default'
  /** This field only, whatever the setting (enhanced escape). */
  | 'override'
  /** Every field of the kind, whatever the setting (enhanced "change all"). */
  | 'all';

/**
 * Force apply off, enhanced: how far the signer chose to spread the signature.
 * - field : this field only (the signer goes on one by one)
 * - signed: every field where the signature is already placed (edit once, not 200 times)
 * - all   : every page
 * - pages : the pages the signer named
 */
export interface Spread {
  mode: 'field' | 'signed' | 'all' | 'pages';
  pages?: ReadonlySet<number>;
}

export interface DialogState {
  /** The field already had a signature: the dialog is changing it. */
  editing?: boolean;
  /** Open on the signature in use, to apply it to more pages without redrawing. */
  preset?: 'current';
  /** Field the signer stood on; null when opened from the saved-signature banner. */
  fieldId: string | null;
  kind: FieldKind;
  scope: DialogScope;
}

export interface Toast {
  text: string;
  canUndo: boolean;
  /** Offer "apply this size to all fields of the type" for this field (force apply on). */
  sizeAllFor?: string;
}

/** Size limits, in CSS pixels, for a field the signer resizes. */
export const SIZE_LIMITS: Record<FieldKind, SizeLimits> = {
  signature: { minW: 120, maxW: 420, minH: 44, maxH: 160 },
  initial: { minW: 64, maxW: 220, minH: 32, maxH: 110 },
};

interface Snapshot {
  boxes: FieldBoxes;
  fields: SignField[];
  adopted: Adopted;
  bannerDone: boolean;
}

export const PAGE_COUNT = 200;

type FieldSlot = Pick<SignField, 'id' | 'kind' | 'page'>;

/** Every page carries one signature field and one initials field. */
export function buildLayout(pageCount = PAGE_COUNT): FieldSlot[] {
  const slots: FieldSlot[] = [];
  for (let page = 1; page <= pageCount; page++) {
    slots.push({ id: `s${page}`, kind: 'signature', page });
    slots.push({ id: `i${page}`, kind: 'initial', page });
  }
  return slots;
}

const FIELD_LAYOUT: ReadonlyArray<FieldSlot> = buildLayout();

const ORDINALS = new Map<string, number>();
{
  const seen: Record<FieldKind, number> = { signature: 0, initial: 0 };
  for (const slot of FIELD_LAYOUT) {
    ORDINALS.set(slot.id, ++seen[slot.kind]);
  }
}

function emptyFields(): SignField[] {
  return FIELD_LAYOUT.map((f) => ({ ...f, value: null, override: false }));
}

@Injectable({ providedIn: 'root' })
export class SigningStore {
  // Scenario settings
  readonly lang = signal<Lang>('en');
  readonly theme = signal<Theme>('light');
  readonly forceApply = signal(true);
  readonly hasSaved = signal(false);
  readonly variant = signal<Variant>('enhanced');
  /** Sender setting: the signer may move and resize the fields. */
  readonly movable = signal(false);
  /** Signer's move / resize adjustments, by field id. */
  readonly boxes = signal<FieldBoxes>({});
  /** Which idea handles force apply off in the enhanced experience. */
  readonly offIdea = signal<OffIdea>('press');
  /** Pages picked on the page strip (idea "pick"). */
  readonly pickedPages = signal<ReadonlySet<number>>(new Set());
  private lastPicked: number | null = null;
  /** Guided cycle: after a fill, move to the next empty field. */
  readonly autoAdvance = signal(true);

  // Signing session
  readonly fields = signal<SignField[]>(emptyFields());
  readonly adopted = signal<Adopted>({ signature: null, initial: null });
  readonly dialog = signal<DialogState | null>(null);
  readonly actionsFor = signal<string | null>(null);
  readonly toast = signal<Toast | null>(null);
  readonly finished = signal(false);
  /** Bumped when focus should move to a field (value is the field id). */
  readonly focusRequest = signal<{ id: string } | null>(null);
  /** Bumped when a field should be brought into view without taking focus. */
  readonly scrollRequest = signal<{ id: string } | null>(null);
  /** Guided signing: id of the last field that was signed or skipped. */
  readonly cursor = signal<string | undefined>(undefined);

  /** A press-and-hold run is in progress: one snapshot and one message for the whole run. */
  private running = false;
  private runCount = 0;

  private readonly bannerDone = signal(false);
  private readonly keptOnFile = signal<Adopted | null>(null);
  private undoSnapshot: Snapshot | null = null;

  readonly enhanced = computed(() => this.variant() === 'enhanced');
  readonly signerName = computed(() => this.t('signerName'));

  /** The signature on file, when the scenario says the signer has one. */
  readonly saved = computed<Adopted | null>(() => {
    if (!this.hasSaved()) {
      return null;
    }
    const name = this.signerName();
    const kept = this.keptOnFile();
    return {
      signature: kept?.signature ?? { method: 'type', text: name },
      initial: kept?.initial ?? { method: 'type', text: initialsFrom(name) },
    };
  });

  readonly total = computed(() => this.fields().length);
  readonly left = computed(() => remaining(this.fields()));
  readonly signaturesLeft = computed(() => remaining(this.fields(), 'signature'));
  readonly initialsLeft = computed(() => remaining(this.fields(), 'initial'));
  readonly signatureCount = computed(() => countOfKind(this.fields(), 'signature'));
  readonly initialCount = computed(() => countOfKind(this.fields(), 'initial'));

  readonly showBanner = computed(
    () => this.enhanced() && !!this.saved() && !this.bannerDone() && !this.finished(),
  );

  /**
   * Guided signing is the enhanced answer to force apply off on a long document: no
   * "apply to all", every field still gets its own press, but the press never moves.
   */
  readonly guided = computed(
    () => this.enhanced() && !this.forceApply() && !this.finished() && this.left() > 0,
  );
  /** The field the guided dock will sign next. */
  readonly current = computed(() => nextEmpty(this.fields(), this.cursor()));
  /** True when the current field can be signed without opening the dialog. */
  readonly currentReady = computed(() => {
    const f = this.current();
    return !!f && !!this.adopted()[f.kind];
  });

  /** Empty fields per page, for "sign this page" and the page strip. */
  readonly leftByPage = computed(() => {
    const map = new Map<number, number>();
    for (const f of this.fields()) {
      if (!f.value) {
        map.set(f.page, (map.get(f.page) ?? 0) + 1);
      }
    }
    return map;
  });
  /** Empty fields on the picked pages. */
  readonly pickedFieldCount = computed(() => {
    let n = 0;
    for (const page of this.pickedPages()) {
      n += this.leftByPage().get(page) ?? 0;
    }
    return n;
  });

  readonly caseKey = computed(() => {
    const saved = this.hasSaved() ? 'Saved' : 'Empty';
    const force = this.forceApply() ? 'Force' : 'NoForce';
    return `case${saved}${force}`;
  });

  t(key: string, params?: Record<string, string | number>): string {
    return translate(this.lang(), key, params);
  }

  private readonly fieldMap = computed(() => new Map(this.fields().map((f) => [f.id, f])));

  field(id: string): SignField | undefined {
    return this.fieldMap().get(id);
  }

  /** 1-based position of a field among fields of its kind, for labels. */
  ordinal(id: string): number {
    return ORDINALS.get(id) ?? 0;
  }

  // ---- scenario -----------------------------------------------------------

  setScenario(change: { forceApply?: boolean; hasSaved?: boolean; variant?: Variant }): void {
    if (change.forceApply !== undefined) this.forceApply.set(change.forceApply);
    if (change.hasSaved !== undefined) {
      this.hasSaved.set(change.hasSaved);
      if (!change.hasSaved) this.keptOnFile.set(null);
    }
    if (change.variant !== undefined) this.variant.set(change.variant);
    this.restart();
  }

  restart(): void {
    this.fields.set(emptyFields());
    this.adopted.set({ signature: null, initial: null });
    this.dialog.set(null);
    this.actionsFor.set(null);
    this.toast.set(null);
    this.finished.set(false);
    this.bannerDone.set(false);
    this.undoSnapshot = null;
    this.cursor.set(undefined);
    this.running = false;
    this.runCount = 0;
    this.pickedPages.set(new Set());
    this.lastPicked = null;
    this.boxes.set({});
  }

  // ---- signing flow -------------------------------------------------------

  /** The signer clicked (or pressed Enter on) a field. */
  activate(id: string): void {
    const f = this.field(id);
    if (!f || this.finished()) {
      return;
    }
    if (!this.enhanced()) {
      // Current UAT behaviour: the signature dialog opens for every field, with the
      // saved signature shown first. Nothing is placed without confirming in the dialog.
      this.dialog.set({
        fieldId: id,
        kind: f.kind,
        scope: 'default',
        editing: !!f.value,
        preset: 'current',
      });
      return;
    }
    if (f.value) {
      if (this.enhanced()) {
        this.actionsFor.set(id);
      } else {
        // Reference-like: a filled field reopens the wizard to edit.
        this.dialog.set({ fieldId: id, kind: f.kind, scope: 'default' });
      }
      return;
    }

    const already = this.adopted()[f.kind];
    if (already) {
      // Reuse without drawing again. With force apply on, any other field of the
      // kind that is still empty is filled too; filled fields are left alone.
      this.commit(
        applyAdopted(this.fields(), id, already, {
          forceApply: this.forceApply(),
          onlyEmpty: true,
        }),
      );
      this.advanceFrom(id);
      return;
    }

    const onFile = this.saved()?.[f.kind];
    if (onFile && !this.enhanced()) {
      // Reference-like: the profile signature is applied directly.
      this.setAdopted(f.kind, onFile);
      this.commit(applyAdopted(this.fields(), id, onFile, { forceApply: this.forceApply() }));
      this.advanceFrom(id);
      return;
    }

    // First time (or enhanced with a signature on file: offer it inside the dialog).
    this.dialog.set({ fieldId: id, kind: f.kind, scope: 'default' });
  }

  /** How many fields the open dialog will fill once confirmed. */
  dialogScopeCount(state: DialogState, spread?: Spread): number {
    if (state.scope === 'override') {
      return 1;
    }
    const ofKind = this.fields().filter((f) => f.kind === state.kind);
    const kept = (f: SignField) => f.id !== state.fieldId && this.enhanced() && f.override;
    const mode = state.scope === 'all' || this.forceApply() ? 'all' : (spread?.mode ?? 'field');
    switch (mode) {
      case 'all':
        return ofKind.filter((f) => !kept(f)).length;
      case 'signed':
        return ofKind.filter((f) => f.id === state.fieldId || (!!f.value && !kept(f))).length;
      case 'pages':
        return ofKind.filter((f) => !!spread?.pages?.has(f.page)).length;
      default:
        return state.fieldId ? 1 : 0;
    }
  }

  confirmAdopt(
    value: SignatureValue,
    extras: {
      alsoInitials?: SignatureValue;
      keepOnFile?: boolean;
      spread?: Spread;
      /** Apply the initials already in use with the same spread (apply-to-pages dialog). */
      withInitials?: boolean;
    } = {},
  ): void {
    const state = this.dialog();
    if (!state) {
      return;
    }
    this.takeSnapshot();
    this.dialog.set(null);
    this.bannerDone.set(true);

    const spread: Spread =
      state.scope === 'all' || this.forceApply()
        ? { mode: 'all' }
        : (extras.spread ?? { mode: 'field' });
    const keepOverrides = this.enhanced();

    /** Spread a value of one kind the way the signer chose. */
    const place = (fields: SignField[], kind: FieldKind, v: SignatureValue): ApplyResult => {
      const target = kind === state.kind ? state.fieldId : null;
      switch (spread.mode) {
        case 'all':
          return target
            ? applyAdopted(fields, target, v, { forceApply: true, respectOverrides: keepOverrides })
            : applyToKind(fields, kind, v, keepOverrides);
        case 'signed':
          return replaceFilled(fields, kind, v, keepOverrides, target ?? undefined);
        case 'pages':
          return applyToPages(fields, kind, spread.pages ?? new Set(), v);
        default:
          return target
            ? applyAdopted(fields, target, v, { forceApply: false })
            : { fields, filledIds: [] };
      }
    };

    let result: ApplyResult;
    const hereOnly =
      state.scope === 'override' ||
      (this.enhanced() && spread.mode === 'field' && !!state.editing && !!state.fieldId);
    if (hereOnly && state.fieldId) {
      // A different signature for this field only; the one in use stays in use.
      result = overrideField(this.fields(), state.fieldId, value);
    } else {
      this.setAdopted(state.kind, value);
      result = place(this.fields(), state.kind, value);
    }

    const initials =
      extras.alsoInitials && !this.adopted().initial
        ? extras.alsoInitials
        : extras.withInitials
          ? this.adopted().initial
          : null;
    if (initials && state.kind === 'signature' && !hereOnly) {
      this.setAdopted('initial', initials);
      if (spread.mode !== 'field') {
        // One dialog, same reach: the initials go where the signature goes.
        const more = place(result.fields, 'initial', initials);
        result = { fields: more.fields, filledIds: [...result.filledIds, ...more.filledIds] };
      }
    }
    if (extras.keepOnFile) {
      const current = this.keptOnFile() ?? { signature: null, initial: null };
      this.keptOnFile.set({ ...current, [state.kind]: value });
      this.hasSaved.set(true);
    }
    this.commit(result, false);
    if (state.editing && this.enhanced() && result.filledIds.length > 0) {
      this.toast.set({
        text: this.t('toastChanged', { n: result.filledIds.length }),
        canUndo: true,
      });
    }
  }

  /** Enhanced banner: use the signature and initials on file. */
  useSaved(): void {
    const onFile = this.saved();
    if (!onFile?.signature || !onFile.initial) {
      return;
    }
    this.takeSnapshot();
    this.bannerDone.set(true);
    this.adopted.set({ ...onFile });
    if (this.forceApply()) {
      const first = applyToKind(this.fields(), 'signature', onFile.signature, true);
      const second = applyToKind(first.fields, 'initial', onFile.initial, true);
      this.commit(
        { fields: second.fields, filledIds: [...first.filledIds, ...second.filledIds] },
        false,
      );
    } else {
      this.toast.set({ text: this.t('bannerInUse'), canUndo: true });
      this.focusNext();
    }
  }

  changeSaved(): void {
    this.dialog.set({ fieldId: null, kind: 'signature', scope: 'default' });
  }

  // ---- per-field actions (enhanced) ---------------------------------------

  /** Force apply off: change the signature from a field, with the reach chosen in the dialog. */
  changeSignature(id: string | null, kind: FieldKind = 'signature'): void {
    const f = id ? this.field(id) : undefined;
    this.actionsFor.set(null);
    this.dialog.set({ fieldId: id, kind: f?.kind ?? kind, scope: 'default', editing: true });
  }

  /** Force apply off: apply the signature in use to all pages or to chosen pages. */
  applyToMore(): void {
    const kind: FieldKind = this.adopted().signature ? 'signature' : 'initial';
    if (this.adopted()[kind]) {
      this.dialog.set({ fieldId: null, kind, scope: 'default', preset: 'current' });
    }
  }

  changeHereOnly(id: string): void {
    const f = this.field(id);
    this.actionsFor.set(null);
    if (f) this.dialog.set({ fieldId: id, kind: f.kind, scope: 'override' });
  }

  changeAll(id: string): void {
    const f = this.field(id);
    this.actionsFor.set(null);
    if (f) this.dialog.set({ fieldId: id, kind: f.kind, scope: 'all' });
  }

  removeFrom(id: string): void {
    this.takeSnapshot();
    this.actionsFor.set(null);
    this.fields.set(clearField(this.fields(), id));
    this.toast.set({ text: this.t('toastRemoved'), canUndo: true });
  }

  undo(): void {
    const snap = this.undoSnapshot;
    if (!snap) {
      return;
    }
    this.fields.set(snap.fields);
    this.adopted.set(snap.adopted);
    this.bannerDone.set(snap.bannerDone);
    this.boxes.set(snap.boxes);
    this.undoSnapshot = null;
    this.cursor.set(undefined);
    this.toast.set({ text: this.t('toastUndone'), canUndo: false });
  }

  dismissToast(): void {
    this.toast.set(null);
  }

  // ---- move and resize (when the sender allows it) -------------------------------

  box(id: string): FieldBox {
    return this.boxes()[id] ?? EMPTY_BOX;
  }

  /** Call once before a drag or a keyboard nudge, so the change can be undone. */
  beginBoxEdit(): void {
    this.takeSnapshot();
  }

  moveTo(id: string, dx: number, dy: number): void {
    this.boxes.update((b) => ({ ...b, [id]: { ...(b[id] ?? EMPTY_BOX), dx, dy } }));
  }

  resizeTo(id: string, w: number, h: number): void {
    const f = this.field(id);
    if (!f) {
      return;
    }
    const size = clampSize(w, h, SIZE_LIMITS[f.kind]);
    this.boxes.update((b) => ({ ...b, [id]: { ...(b[id] ?? EMPTY_BOX), ...size } }));
  }

  /**
   * The drag ended. A move is always a one-field change. After a resize with force apply
   * on, the enhanced experience offers the new size to every field of the type; the
   * reference-like experience changes this field only and says nothing.
   */
  endBoxEdit(id: string, mode: 'move' | 'resize'): void {
    const f = this.field(id);
    if (!f || !this.enhanced()) {
      this.undoSnapshot = null;
      return;
    }
    const others = (f.kind === 'signature' ? this.signatureCount() : this.initialCount()) - 1;
    const offerAll = mode === 'resize' && this.forceApply() && others > 0;
    this.toast.set({
      text: this.t(
        mode === 'move' ? 'toastMoved' : offerAll ? 'toastResizedOffer' : 'toastResized',
      ),
      canUndo: true,
      sizeAllFor: offerAll ? id : undefined,
    });
  }

  /** Force apply on, enhanced: copy this field's size to every field of the type. */
  applySizeToAll(id: string): void {
    const snapshot = this.undoSnapshot;
    const result = spreadSize(this.boxes(), this.fields(), id);
    this.boxes.set(result.boxes);
    // Keep the snapshot taken before the resize, so one Undo reverts resize and spread.
    this.undoSnapshot = snapshot;
    this.toast.set({
      text: this.t('toastSizeAll', { n: result.changedIds.length + 1 }),
      canUndo: !!snapshot,
    });
  }

  resetBox(id: string): void {
    this.takeSnapshot();
    this.actionsFor.set(null);
    this.boxes.update((b) => {
      const { [id]: _removed, ...rest } = b;
      return rest;
    });
    this.toast.set({ text: this.t('toastBoxReset'), canUndo: true });
  }

  // ---- guided signing (enhanced, force apply off) ---------------------------

  /**
   * Sign the current field and bring the next one into view. Exactly one field per call.
   * Returns true when another field can be signed straight away.
   */
  signCurrent(): boolean {
    const f = this.current();
    if (!f || this.finished()) {
      return false;
    }
    const idea = this.offIdea();
    if (idea === 'press' || idea === 'auto') {
      // The unit is one field.
      const value = this.adopted()[f.kind];
      if (!value) {
        // Nothing adopted for this type yet: the dialog has to come first.
        this.endRun();
        this.activate(f.id);
        return false;
      }
      this.commit(applyAdopted(this.fields(), f.id, value, { forceApply: false }), !this.running);
      this.cursor.set(f.id);
      if (this.running) {
        this.runCount++;
      }
    } else {
      // The unit is the page: every empty field on it is signed together.
      const pages = new Set([f.page]);
      if (!this.signPages(pages)) {
        return false;
      }
    }
    return this.showCurrent() && this.currentReady();
  }

  // ---- idea "pick": choose pages on the strip, then sign them --------------------

  /** Pick or unpick a page. With `range`, everything since the last picked page follows. */
  pickPage(page: number, range = false, value?: boolean): void {
    const picked = new Set(this.pickedPages());
    const on = value ?? !picked.has(page);
    const from = range && this.lastPicked !== null ? this.lastPicked : page;
    for (let n = Math.min(from, page); n <= Math.max(from, page); n++) {
      if (on && this.leftByPage().has(n)) {
        picked.add(n);
      } else if (!on) {
        picked.delete(n);
      }
    }
    this.lastPicked = page;
    this.pickedPages.set(picked);
  }

  clearPicked(): void {
    this.pickedPages.set(new Set());
    this.lastPicked = null;
  }

  /**
   * Sign the empty fields on the given pages. Returns false when nothing was signed
   * (nothing to sign, or the dialog had to open first).
   */
  signPages(pages: ReadonlySet<number>): boolean {
    const targets = this.fields().filter((f) => pages.has(f.page) && !f.value);
    if (!targets.length || this.finished()) {
      return false;
    }
    const missing = targets.find((f) => !this.adopted()[f.kind]);
    if (missing) {
      this.endRun();
      this.activate(missing.id);
      return false;
    }
    const result = fillPages(this.fields(), pages, this.adopted());
    this.commit(result, !this.running);
    this.cursor.set(result.filledIds[result.filledIds.length - 1]);
    if (this.running) {
      this.runCount += result.filledIds.length;
    }
    return true;
  }

  /** True when a signature and initials exist for every type that still has empty fields. */
  ensureAdopted(): boolean {
    const missing = this.fields().find((f) => !f.value && !this.adopted()[f.kind]);
    if (missing) {
      this.activate(missing.id);
    }
    return !missing;
  }

  signPicked(): void {
    if (this.signPages(this.pickedPages())) {
      this.clearPicked();
      this.showCurrent();
    }
  }

  skipCurrent(): void {
    const f = this.current();
    if (f) {
      this.cursor.set(f.id);
      this.showCurrent();
    }
  }

  /** Start of a press-and-hold run: the whole run is undone as one step. */
  beginRun(): void {
    if (!this.running) {
      this.takeSnapshot();
      this.running = true;
      this.runCount = 0;
    }
  }

  endRun(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    const n = this.runCount;
    this.runCount = 0;
    if (n > 0) {
      this.toast.set({ text: this.fillMessage(n), canUndo: true });
    }
  }

  private showCurrent(): boolean {
    const next = this.current();
    if (next) {
      this.scrollRequest.set({ id: next.id });
    }
    return !!next;
  }

  /** Id of the next empty field after `fromId`, if any. */
  nextEmptyId(fromId?: string): string | null {
    return nextEmpty(this.fields(), fromId)?.id ?? null;
  }

  /** Move focus to the next empty field. Returns false when nothing is left. */
  focusNext(fromId?: string): boolean {
    const next = nextEmpty(this.fields(), fromId);
    if (next) {
      this.focusRequest.set({ id: next.id });
    }
    return !!next;
  }

  finish(): void {
    if (this.left() === 0) {
      this.finished.set(true);
      this.toast.set(null);
    }
  }

  // ---- internals ----------------------------------------------------------

  private setAdopted(kind: FieldKind, value: SignatureValue): void {
    this.adopted.update((a) => ({ ...a, [kind]: value }));
  }

  private takeSnapshot(): void {
    this.undoSnapshot = {
      boxes: this.boxes(),
      fields: this.fields(),
      adopted: this.adopted(),
      bannerDone: this.bannerDone(),
    };
  }

  private advanceFrom(id: string): void {
    if (this.autoAdvance()) {
      this.focusNext(id);
    }
  }

  private commit(result: ApplyResult, snapshot = true): void {
    if (snapshot) {
      this.takeSnapshot();
    }
    this.fields.set(result.fields);
    if (result.filledIds.length === 1) {
      this.cursor.set(result.filledIds[0]);
    }
    if (!this.enhanced()) {
      // Reference-like: fields fill silently, no message and no undo.
      this.toast.set(null);
      this.undoSnapshot = null;
      return;
    }
    if (this.running) {
      // One message at the end of the run instead of one per field.
      return;
    }
    this.toast.set({ text: this.fillMessage(result.filledIds.length), canUndo: true });
  }

  private fillMessage(n: number): string {
    const left = this.left();
    if (n === 0) {
      return this.t('toastAdopted');
    }
    if (n > 1) {
      return left > 0 ? this.t('toastFilledMany', { n, left }) : this.t('toastFilledAll', { n });
    }
    return left > 0 ? this.t('toastFilledOne', { n: left }) : this.t('toastFilledLast');
  }
}
