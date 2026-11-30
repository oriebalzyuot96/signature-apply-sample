import { translate, translationKeys } from './i18n';

describe('translations', () => {
  it('Arabic and English define the same keys', () => {
    expect([...translationKeys.ar].sort()).toEqual([...translationKeys.en].sort());
  });

  it('fills parameters', () => {
    expect(translate('en', 'left', { n: 3 })).toBe('3 left');
  });
});
