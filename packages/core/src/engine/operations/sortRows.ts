import { computeColumnProfile } from '../profile.ts';
import type { ColumnId, OperationDefinition, Row, Table } from '../types.ts';
import { columnName, makeReport, resolveId } from './reportUtil.ts';

export type SortValueType = 'auto' | 'text' | 'numeric' | 'date';
export type SortDirection = 'asc' | 'desc';

export interface SortRowsParams {
  columnId: ColumnId;
  direction: SortDirection;
  /** 'auto' détecte le type (texte/numérique/date) depuis le profil de la colonne, comme dans l'UI. */
  valueType: SortValueType;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SLASH_DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const DASH_DATE_RE = /^(\d{2})-(\d{2})-(\d{4})$/;

function parseNumericKey(value: string): number {
  const n = Number(value.trim().replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

function parseDateKey(value: string): number {
  const v = value.trim();
  const iso = ISO_DATE_RE.exec(v);
  const slash = iso ? null : SLASH_DATE_RE.exec(v);
  const dash = iso || slash ? null : DASH_DATE_RE.exec(v);
  let y: number, m: number, d: number;
  if (iso) [, y, m, d] = iso.map(Number) as [number, number, number, number];
  else if (slash) [, d, m, y] = slash.map(Number) as [number, number, number, number];
  else if (dash) [, d, m, y] = dash.map(Number) as [number, number, number, number];
  else return NaN;
  const time = Date.UTC(y, m - 1, d);
  return Number.isNaN(time) ? NaN : time;
}

function resolveValueType(table: Table, columnId: ColumnId, requested: SortValueType): Exclude<SortValueType, 'auto'> {
  if (requested !== 'auto') return requested;
  const detected = computeColumnProfile(table, columnId).detectedType;
  if (detected === 'integer' || detected === 'decimal') return 'numeric';
  if (detected === 'date') return 'date';
  return 'text';
}

interface SortKey {
  row: Row;
  index: number;
  key: number | string;
  /** Valeur vide ou non interprétable dans le type choisi : toujours reléguée en fin de tri, quel que soit le sens. */
  noKey: boolean;
}

export const sortRowsDefinition: OperationDefinition<SortRowsParams> = {
  type: 'sort_rows',

  apply(table: Table, params: SortRowsParams) {
    if (!table.columns.some((c) => c.id === params.columnId)) throw new Error(`Colonne introuvable: ${params.columnId}`);
    const valueType = resolveValueType(table, params.columnId, params.valueType);
    const dir = params.direction === 'desc' ? -1 : 1;

    const keyOf = (row: Row, index: number): SortKey => {
      const raw = row.cells[params.columnId] ?? '';
      if (raw === '') return { row, index, key: '', noKey: true };
      if (valueType === 'numeric') {
        const n = parseNumericKey(raw);
        return { row, index, key: n, noKey: Number.isNaN(n) };
      }
      if (valueType === 'date') {
        const t = parseDateKey(raw);
        return { row, index, key: t, noKey: Number.isNaN(t) };
      }
      return { row, index, key: raw, noKey: false };
    };

    const indexed = table.rows.map((row, index) => keyOf(row, index));

    indexed.sort((a, b) => {
      if (a.noKey !== b.noKey) return a.noKey ? 1 : -1;
      if (a.noKey) return a.index - b.index;
      const cmp =
        typeof a.key === 'number' && typeof b.key === 'number'
          ? a.key - b.key
          : String(a.key).localeCompare(String(b.key), 'fr', { sensitivity: 'base', numeric: true });
      return cmp !== 0 ? cmp * dir : a.index - b.index;
    });

    const rows = indexed.map((e) => e.row);

    return {
      table: { ...table, rows },
      report: makeReport({ rowsIn: table.rows.length, rowsOut: rows.length }),
    };
  },

  toPortable(params, tableBeforeStep) {
    const name = columnName(tableBeforeStep, params.columnId);
    return {
      params: { columnName: name, direction: params.direction, valueType: params.valueType },
      columnNames: [name],
    };
  },

  rebind(portableParams, nameToId) {
    const p = portableParams as { columnName: string; direction: SortDirection; valueType: SortValueType };
    return { columnId: resolveId(nameToId, p.columnName), direction: p.direction, valueType: p.valueType };
  },
};
