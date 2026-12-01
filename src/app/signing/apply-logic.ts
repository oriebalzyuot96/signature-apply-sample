/**
 * Pure rules for placing a signer's signature / initials on document fields.
 * No Angular imports here, so the rules can be unit-tested and ported as they are.
 */

export type FieldKind = 'signature' | 'initial';

/** Ink colours offered in the signature dialog, in display order. */
export const INKS = ['black', 'blue', 'navy', 'green', 'purple', 'red'] as const;
export type InkName = (typeof INKS)[number];

/** What the signer adopted: an image (drawn / uploaded) or styled text (typed). */
export interface SignatureValue {
  method: 'draw' | 'type' | 'upload';
  /** Data URL for drawn / uploaded signatures. */
  image?: string;
  /** Text for typed signatures. */
  text?: string;
  /** Ink colour of a typed signature (drawn and uploaded images carry their own). */
  ink?: InkName;
}

export interface SignField {
  id: string;
  kind: FieldKind;
  page: number;
  value: SignatureValue | null;
  /**
   * True when the signer chose a different signature for this field only.
   * An overridden field is skipped by later "apply to all" operations.
   */
  override: boolean;
}

export interface ApplyOptions {
  /** Force apply: one adoption fills every field of the same kind. */
  forceApply: boolean;
  /**
   * Enhanced behaviour: fields the signer overrode one by one keep their own value
   * when a later "apply to all" runs. Zoho-like behaviour passes false.
   */
  respectOverrides?: boolean;
  /**
   * Reuse of an already adopted value: fields that are already filled are left as
   * they are, only empty fields of the kind (and the clicked field) are filled.
   */
  onlyEmpty?: boolean;
}

export interface ApplyResult {
  fields: SignField[];
  /** Ids of the fields whose value changed, in document order. */
  filledIds: string[];
}

/**
 * The signer adopted `value` while standing on `targetId`.
 * - force apply on : every field of the same kind receives the value
 *   (never fields of the other kind: a signature does not fill initials).
 * - force apply off: only the clicked field receives the value.
 */
export function applyAdopted(
  fields: readonly SignField[],
  targetId: string,
  value: SignatureValue,
  options: ApplyOptions,
): ApplyResult {
  const target = fields.find((f) => f.id === targetId);
  if (!target) {
    return { fields: [...fields], filledIds: [] };
  }
  const filledIds: string[] = [];
  const next = fields.map((f) => {
    const isTarget = f.id === targetId;
    const sameKind = f.kind === target.kind;
    const skippedOverride = !isTarget && !!options.respectOverrides && f.override;
    const skippedFilled = !isTarget && !!options.onlyEmpty && !!f.value;
    const shouldFill =
      isTarget || (options.forceApply && sameKind && !skippedOverride && !skippedFilled);
    if (!shouldFill) {
      return f;
    }
    filledIds.push(f.id);
    return { ...f, value, override: false };
  });
  return { fields: next, filledIds };
}

/**
 * Fill every field of `kind` without a clicked field (used by "use my saved signature"
 * when force apply is on). Overridden fields are kept when `respectOverrides` is set.
 */
export function applyToKind(
  fields: readonly SignField[],
  kind: FieldKind,
  value: SignatureValue,
  respectOverrides = false,
): ApplyResult {
  const filledIds: string[] = [];
  const next = fields.map((f) => {
    if (f.kind !== kind || (respectOverrides && f.override)) {
      return f;
    }
    filledIds.push(f.id);
    return { ...f, value, override: false };
  });
  return { fields: next, filledIds };
}

/**
 * Fill the empty fields that sit on the given pages, each with the adopted value of its
 * own kind. Kinds with no adopted value are left empty. Used by "sign this page" and by
 * "sign the pages I picked": the signer names the pages, nothing else is touched.
 */
export function fillPages(
  fields: readonly SignField[],
  pages: ReadonlySet<number>,
  adopted: Readonly<Record<FieldKind, SignatureValue | null>>,
): ApplyResult {
  const filledIds: string[] = [];
  const next = fields.map((f) => {
    const value = adopted[f.kind];
    if (f.value || !value || !pages.has(f.page)) {
      return f;
    }
    filledIds.push(f.id);
    return { ...f, value, override: false };
  });
  return { fields: next, filledIds };
}

/**
 * Place `value` on every field of `kind` that sits on the given pages, replacing what is
 * there. This is the signer's "apply to specific pages" choice when force apply is off.
 */
export function applyToPages(
  fields: readonly SignField[],
  kind: FieldKind,
  pages: ReadonlySet<number>,
  value: SignatureValue,
): ApplyResult {
  const filledIds: string[] = [];
  const next = fields.map((f) => {
    if (f.kind !== kind || !pages.has(f.page)) {
      return f;
    }
    filledIds.push(f.id);
    return { ...f, value, override: false };
  });
  return { fields: next, filledIds };
}

/**
 * Change the signature where it is already placed: every filled field of `kind` gets the
 * new value, empty fields stay empty. This is "edit my signature without visiting 200
 * fields". Fields the signer overrode one by one are kept when `respectOverrides` is set.
 */
