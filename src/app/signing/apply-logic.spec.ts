import {
  SignField,
  SignatureValue,
  applyAdopted,
  applyToKind,
  applyToPages,
  clampSize,
  clearField,
  fillPages,
  initialsFrom,
  nextEmpty,
  overrideField,
  parsePageRanges,
  previewScope,
  remaining,
  replaceFilled,
  spreadSize,
} from './apply-logic';

const sig: SignatureValue = { method: 'type', text: 'Sara Al-Harbi' };
const other: SignatureValue = { method: 'type', text: 'S. Harbi' };

function doc(): SignField[] {
  const f = (id: string, kind: SignField['kind'], page: number): SignField => ({
    id,
    kind,
    page,
    value: null,
    override: false,
  });
  return [
    f('i1', 'initial', 1),
    f('i2', 'initial', 2),
    f('s1', 'signature', 2),
    f('i3', 'initial', 3),
    f('s2', 'signature', 3),
    f('s3', 'signature', 3),
  ];
}

const filled = (fields: SignField[]) => fields.filter((f) => f.value).map((f) => f.id);

describe('apply logic', () => {
  describe('force apply on', () => {
    it('fills every signature field from one adoption', () => {
      const r = applyAdopted(doc(), 's2', sig, { forceApply: true });
      expect(r.filledIds).toEqual(['s1', 's2', 's3']);
      expect(filled(r.fields)).toEqual(['s1', 's2', 's3']);
    });

    it('never fills initial fields with a signature', () => {
      const r = applyAdopted(doc(), 's1', sig, { forceApply: true });
      expect(remaining(r.fields, 'initial')).toBe(3);
      expect(remaining(r.fields, 'signature')).toBe(0);
    });

    it('fills every initial field from one initial adoption', () => {
      const r = applyAdopted(doc(), 'i2', sig, { forceApply: true });
      expect(r.filledIds).toEqual(['i1', 'i2', 'i3']);
      expect(remaining(r.fields, 'signature')).toBe(3);
    });

    it('zoho-like: a later change replaces every field, overrides included', () => {
      let fields = applyAdopted(doc(), 's1', sig, { forceApply: true }).fields;
      fields = overrideField(fields, 's3', other).fields;
      const r = applyAdopted(fields, 's1', sig, { forceApply: true, respectOverrides: false });
      expect(r.fields.find((f) => f.id === 's3')?.value).toBe(sig);
    });

    it('enhanced: a later change keeps the field the signer overrode', () => {
      let fields = applyAdopted(doc(), 's1', sig, { forceApply: true }).fields;
      fields = overrideField(fields, 's3', other).fields;
      const r = applyAdopted(fields, 's1', sig, { forceApply: true, respectOverrides: true });
      expect(r.filledIds).toEqual(['s1', 's2']);
      expect(r.fields.find((f) => f.id === 's3')?.value).toBe(other);
    });
  });

  describe('reusing an adopted value (onlyEmpty)', () => {
    it('fills the empty fields and leaves filled ones untouched', () => {
      const fields = overrideField(doc(), 's3', other).fields;
      const r = applyAdopted(fields, 's1', sig, { forceApply: true, onlyEmpty: true });
      expect(r.filledIds).toEqual(['s1', 's2']);
      expect(r.fields.find((f) => f.id === 's3')?.value).toBe(other);
    });
  });

  describe('fillPages (sign this page / sign the picked pages)', () => {
    it('fills both kinds on the named pages only', () => {
      const r = fillPages(doc(), new Set([3]), { signature: sig, initial: other });
      expect(r.filledIds).toEqual(['i3', 's2', 's3']);
      expect(r.fields.find((f) => f.id === 'i3')?.value).toBe(other);
      expect(remaining(r.fields)).toBe(3);
    });

    it('skips a kind that has no adopted value and fields already filled', () => {
      const fields = overrideField(doc(), 's2', other).fields;
      const r = fillPages(fields, new Set([2, 3]), { signature: sig, initial: null });
      expect(r.filledIds).toEqual(['s1', 's3']);
      expect(r.fields.find((f) => f.id === 's2')?.value).toBe(other);
    });
  });

  describe('movable and resizable fields', () => {
    it('spreadSize copies the size to fields of the same kind and keeps their positions', () => {
      const boxes = {
        s1: { dx: 10, dy: 5, w: 300, h: 90 },
        s3: { dx: -20, dy: 0, w: null, h: null },
      };
      const r = spreadSize(boxes, doc(), 's1');
      expect(r.changedIds).toEqual(['s2', 's3']);
      expect(r.boxes['s2']).toEqual({ dx: 0, dy: 0, w: 300, h: 90 });
      expect(r.boxes['s3']).toEqual({ dx: -20, dy: 0, w: 300, h: 90 });
      expect(r.boxes['i1']).toBeUndefined();
    });

    it('spreadSize does nothing for a field that was never resized', () => {
      expect(spreadSize({}, doc(), 's1').changedIds).toEqual([]);
    });

    it('clampSize keeps a field inside its limits', () => {
      const limits = { minW: 80, maxW: 400, minH: 32, maxH: 160 };
      expect(clampSize(20, 500, limits)).toEqual({ w: 80, h: 160 });
      expect(clampSize(200.4, 60.6, limits)).toEqual({ w: 200, h: 61 });
    });
  });

  describe('signer choice when force apply is off', () => {
    it('applyToPages fills one kind on the chosen pages only', () => {
      const r = applyToPages(doc(), 'signature', new Set([3]), sig);
      expect(r.filledIds).toEqual(['s2', 's3']);
      expect(remaining(r.fields, 'initial')).toBe(3);
      expect(r.fields.find((f) => f.id === 's1')?.value).toBeNull();
    });

    it('replaceFilled changes the signature where it is already placed, not empty fields', () => {
      let fields = applyAdopted(doc(), 's1', sig, { forceApply: false }).fields;
      fields = applyAdopted(fields, 's2', sig, { forceApply: false }).fields;
      const r = replaceFilled(fields, 'signature', other);
      expect(r.filledIds).toEqual(['s1', 's2']);
      expect(r.fields.find((f) => f.id === 's3')?.value).toBeNull();
    });

    it('replaceFilled keeps a per-field override but always changes the clicked field', () => {
      let fields = applyToKind(doc(), 'signature', sig).fields;
      fields = overrideField(fields, 's3', other).fields;
      const edited: SignatureValue = { method: 'type', text: 'New' };
      expect(replaceFilled(fields, 'signature', edited, true).filledIds).toEqual(['s1', 's2']);
      expect(replaceFilled(fields, 'signature', edited, true, 's3').filledIds).toEqual([
        's1',
        's2',
        's3',
      ]);
    });

    it('parsePageRanges reads lists and ranges', () => {
      const r = parsePageRanges('1-3, 7 10-11', 200);
      expect(r.valid).toBe(true);
      expect([...r.pages]).toEqual([1, 2, 3, 7, 10, 11]);
    });

    it('parsePageRanges accepts Arabic digits, the Arabic comma and "to"', () => {
      const r = parsePageRanges('\u0661-\u0663\u060c 5 to 6', 200);
      expect(r.valid).toBe(true);
      expect([...r.pages]).toEqual([1, 2, 3, 5, 6]);
    });

    it('parsePageRanges rejects empty, malformed and out-of-range input', () => {
      expect(parsePageRanges('', 200).valid).toBe(false);
      expect(parsePageRanges('abc', 200).valid).toBe(false);
      expect(parsePageRanges('0-5', 200).valid).toBe(false);
      expect(parsePageRanges('190-201', 200).valid).toBe(false);
      expect(parsePageRanges('9-4', 200).valid).toBe(false);
    });
  });

  describe('force apply off', () => {
    it('fills only the clicked field', () => {
      const r = applyAdopted(doc(), 's2', sig, { forceApply: false });
      expect(r.filledIds).toEqual(['s2']);
      expect(remaining(r.fields, 'signature')).toBe(2);
    });

    it('counts down as each field is clicked', () => {
      let fields = doc();
      const left: number[] = [];
      for (const id of ['s1', 's2', 's3']) {
        fields = applyAdopted(fields, id, sig, { forceApply: false }).fields;
        left.push(remaining(fields, 'signature'));
      }
      expect(left).toEqual([2, 1, 0]);
      expect(remaining(fields)).toBe(3);
    });
  });

  describe('saved signature without a clicked field', () => {
    it('applyToKind fills all fields of one kind only', () => {
      const r = applyToKind(doc(), 'signature', sig);
      expect(r.filledIds).toEqual(['s1', 's2', 's3']);
      expect(remaining(r.fields, 'initial')).toBe(3);
    });

    it('applyToKind can keep overridden fields', () => {
      const fields = overrideField(doc(), 's2', other).fields;
      const r = applyToKind(fields, 'signature', sig, true);
      expect(r.filledIds).toEqual(['s1', 's3']);
    });
  });

  describe('per-field escape and helpers', () => {
    it('overrideField touches one field in any mode and marks it', () => {
      const r = overrideField(doc(), 's1', other);
      expect(r.filledIds).toEqual(['s1']);
      expect(r.fields.find((f) => f.id === 's1')?.override).toBe(true);
    });

    it('clearField empties a field and drops its override mark', () => {
      const fields = clearField(overrideField(doc(), 's1', other).fields, 's1');
      const s1 = fields.find((f) => f.id === 's1');
      expect(s1?.value).toBeNull();
      expect(s1?.override).toBe(false);
    });

    it('previewScope tells how many fields an adoption will fill', () => {
      expect(previewScope(doc(), 's1', { forceApply: true })).toBe(3);
      expect(previewScope(doc(), 's1', { forceApply: false })).toBe(1);
    });

    it('unknown field id changes nothing', () => {
      const r = applyAdopted(doc(), 'nope', sig, { forceApply: true });
      expect(r.filledIds).toEqual([]);
      expect(remaining(r.fields)).toBe(6);
    });

    it('nextEmpty walks in document order and wraps', () => {
      let fields = applyAdopted(doc(), 's1', sig, { forceApply: false }).fields;
      expect(nextEmpty(fields, 'i2')?.id).toBe('i3');
      fields = applyAdopted(fields, 'i3', sig, { forceApply: true }).fields;
      expect(nextEmpty(fields, 's1')?.id).toBe('s2');
      expect(nextEmpty(fields, 's3')?.id).toBe('s2');
      expect(nextEmpty(applyToKind(fields, 'signature', sig).fields)).toBeNull();
    });

    it('initialsFrom builds initials for Latin and Arabic names', () => {
      expect(initialsFrom('sara al-harbi')).toBe('S.A');
      expect(initialsFrom('Sara')).toBe('S');
      expect(initialsFrom('سارة الحربي')).toBe('س.ا');
      expect(initialsFrom('  ')).toBe('');
    });
  });
});
