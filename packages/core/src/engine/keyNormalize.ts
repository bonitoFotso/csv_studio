import { normalizeForComparison } from './normalize.ts';
import { formatDateKey, parseDateParts } from './dateParse.ts';

export type KeyNormalization = 'none' | 'text' | 'date';

/** Normalise une date vers YYYY-MM-DD quel que soit le séparateur (/, -, .) ou le zéro-padding ; sinon repli sur la normalisation texte. */
function normalizeDateValue(value: string): string {
  const parts = parseDateParts(value);
  return parts ? formatDateKey(parts) : normalizeForComparison(value.trim());
}

/**
 * Normalise une valeur de clé avant comparaison (rapprochement exact ou blocage flou), pour que
 * des formats différents d'une même valeur réelle («19/07/2026» vs «19-07-2026», «Fotso» vs «FOTSO »)
 * soient considérés égaux. N'affecte jamais la donnée affichée ou exportée — uniquement la comparaison.
 */
export function normalizeKeyValue(value: string, mode: KeyNormalization): string {
  switch (mode) {
    case 'none':
      return value;
    case 'text':
      return normalizeForComparison(value);
    case 'date':
      return normalizeDateValue(value);
  }
}