export function replaceFilled(
  fields: readonly SignField[],
  kind: FieldKind,
  value: SignatureValue,
  respectOverrides = false,
  alwaysId?: string,
): ApplyResult {
  const filledIds: string[] = [];
  const next = fields.map((f) => {
    const isTarget = f.id === alwaysId;
    if (f.kind !== kind || (!isTarget && (!f.value || (respectOverrides && f.override)))) {
      return f;
    }
    filledIds.push(f.id);
    return { ...f, value, override: false };
  });
  return { fields: next, filledIds };
}

export interface PageSelection {
  pages: Set<number>;
  /** False when the text is empty, malformed, or names a page outside the document. */
  valid: boolean;
}

/**
 * Read a page list typed by the signer: "1-20, 35, 40-60". Accepts Arabic-Indic digits,
 * the Arabic comma, spaces, and "-" or "to" / "إلى" for ranges.
 */
export function parsePageRanges(text: string, pageCount: number): PageSelection {
  const pages = new Set<number>();
  const ascii = text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\s*(?:[-\u2013\u2014]|\bto\b|\u0625\u0644\u0649)\s*/gi, '-');
  const tokens = ascii.split(/[\s,;\u060c]+/).filter(Boolean);
  if (tokens.length === 0) {
    return { pages, valid: false };
  }
  for (const token of tokens) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(token);
    if (!match) {
      return { pages: new Set(), valid: false };
    }
    const from = Number(match[1]);
    const to = match[2] ? Number(match[2]) : from;
    if (from < 1 || to > pageCount || from > to) {
      return { pages: new Set(), valid: false };
    }
    for (let n = from; n <= to; n++) {
      pages.add(n);
    }
  }
  return { pages, valid: true };
}

/** "Use a different signature for this field only": never spreads, whatever the mode. */
export function overrideField(
  fields: readonly SignField[],
  targetId: string,
  value: SignatureValue,
): ApplyResult {
  const exists = fields.some((f) => f.id === targetId);
  return {
    fields: fields.map((f) => (f.id === targetId ? { ...f, value, override: true } : f)),
    filledIds: exists ? [targetId] : [],
  };
}

export function clearField(fields: readonly SignField[], targetId: string): SignField[] {
  return fields.map((f) => (f.id === targetId ? { ...f, value: null, override: false } : f));
}

export function remaining(fields: readonly SignField[], kind?: FieldKind): number {
  return fields.filter((f) => !f.value && (!kind || f.kind === kind)).length;
}

export function countOfKind(fields: readonly SignField[], kind: FieldKind): number {
  return fields.filter((f) => f.kind === kind).length;
}

/**
 * How many fields an adoption started on `targetId` will fill. Used to tell the signer
 * the scope before they confirm ("applies to all 3 signature fields").
 */
export function previewScope(
  fields: readonly SignField[],
  targetId: string,
  options: ApplyOptions,
): number {
  const stub: SignatureValue = { method: 'type', text: '' };
  return applyAdopted(fields, targetId, stub, options).filledIds.length;
}

/** Next empty field after `fromId` in document order, wrapping to the start. */
export function nextEmpty(fields: readonly SignField[], fromId?: string): SignField | null {
  const start = fromId ? fields.findIndex((f) => f.id === fromId) + 1 : 0;
  const ordered = [...fields.slice(start), ...fields.slice(0, start)];
  return ordered.find((f) => !f.value) ?? null;
}

/** Initials suggested from a typed name: first letter of the first and last word. */
export function initialsFrom(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return '';
  }
  const first = Array.from(words[0])[0] ?? '';
  const last = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? '') : '';
  // toLocaleUpperCase leaves Arabic letters untouched.
  return [first, last].filter(Boolean).join('.').toLocaleUpperCase();
}

// ---- field geometry (when the sender lets the signer move / resize fields) ----------

/** Signer's adjustment of one field: an offset from its placed position and a size. */
export interface FieldBox {
  dx: number;
  dy: number;
  /** Null keeps the size the sender placed. */
  w: number | null;
  h: number | null;
}

export type FieldBoxes = Readonly<Record<string, FieldBox>>;

export const EMPTY_BOX: FieldBox = { dx: 0, dy: 0, w: null, h: null };

export interface SizeLimits {
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
}

export function clampSize(w: number, h: number, limits: SizeLimits): { w: number; h: number } {
  return {
    w: Math.min(Math.max(Math.round(w), limits.minW), limits.maxW),
    h: Math.min(Math.max(Math.round(h), limits.minH), limits.maxH),
  };
}

/**
 * Give every field of the same kind the size of `sourceId`. Positions are never copied:
 * each page has its own layout, so a moved field stays a one-field change.
 */
export function spreadSize(
  boxes: FieldBoxes,
  fields: readonly SignField[],
  sourceId: string,
): { boxes: Record<string, FieldBox>; changedIds: string[] } {
  const source = fields.find((f) => f.id === sourceId);
  const size = boxes[sourceId];
  const next: Record<string, FieldBox> = { ...boxes };
  const changedIds: string[] = [];
  if (!source || !size) {
    return { boxes: next, changedIds };
  }
  for (const f of fields) {
    if (f.kind !== source.kind || f.id === sourceId) {
      continue;
    }
    const current = boxes[f.id] ?? EMPTY_BOX;
    next[f.id] = { ...current, w: size.w, h: size.h };
    changedIds.push(f.id);
  }
  return { boxes: next, changedIds };
}
