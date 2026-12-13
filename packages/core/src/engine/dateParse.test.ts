import { describe, expect, it } from 'vitest';
import {
  datePeriodStart,
  formatDateKey,
  formatDatePeriodLabel,
  nextDatePeriodStart,
  parseDateParts,
  parseDateTimestamp,
} from './dateParse.ts';

describe('parseDateParts', () => {
  it('reconnaît DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY', () => {
    expect(parseDateParts('19/07/2026')).toEqual({ year: 2026, month: 7, day: 19 });
    expect(parseDateParts('19-07-2026')).toEqual({ year: 2026, month: 7, day: 19 });
    expect(parseDateParts('19.07.2026')).toEqual({ year: 2026, month: 7, day: 19 });
  });

  it('tolère un jour/mois à un seul chiffre', () => {
    expect(parseDateParts('9/7/2026')).toEqual({ year: 2026, month: 7, day: 9 });
  });

  it('reconnaît le format ISO année en tête (YYYY-MM-DD)', () => {
    expect(parseDateParts('2026-07-19')).toEqual({ year: 2026, month: 7, day: 19 });
  });

  it('rejette une date calendaire invalide (31 février)', () => {
    expect(parseDateParts('31/02/2026')).toBeNull();
  });

  it("rejette un mois ou jour hors limite (13ᵉ mois, jour 32)", () => {
    expect(parseDateParts('01/13/2026')).toBeNull();
    expect(parseDateParts('32/01/2026')).toBeNull();
  });

  it('renvoie null pour du texte qui ne ressemble à aucun format connu', () => {
    expect(parseDateParts('Fotso')).toBeNull();
    expect(parseDateParts('')).toBeNull();
  });
});

describe('parseDateTimestamp', () => {
  it('renvoie un timestamp comparable pour deux écritures de la même date', () => {
    expect(parseDateTimestamp('19/07/2026')).toBe(parseDateTimestamp('2026-07-19'));
  });

  it('ordonne correctement deux dates', () => {
    expect(parseDateTimestamp('01/01/2026')).toBeLessThan(parseDateTimestamp('02/01/2026'));
  });

  it('renvoie NaN pour une valeur non reconnue', () => {
    expect(Number.isNaN(parseDateTimestamp('absent'))).toBe(true);
  });
});

describe('formatDateKey', () => {
  it('formate en YYYY-MM-DD avec zéros de tête', () => {
    expect(formatDateKey({ year: 2026, month: 7, day: 9 })).toBe('2026-07-09');
  });
});

describe('datePeriodStart / nextDatePeriodStart / formatDatePeriodLabel', () => {
  it('mois : début de mois, étiquette en français', () => {
    const parts = parseDateParts('11/03/2026')!;
    const start = datePeriodStart(parts, 'month');
    expect(start).toBe(Date.UTC(2026, 2, 1));
    expect(formatDatePeriodLabel(start, 'month')).toBe('mars 2026');
  });

  it('mois suivant franchit une fin d\'année', () => {
    const decemberStart = Date.UTC(2026, 11, 1);
    expect(nextDatePeriodStart(decemberStart, 'month')).toBe(Date.UTC(2027, 0, 1));
  });

  it('trimestre : regroupe août dans T3, étiquette T3 2026', () => {
    const parts = parseDateParts('20/08/2026')!;
    const start = datePeriodStart(parts, 'quarter');
    expect(start).toBe(Date.UTC(2026, 6, 1));
    expect(formatDatePeriodLabel(start, 'quarter')).toBe('T3 2026');
  });

  it('année : début au 1ᵉʳ janvier, étiquette = l\'année', () => {
    const parts = parseDateParts('11/03/2026')!;
    const start = datePeriodStart(parts, 'year');
    expect(start).toBe(Date.UTC(2026, 0, 1));
    expect(formatDatePeriodLabel(start, 'year')).toBe('2026');
  });

  it('semaine : début au lundi de la semaine ISO (11/03/2026 est un mercredi)', () => {
    const parts = parseDateParts('11/03/2026')!;
    const start = datePeriodStart(parts, 'week');
    expect(start).toBe(Date.UTC(2026, 2, 9)); // lundi 9 mars 2026
  });

  it('semaine : étiquette S01 quand le lundi de la semaine ISO tombe fin décembre (29/12/2025 → semaine 1 de 2026)', () => {
    const parts = parseDateParts('29/12/2025')!;
    const start = datePeriodStart(parts, 'week');
    expect(formatDatePeriodLabel(start, 'week')).toBe('S01 2026');
  });

  it('jour suivant franchit une année bissextile (29 février existe en 2024)', () => {
    const parts = parseDateParts('28/02/2024')!;
    const start = datePeriodStart(parts, 'day');
    expect(nextDatePeriodStart(start, 'day')).toBe(Date.UTC(2024, 1, 29));
  });
});
