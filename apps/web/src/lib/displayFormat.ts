import { parseTolerantNumber } from '@csv-studio/core/engine/numberParse.ts';

/**
 * Formats d'affichage par colonne. Ils ne touchent **jamais** la donnée : ni le pipeline, ni
 * l'export, ni les recettes ne les voient — c'est une préférence de lecture de l'onglet.
 */
export type DisplayFormat = 'xaf';

const XAF = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0, minimumFractionDigits: 0 });

/** Montant en francs CFA, entier : « 1 250 000 FCFA ». Une valeur non numérique est rendue telle quelle. */
export function formatXaf(value: string): string {
  const n = parseTolerantNumber(value);
  if (n === null || !Number.isFinite(n)) return value;
  return `${XAF.format(Math.round(n))} FCFA`;
}

export function formatForDisplay(value: string, format: DisplayFormat): string {
  switch (format) {
    case 'xaf':
      return formatXaf(value);
  }
}
