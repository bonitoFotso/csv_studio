import { parseDateParts } from '../dateParse.ts';
import { nextColumnId } from '../ids.ts';
import { parseTolerantNumber } from '../numberParse.ts';
import type { ApplyContext, ColumnId, OperationDefinition, Row, RowId, Table } from '../types.ts';
import { columnName, makeReport, resolveId } from './reportUtil.ts';

/**
 * Règles de contrôle qualité. Une cellule vide ne déclenche que la règle `required` : les autres
 * règles décrivent la forme d'une valeur *présente* (« si le téléphone est rempli, il fait 9
 * chiffres »), pour pouvoir les combiner librement avec ou sans `required`.
 */
export type ValidationRule =
  | { kind: 'required'; columnId: ColumnId; message?: string }
  | { kind: 'length'; columnId: ColumnId; min?: number; max?: number; message?: string }
  | { kind: 'pattern'; columnId: ColumnId; pattern: string; message?: string }
  | { kind: 'integer'; columnId: ColumnId; min?: number; max?: number; message?: string }
  | { kind: 'number'; columnId: ColumnId; min?: number; max?: number; message?: string }
  | { kind: 'date'; columnId: ColumnId; message?: string }
  | { kind: 'one_of'; columnId: ColumnId; values: string[]; message?: string }
  | { kind: 'unique'; columnId: ColumnId; message?: string };

export type ValidationRuleKind = ValidationRule['kind'];

/**
 * Ajoute une colonne (« Contrôle » par défaut) qui liste, pour chaque ligne, les règles non
 * respectées (« Téléphone : 9 caractères attendus ; Montant : entier attendu »), vide si la ligne
 * est correcte. Aucune donnée existante n'est modifiée ; `report.affectedRowIds` liste les lignes
 * en faute (surlignage dans la grille).
 */
export interface ValidateRowsParams {
  rules: ValidationRule[];
  columnName: string;
}

function boundsText(min?: number, max?: number): string {
  if (min !== undefined && max !== undefined) return min === max ? `${min}` : `entre ${min} et ${max}`;
  if (min !== undefined) return `au moins ${min}`;
  if (max !== undefined) return `au plus ${max}`;
  return '';
}

export function defaultRuleMessage(rule: ValidationRule): string {
  switch (rule.kind) {
    case 'required':
      return 'obligatoire';
    case 'length':
      return `${boundsText(rule.min, rule.max)} caractères attendus`;
    case 'pattern':
      return 'format invalide';
    case 'integer':
      return rule.min === undefined && rule.max === undefined ? 'entier attendu' : `entier ${boundsText(rule.min, rule.max)} attendu`;
    case 'number':
      return rule.min === undefined && rule.max === undefined ? 'nombre attendu' : `nombre ${boundsText(rule.min, rule.max)} attendu`;
    case 'date':
      return 'date attendue (JJ/MM/AAAA ou AAAA-MM-JJ)';
    case 'one_of':
      return `valeur hors liste (${rule.values.slice(0, 5).join(', ')}${rule.values.length > 5 ? '…' : ''})`;
    case 'unique':
      return 'valeur en double';
  }
}

const inBounds = (n: number, min?: number, max?: number) => (min === undefined || n >= min) && (max === undefined || n <= max);

type Checker = (value: string) => boolean;

function buildChecker(rule: ValidationRule, rows: Row[]): Checker {
  switch (rule.kind) {
    case 'required':
      return (v) => v.trim() !== '';
    case 'length':
      return (v) => inBounds([...v].length, rule.min, rule.max);
    case 'pattern': {
      let re: RegExp;
      try {
        re = new RegExp(`^(?:${rule.pattern})$`, 'u');
      } catch {
        throw new Error(`Motif invalide : ${rule.pattern}`);
      }
      return (v) => re.test(v);
    }
    case 'integer':
      return (v) => {
        const n = parseTolerantNumber(v);
        return n !== null && Number.isInteger(n) && inBounds(n, rule.min, rule.max);
      };
    case 'number':
      return (v) => {
        const n = parseTolerantNumber(v);
        return n !== null && inBounds(n, rule.min, rule.max);
      };
    case 'date':
      return (v) => parseDateParts(v) !== null;
    case 'one_of': {
      const allowed = new Set(rule.values);
      return (v) => allowed.has(v);
    }
    case 'unique': {
      const counts = new Map<string, number>();
      for (const r of rows) {
        const v = r.cells[rule.columnId] ?? '';
        if (v.trim() !== '') counts.set(v, (counts.get(v) ?? 0) + 1);
      }
      return (v) => (counts.get(v) ?? 0) <= 1;
    }
  }
}

export const validateRowsDefinition: OperationDefinition<ValidateRowsParams> = {
  type: 'validate_rows',

  apply(table: Table, params: ValidateRowsParams, ctx?: ApplyContext) {
    const byId = new Map(table.columns.map((c) => [c.id, c]));
    for (const rule of params.rules) if (!byId.has(rule.columnId)) throw new Error(`Colonne introuvable: ${rule.columnId}`);

    const checks = params.rules.map((rule) => ({
      rule,
      check: buildChecker(rule, table.rows),
      label: `${byId.get(rule.columnId)!.name} : ${rule.message?.trim() || defaultRuleMessage(rule)}`,
    }));

    const outId = nextColumnId(ctx);
    const faulty: RowId[] = [];
    const perRule = checks.map(() => 0);
    const rows = table.rows.map((r) => {
      const errors: string[] = [];
      checks.forEach(({ rule, check, label }, i) => {
        const v = r.cells[rule.columnId] ?? '';
        if (rule.kind !== 'required' && v.trim() === '') return;
        if (!check(v)) {
          errors.push(label);
          perRule[i]++;
        }
      });
      if (errors.length > 0) faulty.push(r.id);
      return { ...r, cells: { ...r.cells, [outId]: errors.join(' ; ') } };
    });

    const notes = [`${faulty.length} ligne(s) en faute sur ${table.rows.length}.`];
    checks.forEach(({ label }, i) => {
      if (perRule[i] > 0) notes.push(`${label} — ${perRule[i]} ligne(s)`);
    });
    return {
      table: { ...table, columns: [...table.columns, { id: outId, name: params.columnName, hidden: false }], rows },
      report: makeReport({ rowsIn: table.rows.length, rowsOut: rows.length, unmatched: faulty.length, notes, affectedRowIds: faulty }),
    };
  },

  toPortable(params, tableBeforeStep) {
    const rules = params.rules.map(({ columnId, ...rest }) => ({ ...rest, columnName: columnName(tableBeforeStep, columnId) }));
    return { params: { rules, columnName: params.columnName }, columnNames: [...new Set(rules.map((r) => r.columnName))] };
  },

  rebind(portableParams, nameToId) {
    const p = portableParams as { rules: Array<Record<string, unknown> & { columnName: string }>; columnName: string };
    return {
      columnName: p.columnName,
      rules: p.rules.map(({ columnName: name, ...rest }) => ({ ...rest, columnId: resolveId(nameToId, name) }) as ValidationRule),
    };
  },
};
