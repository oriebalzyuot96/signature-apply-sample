import { buildLayout } from './signing-store';

describe('document layout', () => {
  it('puts one signature and one initials field on every page', () => {
    const layout = buildLayout(200);
    expect(layout.length).toBe(400);
    expect(layout.filter((f) => f.kind === 'signature').length).toBe(200);
    expect(layout.filter((f) => f.page === 57).map((f) => f.id)).toEqual(['s57', 'i57']);
  });
});
