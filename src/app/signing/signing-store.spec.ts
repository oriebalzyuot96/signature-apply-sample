import { buildLayout, sectionRange } from './signing-store';

describe('document layout', () => {
  it('puts one signature and one initials field on every page', () => {
    const layout = buildLayout(200);
    expect(layout.length).toBe(400);
    expect(layout.filter((f) => f.kind === 'signature').length).toBe(200);
    expect(layout.filter((f) => f.page === 57).map((f) => f.id)).toEqual(['s57', 'i57']);
  });

  it('sectionRange groups pages by twenty', () => {
    expect(sectionRange(1, 200)).toEqual([1, 20]);
    expect(sectionRange(20, 200)).toEqual([1, 20]);
    expect(sectionRange(21, 200)).toEqual([21, 40]);
    expect(sectionRange(195, 198)).toEqual([181, 198]);
  });
});
