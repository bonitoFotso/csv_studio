// Onglets liés : un rapprochement (`enrich_join`) ou un ajout de lignes (`append_rows`) peut
// prendre comme second fichier un onglet déjà ouvert dans l'app (même projet ou un autre), soit en
// **copie figée** (la table est copiée une fois dans `auxiliaryTables`, comme un fichier importé),
// soit en **lien vivant** (la table auxiliaire est recalculée depuis l'onglet lié à chaque rejeu).
//
// Le moteur n'en sait rien : une étape référence toujours sa table auxiliaire par `Table.id`, via
// `ctx.getTableById`. Un lien vivant se contente de *remplacer*, juste avant le rejeu, la copie
// stockée dans `auxiliaryTables` par la table fraîchement recalculée de l'onglet lié, sous le même
// id. La copie stockée sert de repli si l'onglet lié a été fermé ou si un cycle est détecté.
//
// Logique pure (aucun React, aucun DOM) : utilisée par l'état de l'app (`workspace.tsx`) pour
// construire la tâche de rejeu, et par le Worker pour l'exécuter.

import { replay, type ReplayResult } from '@csv-studio/core/engine/replay.ts';
import type { Pipeline, PipelineStep, Table } from '@csv-studio/core/engine/types.ts';

/** `result` = la table telle qu'affichée dans l'onglet lié (après son pipeline) ; `source` = son fichier d'origine. */
export type LinkUse = 'result' | 'source';

export interface TableLink {
  entryId: string;
  use: LinkUse;
}

/** Libellé court de l'origine d'un second fichier choisi parmi les onglets ouverts (affiché dans les dialogues). */
export function describeLinkOrigin(originName: string, link: TableLink | null): string {
  if (!link) return `copie de l'onglet « ${originName} »`;
  const what = link.use === 'result' ? 'ses transformations comprises' : "son fichier d'origine";
  return `lié à l'onglet « ${originName} » (${what}), suit ses modifications`;
}

/** Sous-ensemble d'un onglet utile à la résolution des liens (évite de dépendre de `workspace.tsx`). */
export interface LinkableEntry {
  id: string;
  displayName: string;
  sourceTable: Table;
  pipeline: Pipeline;
  auxiliaryTables: Record<string, Table>;
  /** Table auxiliaire (par `Table.id`) -> onglet dont elle est un lien vivant. Absent = aucun lien. */
  linkedTables?: Record<string, TableLink>;
}

/** Tout ce qu'il faut pour rejouer un onglet, liens vivants compris — sérialisable vers le Worker. */
export interface ReplayJob {
  sourceTable: Table;
  steps: PipelineStep[];
  cursor: number;
  auxiliaryTables: Table[];
  links: LinkedJob[];
}

export interface LinkedJob {
  auxTableId: string;
  use: LinkUse;
  job: ReplayJob;
}

export interface BrokenLink {
  auxTableId: string;
  entryId: string;
  /** `missing` : onglet lié fermé ou supprimé ; `cycle` : l'onglet lié dépend (indirectement) de celui-ci. */
  reason: 'missing' | 'cycle';
}

/**
 * Construit la tâche de rejeu d'un onglet en suivant récursivement ses liens vivants. Un lien vers
 * un onglet disparu, ou qui reboucle sur un onglet déjà en cours de résolution, n'est pas suivi :
 * la copie stockée dans `auxiliaryTables` est alors utilisée telle quelle, et le lien est signalé
 * dans `broken` pour que l'interface puisse le dire.
 */
export function buildReplayJob(entryId: string, entries: Record<string, LinkableEntry>, path: ReadonlySet<string> = new Set()): { job: ReplayJob; broken: BrokenLink[] } {
  const entry = entries[entryId];
  if (!entry) throw new Error(`Onglet introuvable: ${entryId}`);
  const nextPath = new Set(path).add(entryId);
  const links: LinkedJob[] = [];
  const broken: BrokenLink[] = [];

  for (const [auxTableId, link] of Object.entries(entry.linkedTables ?? {})) {
    if (!entries[link.entryId]) {
      broken.push({ auxTableId, entryId: link.entryId, reason: 'missing' });
      continue;
    }
    if (nextPath.has(link.entryId)) {
      broken.push({ auxTableId, entryId: link.entryId, reason: 'cycle' });
      continue;
    }
    const nested = buildReplayJob(link.entryId, entries, nextPath);
    links.push({ auxTableId, use: link.use, job: nested.job });
    broken.push(...nested.broken);
  }

  return {
    job: {
      sourceTable: entry.sourceTable,
      steps: entry.pipeline.steps,
      cursor: entry.pipeline.cursor,
      auxiliaryTables: Object.values(entry.auxiliaryTables),
      links,
    },
    broken,
  };
}

