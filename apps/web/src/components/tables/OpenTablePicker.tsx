import * as React from 'react';
import { Link2, Loader2, Table2 } from 'lucide-react';
import { createId } from '@csv-studio/core/engine/ids.ts';
import type { Table } from '@csv-studio/core/engine/types.ts';
import { useWorkspace } from '@/state/workspace.tsx';
import { workerClient } from '@/worker/client.ts';
import type { LinkUse, TableLink } from '@/lib/linkedTables.ts';
import { cn } from '@/lib/utils.ts';

export interface PickedOpenTable {
  /** Copie à stocker comme table auxiliaire — nouvel `id`, colonnes et lignes de l'onglet choisi. */
  table: Table;
  /** Présent seulement en mode « lien vivant » : à enregistrer avec `setTableLink` au moment d'appliquer. */
  link: TableLink | null;
  /** Nom de l'onglet d'origine, pour l'afficher dans le dialogue. */
  originName: string;
}

/**
 * Choisir le second fichier d'un rapprochement ou d'un ajout de lignes parmi les onglets déjà
 * ouverts (tous projets), au lieu d'importer un fichier depuis le disque. Deux réglages :
 * - copie figée / lien vivant (voir `lib/linkedTables.ts`) ;
 * - données affichées (après le pipeline de l'onglet, calculées dans le Worker) / fichier d'origine.
 */
export function OpenTablePicker({
  currentEntryId,
  onPick,
  allowLink = true,
}: {
  currentEntryId: string;
  onPick: (picked: PickedOpenTable) => void;
  /** Faux pour un usage ponctuel (comparaison) : pas de choix copie / lien, toujours une copie. */
  allowLink?: boolean;
}) {
  const { allTables, activeProjectId, buildReplayJob, entryDependsOn } = useWorkspace();
  const [mode, setMode] = React.useState<'copy' | 'link'>('copy');
  const [use, setUse] = React.useState<LinkUse>('result');
  const [loadingId, setLoadingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const cancelRef = React.useRef<(() => void) | null>(null);

  React.useEffect(() => () => cancelRef.current?.(), []);

  const candidates = allTables.filter((t) => t.entry.id !== currentEntryId);
  // Projet actif en premier : c'est le cas le plus fréquent.
  const byProject = new Map<string, { projectName: string; items: typeof candidates }>();
  for (const c of candidates) {
    const group = byProject.get(c.projectId) ?? { projectName: c.projectName, items: [] };
    group.items.push(c);
    byProject.set(c.projectId, group);
  }
  const groups = [...byProject.entries()].sort(([a], [b]) => (a === activeProjectId ? -1 : b === activeProjectId ? 1 : 0));

  if (candidates.length === 0) {
    return <p className="text-center text-[11.5px] text-text-faint">Aucun autre onglet ouvert, dans aucun projet.</p>;
  }

  const pick = async (entryId: string, displayName: string, sourceTable: Table) => {
    cancelRef.current?.();
    setError(null);
    let table: Table;
    if (use === 'source') {
      table = sourceTable;
    } else {
      setLoadingId(entryId);
      const job = buildReplayJob(entryId);
      const call = workerClient.replay(job.sourceTable, job.steps, job.cursor, { auxiliaryTables: job.auxiliaryTables, links: job.links });
      cancelRef.current = call.cancel;
      try {
        table = (await call.promise).table;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(`Impossible de calculer « ${displayName} » : ${err instanceof Error ? err.message : String(err)}`);
        return;
      } finally {
        setLoadingId(null);
        cancelRef.current = null;
      }
    }
    onPick({
      table: { ...table, id: createId(), name: displayName },
      link: mode === 'link' ? { entryId, use } : null,
      originName: displayName,
    });
  };

  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <p className="text-[12.5px] font-medium text-text">Ou utiliser un fichier déjà ouvert</p>

      <div className={cn('grid gap-3 text-[11.5px]', allowLink ? 'grid-cols-2' : 'grid-cols-1')}>
        <fieldset className="space-y-0.5">
          <legend className="mb-0.5 text-text-muted">Données</legend>
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={use === 'result'} onChange={() => setUse('result')} /> Telles qu'affichées (avec ses transformations)
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={use === 'source'} onChange={() => setUse('source')} /> Fichier d'origine
          </label>
        </fieldset>
        {allowLink && (
        <fieldset className="space-y-0.5">
          <legend className="mb-0.5 text-text-muted">Mise à jour</legend>
          <label className="flex items-center gap-1.5" title="Les données sont copiées maintenant ; modifier ou fermer l'onglet ensuite ne change rien ici.">
            <input type="radio" checked={mode === 'copy'} onChange={() => setMode('copy')} /> Copie figée
          </label>
          <label className="flex items-center gap-1.5" title="Recalculé depuis l'onglet à chaque modification ; s'il est fermé, la dernière copie est utilisée.">
            <input type="radio" checked={mode === 'link'} onChange={() => setMode('link')} /> Lien vivant (suit l'onglet)
          </label>
        </fieldset>
        )}
      </div>

      <div className="max-h-56 space-y-2 overflow-y-auto">
        {groups.map(([projectId, group]) => (
          <div key={projectId}>
            <p className="mb-1 text-[10.5px] uppercase tracking-wide text-text-faint">
              {group.projectName || 'Sans titre'}
              {projectId === activeProjectId ? ' · projet actuel' : ''}
            </p>
            <div className="space-y-1">
              {group.items.map(({ entry }) => {
                const wouldLoop = mode === 'link' && entryDependsOn(entry.id, currentEntryId);
                const loading = loadingId === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    disabled={wouldLoop || loadingId !== null}
                    title={wouldLoop ? 'Cet onglet dépend déjà de celui-ci : un lien vivant créerait une boucle (une copie figée reste possible).' : undefined}
                    onClick={() => void pick(entry.id, entry.displayName, entry.sourceTable)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-left text-[12px] hover:bg-surface-alt',
                      (wouldLoop || (loadingId !== null && !loading)) && 'cursor-not-allowed opacity-50',
                    )}
                  >
                    {loading ? <Loader2 size={13} className="animate-spin" /> : mode === 'link' ? <Link2 size={13} /> : <Table2 size={13} />}
                    <span className="cell-value flex-1 truncate font-medium">{entry.displayName}</span>
                    <span className="text-[11px] text-text-faint">
                      {entry.sourceTable.rows.length.toLocaleString('fr-FR')} lignes · {entry.sourceTable.columns.length} col. (origine)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {error && <p className="text-[11.5px] text-destructive">{error}</p>}
    </div>
  );
}
