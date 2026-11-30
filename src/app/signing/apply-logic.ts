/**
 * Pure rules for placing a signer's signature / initials on document fields.
 * No Angular imports here, so the rules can be unit-tested and ported as they are.
 */

export type FieldKind = 'signature' | 'initial';

/** What the signer adopted: an image (drawn / uploaded) or styled text (typed). */
export interface SignatureValue {
  method: 'draw' | 'type' | 'upload';
  /** Data URL for drawn / uploaded signatures. */
  image?: string;
  /** Text for typed signatures. */
  text?: string;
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
