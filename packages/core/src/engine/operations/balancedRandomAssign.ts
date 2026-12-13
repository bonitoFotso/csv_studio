import { nextColumnId } from '../ids.ts';
import type { ConditionGroup } from '../filterEngine.ts';
import { evaluateGroup } from '../filterEngine.ts';
import type { ApplyContext, ColumnId, OperationDefinition, Row, Table } from '../types.ts';
import type { SetValueWhereTarget } from './setValueWhere.ts';
import { collectConditionColumnIds, mapConditionColumns } from './filterRows.ts';
import { columnName, makeReport, resolveId } from './reportUtil.ts';

/**
 * Un lot (`partition`) reçoit les lignes qui correspondent à sa condition ; la première partition
 * qui correspond gagne. Les lignes qui ne correspondent à aucune partition tombent dans un lot
 * implicite final ("le reste") — c'est ce qui permet l'exemple "lignes avec contact" / "lignes sans
 * contact" du besoin d'origine sans que l'utilisateur ait à écrire une condition pour le second cas.
 * Chaque lot est réparti indépendamment entre `labels` : mélange pseudo-aléatoire seedé, puis
 * distribution round-robin — équilibre exact (écart d'au plus 1 entre étiquettes) plutôt qu'une
 * simple proportion probabiliste, conformément au besoin ("chacun doit recevoir le même nombre").
 */
export interface BalancedRandomAssignPartition {
  root: ConditionGroup;
}

export interface BalancedRandomAssignParams {
  target: SetValueWhereTarget;
  labels: string[];
  partitions: BalancedRandomAssignPartition[];
  /** Fixé à la création de l'étape (jamais régénéré) pour que `replay()` reproduise exactement la même répartition. */
  seed: number;
}

// mulberry32 : même algorithme que `generateSyntheticDataset.ts` (apps/web/scripts), réécrit ici
// pour ne pas faire dépendre le moteur d'un script de démo — générateur pseudo-aléatoire seedé,
// déterministe, sans dépendance externe.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function partitionRows(rows: Row[], partitions: BalancedRandomAssignPartition[]): Row[][] {
  const buckets: Row[][] = Array.from({ length: partitions.length + 1 }, () => []);
  for (const row of rows) {
    const idx = partitions.findIndex((p) => evaluateGroup(row, p.root));
    buckets[idx === -1 ? partitions.length : idx].push(row);
  }
  return buckets;
}

export const balancedRandomAssignDefinition: OperationDefinition<BalancedRandomAssignParams> = {
  type: 'balanced_random_assign',

  apply(table: Table, params: BalancedRandomAssignParams, ctx?: ApplyContext) {
    if (params.labels.length === 0) throw new Error('balanced_random_assign nécessite au moins une étiquette.');

    let columns = table.columns;
    let targetId: ColumnId;
    if (params.target.kind === 'new') {
      targetId = nextColumnId(ctx);
      columns = [...table.columns, { id: targetId, name: params.target.name, hidden: false }];
    } else {
      targetId = params.target.columnId;
      if (!table.columns.some((c) => c.id === targetId)) throw new Error(`Colonne introuvable: ${targetId}`);
    }

    const buckets = partitionRows(table.rows, params.partitions);
    const assignment = new Map<string, string>();
    const notes: string[] = [];
    buckets.forEach((bucketRows, bucketIndex) => {
      const shuffled = shuffle(bucketRows, mulberry32(params.seed + bucketIndex));
      shuffled.forEach((row, i) => assignment.set(row.id, params.labels[i % params.labels.length]));
      const isLast = bucketIndex === params.partitions.length;
      notes.push(`Lot ${isLast ? 'restant' : bucketIndex + 1} : ${bucketRows.length} ligne(s) réparties sur ${params.labels.length} étiquette(s).`);
    });

    let rowsModified = 0;
    const rows = table.rows.map((r) => {
      const value = assignment.get(r.id)!;
      if ((r.cells[targetId] ?? '') === value) return r;
      rowsModified++;
      return { ...r, cells: { ...r.cells, [targetId]: value } };
    });

    return {
      table: { ...table, columns, rows },
      report: makeReport({ rowsIn: table.rows.length, rowsOut: rows.length, rowsModified, notes }),
    };
  },

  toPortable(params, tableBeforeStep) {
    const ids: ColumnId[] = [];
    for (const p of params.partitions) collectConditionColumnIds(p.root, ids);
    const idToName = new Map(ids.map((id) => [id, columnName(tableBeforeStep, id)]));
    const portablePartitions = params.partitions.map((p) => ({ root: mapConditionColumns(p.root, (id) => idToName.get(id)!) }));

    const columnNames = ids.map((id) => idToName.get(id)!);
    const target =
      params.target.kind === 'new'
        ? { kind: 'new' as const, name: params.target.name }
        : { kind: 'existing' as const, name: columnName(tableBeforeStep, params.target.columnId) };
    if (target.kind === 'existing') columnNames.push(target.name);

    return {
      params: { target, labels: params.labels, partitions: portablePartitions, seed: params.seed },
      columnNames,
    };
  },

  rebind(portableParams, nameToId) {
    const p = portableParams as {
      target: { kind: 'new'; name: string } | { kind: 'existing'; name: string };
      labels: string[];
      partitions: BalancedRandomAssignPartition[];
      seed: number;
    };
    const target: SetValueWhereTarget =
      p.target.kind === 'new' ? { kind: 'new', name: p.target.name } : { kind: 'existing', columnId: resolveId(nameToId, p.target.name) };
    const partitions = p.partitions.map((part) => ({ root: mapConditionColumns(part.root, (name) => resolveId(nameToId, name)) }));
    return { target, labels: p.labels, partitions, seed: p.seed };
  },
};
