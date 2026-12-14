// Conversion des valeurs de cellule renvoyées par exceljs en chaînes — sans importer exceljs
// (types structurels), pour rester testable et hors du bundle initial.
//
// Invariant du projet : toute cellule devient une `string`, sans reformatage destructif. Un nombre
// garde sa précision (15 chiffres significatifs, celle d'Excel — seul le bruit binaire du type
// 0,30000000000000004 disparaît), une date devient JJ/MM/AAAA (convention de toute l'app).

type RichText = { richText: Array<{ text: string }> };
type Formula = { formula?: string; sharedFormula?: string; result?: unknown };
type Hyperlink = { text?: unknown; hyperlink: string };
type CellError = { error: string };

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Excel n'a pas de fuseau : exceljs renvoie l'heure « murale » en UTC, on la relit donc en UTC. */
export function excelDateToString(d: Date): string {
  if (Number.isNaN(d.getTime())) return '';
  const date = `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const s = d.getUTCSeconds();
  if (h === 0 && m === 0 && s === 0) return date;
  return `${date} ${pad2(h)}:${pad2(m)}${s ? `:${pad2(s)}` : ''}`;
}

export function excelNumberToString(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toPrecision(15)));
}

export function cellValueToString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return excelNumberToString(value);
  if (typeof value === 'boolean') return value ? 'VRAI' : 'FAUX';
  if (value instanceof Date) return excelDateToString(value);
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray((value as RichText).richText)) return (value as RichText).richText.map((p) => p.text ?? '').join('');
    if ('error' in value) return String((value as CellError).error);
    if ('hyperlink' in value) {
      const h = value as Hyperlink;
      return h.text === undefined ? h.hyperlink : cellValueToString(h.text);
    }
    if ('formula' in value || 'sharedFormula' in value || 'result' in value) return cellValueToString((value as Formula).result);
  }
  return String(value);
}

/** Nom de feuille Excel valide : 31 caractères au plus, sans `[]:*?/\`. */
export function safeSheetName(name: string): string {
  const cleaned = name.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31);
  return cleaned || 'Feuille1';
}
