import { describe, expect, it } from 'vitest';
import { formatXaf } from './displayFormat.ts';

// Intl fr-FR groupe les milliers avec une espace fine insécable (U+202F).
const norm = (s: string) => s.replace(/\s/gu, ' ');

describe('formatXaf', () => {
  it('formate un entier avec séparateur de milliers', () => {
    expect(norm(formatXaf('1250000'))).toBe('1 250 000 FCFA');
    expect(norm(formatXaf('1 250 000'))).toBe('1 250 000 FCFA');
  });

  it('arrondit à l\'entier (0 décimale en XAF)', () => {
    expect(norm(formatXaf('1234,6'))).toBe('1 235 FCFA');
    expect(norm(formatXaf('-15000'))).toBe('-15 000 FCFA');
  });

  it('laisse intacte une valeur non numérique ou vide', () => {
    expect(formatXaf('gratuit')).toBe('gratuit');
    expect(formatXaf('')).toBe('');
  });
});