/**
 * Tables auxiliaires effectives d'une tâche : les copies stockées, dont celles qui ont un lien vivant
 * sont remplacées par la table recalculée de l'onglet lié (même `id` que la copie — c'est lui que
 * référencent les étapes — et même nom, pour la traçabilité et les recettes).
 */
export function resolveAuxiliaryTables(job: ReplayJob): { all: Table[]; linked: Table[] } {
  const byId = new Map(job.auxiliaryTables.map((t) => [t.id, t]));
  const linked: Table[] = [];
  for (const link of job.links) {
    const live = link.use === 'source' ? link.job.sourceTable : runReplayJob(link.job).table;
    const stored = byId.get(link.auxTableId);
    const resolved: Table = { ...live, id: link.auxTableId, name: stored?.name ?? live.name };
    byId.set(link.auxTableId, resolved);
    linked.push(resolved);
  }
  return { all: [...byId.values()], linked };
}

export interface LinkedReplayResult extends ReplayResult {
  /** Tables auxiliaires recalculées depuis un lien vivant (vide sans lien) — la copie stockée, elle, peut être périmée. */
  linkedAuxiliaryTables: Table[];
}

export function runReplayJob(job: ReplayJob, options: { onStepProgress?: (done: number, total: number) => void } = {}): LinkedReplayResult {
  const { all, linked } = resolveAuxiliaryTables(job);
  const result = replay(job.sourceTable, job.steps, job.cursor, { auxiliaryTables: all, onStepProgress: options.onStepProgress });
  return { ...result, linkedAuxiliaryTables: linked };
}

/** Vrai si `fromId` dépend, directement ou par une chaîne de liens vivants, de `targetId` (ou est `targetId`). */
export function dependsOn(entries: Record<string, LinkableEntry>, fromId: string, targetId: string, seen: Set<string> = new Set()): boolean {
  if (fromId === targetId) return true;
  if (seen.has(fromId)) return false;
  seen.add(fromId);
  const entry = entries[fromId];
  if (!entry) return false;
  return Object.values(entry.linkedTables ?? {}).some((link) => dependsOn(entries, link.entryId, targetId, seen));
}

/**
 * Références dont dépend le résultat d'un onglet (lui-même + tous les onglets qu'il suit par lien
 * vivant, récursivement). Deux listes égales élément par élément (`===`) garantissent le même
 * résultat de rejeu — sert de clé de cache, sans recalculer un onglet quand un autre onglet sans
 * rapport change.
 */
export function dependencyRefs(entryId: string, entries: Record<string, LinkableEntry>, seen: Set<string> = new Set()): unknown[] {
  if (seen.has(entryId)) return [];
  seen.add(entryId);
  const entry = entries[entryId];
  if (!entry) return [`missing:${entryId}`];
  const refs: unknown[] = [entry.sourceTable, entry.pipeline, entry.auxiliaryTables, entry.linkedTables ?? null];
  for (const link of Object.values(entry.linkedTables ?? {})) refs.push(...dependencyRefs(link.entryId, entries, seen));
  return refs;
}

const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

/** Clé texte stable d'une liste de références (identité d'objet), utilisable comme dépendance d'effet React. */
export function refsKey(refs: unknown[]): string {
  return refs
    .map((r) => {
      if (r === null || (typeof r !== 'object' && typeof r !== 'function')) return String(r);
      let id = objectIds.get(r as object);
      if (id === undefined) {
        id = nextObjectId++;
        objectIds.set(r as object, id);
      }
      return `#${id}`;
    })
    .join(',');
}
