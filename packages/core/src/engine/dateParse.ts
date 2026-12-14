// Parseur de dates partagé par `sortRows.ts` (tri), `keyNormalize.ts` (regroupement/rapprochement)
// et `addExtractColumn.ts` (extraction d'année) — chacun avait sa propre regex légèrement
// différente avant l'introduction du regroupement de graphique par période (jour/semaine/mois/
// trimestre/année), qui a besoin d'une seule notion cohérente de "qu'est-ce qu'une date valide".
//
// Convention DD/MM/YYYY (jamais MM/DD/YYYY) : sans plus de contexte sur la colonne, les deux
// conventions sont indissociables pour un format à séparateurs — cohérent avec le reste de l'app.

export interface DateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

export type DatePeriod = 'day' | 'week' | 'month' | 'quarter' | 'year';

// DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY — jour/mois à 1 ou 2 chiffres, année à 4 chiffres.
const DMY_RE = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/;
// YYYY/MM/DD, YYYY-MM-DD, YYYY.MM.DD — mois/jour à 1 ou 2 chiffres.
const YMD_RE = /^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Rejette les dates calendaires invalides (ex. 31 février) plutôt que de les laisser déborder silencieusement sur le mois suivant. */
function isValidDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** Reconnaît une valeur dans l'un des formats à séparateurs connus ; `null` sinon (jamais de repli sur `Date.parse`, ambigu selon la locale). */
export function parseDateParts(value: string): DateParts | null {
  const trimmed = value.trim();
  const dmy = DMY_RE.exec(trimmed);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    return isValidDate(year, month, day) ? { year, month, day } : null;
  }
  const ymd = YMD_RE.exec(trimmed);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    return isValidDate(year, month, day) ? { year, month, day } : null;
  }
  return null;
}

/** Timestamp UTC (ms), comparable/triable ; `NaN` si `value` n'est reconnue dans aucun format connu. */
export function parseDateTimestamp(value: string): number {
  const parts = parseDateParts(value);
  return parts ? Date.UTC(parts.year, parts.month - 1, parts.day) : NaN;
}

/** Clé de comparaison stable au format YYYY-MM-DD — jamais la valeur affichée/exportée. */
export function formatDateKey(parts: DateParts): string {
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

/** Année ISO + numéro de semaine ISO 8601 (semaine 1 = celle contenant le premier jeudi de l'année, semaines du lundi au dimanche). */
function isoWeekInfo(parts: DateParts): { isoYear: number; week: number } {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const dayNum = (date.getUTCDay() + 6) % 7; // lundi=0 .. dimanche=6
  date.setUTCDate(date.getUTCDate() - dayNum + 3); // jeudi de cette semaine
  const isoYear = date.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4DayNum = (jan4.getUTCDay() + 6) % 7;
  const week1Monday = new Date(jan4);
  week1Monday.setUTCDate(jan4.getUTCDate() - jan4DayNum);
  const week = Math.round((date.getTime() - week1Monday.getTime()) / (7 * 86400000)) + 1;
  return { isoYear, week };
}

function partsOf(timestamp: number): DateParts {
  const d = new Date(timestamp);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** Début (UTC) de la période contenant `parts` — sert à regrouper deux dates de la même période. */
export function datePeriodStart(parts: DateParts, period: DatePeriod): number {
  switch (period) {
    case 'day':
      return Date.UTC(parts.year, parts.month - 1, parts.day);
    case 'week': {
      const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
      const dayNum = (date.getUTCDay() + 6) % 7;
      date.setUTCDate(date.getUTCDate() - dayNum);
      return date.getTime();
    }
    case 'month':
      return Date.UTC(parts.year, parts.month - 1, 1);
    case 'quarter':
      return Date.UTC(parts.year, Math.floor((parts.month - 1) / 3) * 3, 1);
    case 'year':
      return Date.UTC(parts.year, 0, 1);
  }
}

/** Début (UTC) de la période chronologiquement suivante — pour énumérer toutes les périodes entre un min et un max, y compris celles sans donnée. */
export function nextDatePeriodStart(periodStart: number, period: DatePeriod): number {
  const p = partsOf(periodStart);
  switch (period) {
    case 'day':
      return Date.UTC(p.year, p.month - 1, p.day + 1);
    case 'week':
      return Date.UTC(p.year, p.month - 1, p.day + 7);
    case 'month':
      return Date.UTC(p.year, p.month, 1);
    case 'quarter':
      return Date.UTC(p.year, p.month - 1 + 3, 1);
    case 'year':
      return Date.UTC(p.year + 1, 0, 1);
  }
}

const MONTH_LABELS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** Étiquette lisible d'une période (ex. "mars 2026", "S12 2026", "T1 2026") à partir du début (UTC) de cette période. */
export function formatDatePeriodLabel(periodStart: number, period: DatePeriod): string {
  const p = partsOf(periodStart);
  switch (period) {
    case 'day':
      return formatDateKey(p);
    case 'week': {
      const { isoYear, week } = isoWeekInfo(p);
      return `S${pad2(week)} ${isoYear}`;
    }
    case 'month':
      return `${MONTH_LABELS[p.month - 1]} ${p.year}`;
    case 'quarter':
      return `T${Math.ceil(p.month / 3)} ${p.year}`;
    case 'year':
      return String(p.year);
  }
}

const MONTH_NAMES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Jetons reconnus par `formatDateParts`, du plus long au plus court (sinon `MM` serait lu comme deux `M`). */
const FORMAT_TOKEN_RE = /YYYY|YY|MMMM|MMM|MM|M|DD|D/g;

/**
 * Écrit une date selon un gabarit : `YYYY` (2026), `YY` (26), `MMMM` (mars), `MMM` (mars / janv.),
 * `MM` (03), `M` (3), `DD` (05), `D` (5). Tout autre caractère est recopié tel quel.
 */
export function formatDateParts(parts: DateParts, pattern: string): string {
  return pattern.replace(FORMAT_TOKEN_RE, (token) => {
    switch (token) {
      case 'YYYY':
        return String(parts.year).padStart(4, '0');
      case 'YY':
        return pad2(parts.year % 100);
      case 'MMMM':
        return MONTH_NAMES[parts.month - 1];
      case 'MMM':
        return MONTH_LABELS[parts.month - 1];
      case 'MM':
        return pad2(parts.month);
      case 'M':
        return String(parts.month);
      case 'DD':
        return pad2(parts.day);
      default:
        return String(parts.day);
    }
  });
}

/**
 * Comme `parseDateParts`, mais permet de lire une colonne au format américain (MM/JJ/AAAA) quand
 * l'utilisateur le précise explicitement — jamais deviné.
 */
export function parseDatePartsWithOrder(value: string, order: 'dmy' | 'mdy'): DateParts | null {
  const parts = parseDateParts(value);
  if (order === 'dmy') return parts;
  const trimmed = value.trim();
  const dmy = DMY_RE.exec(trimmed);
  if (!dmy) return parts; // AAAA-MM-JJ : sans ambiguïté
  const month = Number(dmy[1]);
  const day = Number(dmy[2]);
  const year = Number(dmy[3]);
  return isValidDate(year, month, day) ? { year, month, day } : null;
}
