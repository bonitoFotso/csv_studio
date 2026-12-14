import * as React from 'react';
import { ArrowLeftRight, Download, Plus, Table2, X } from 'lucide-react';
import { comparisonToTable, type CompareKeyPair, type CompareOptions, type ComparisonResult } from '@csv-studio/core/engine/compare.ts';
import { suggestExportFilename, tableToCsvString } from '@csv-studio/core/csv.ts';
import type { ColumnId, Row, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import { workerClient } from '@/worker/client.ts';
import { useWorkspace } from '@/state/workspace.tsx';
import { downloadTextFile } from '@/lib/download.ts';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Checkbox } from '@/components/ui/checkbox.tsx';
import { MiniFileImport } from '@/components/recipes/MiniFileImport.tsx';
import { OpenTablePicker } from '@/components/tables/OpenTablePicker.tsx';
import { ColumnSelect } from '@/components/transform/fields.tsx';
import { cn } from '@/lib/utils.ts';

const PREVIEW_LIMIT = 100;
type Tab = 'modified' | 'added' | 'removed';

/**
 * Compare l'onglet actif (tel qu'affiché) à une autre version du même fichier — un onglet ouvert
 * ou un fichier importé — et liste lignes ajoutées, supprimées et cellules modifiées. Ne crée
 * aucune étape de pipeline : c'est une lecture, dont le détail peut être exporté ou ouvert.
 */
export function CompareDialog({
  entryId,
  table,
  open,
  onOpenChange,
}: {
  entryId: string;
  table: EngineTable;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { importTable } = useWorkspace();
  const [other, setOther] = React.useState<EngineTable | null>(null);
  const [currentIsNew, setCurrentIsNew] = React.useState(true);
  const [keyPairs, setKeyPairs] = React.useState<Array<{ current: ColumnId | ''; other: ColumnId | '' }>>([]);
  const [ignoreCase, setIgnoreCase] = React.useState(true);
  const [result, setResult] = React.useState<{ value: ComparisonResult; options: CompareOptions; oldT: EngineTable; newT: EngineTable } | null>(null);
  const [running, setRunning] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<Tab>('modified');
  const cancelRef = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setOther(null);
    setCurrentIsNew(true);
    setKeyPairs([]);
    setIgnoreCase(true);
    setResult(null);
    setError(null);
    setTab('modified');
  }, [open]);

  React.useEffect(() => () => cancelRef.current?.(), []);

  const loadOther = (t: EngineTable) => {
    setOther(t);
    setResult(null);
    // Première colonne de même nom des deux côtés : clé la plus probable (matricule, id…).
    const byName = new Map(t.columns.map((c) => [c.name.trim().toLowerCase(), c.id]));
    const first = table.columns.find((c) => byName.has(c.name.trim().toLowerCase()));
    setKeyPairs([{ current: first?.id ?? '', other: first ? byName.get(first.name.trim().toLowerCase())! : '' }]);
  };

  const validPairs = keyPairs.filter((p): p is { current: ColumnId; other: ColumnId } => p.current !== '' && p.other !== '');
  const canRun = other !== null && validPairs.length > 0 && validPairs.length === keyPairs.length && !running;

  const run = async () => {
    if (!other || !canRun) return;
    const oldT = currentIsNew ? other : table;
    const newT = currentIsNew ? table : other;
    const pairs: CompareKeyPair[] = validPairs.map((p) =>
      currentIsNew ? { oldColumnId: p.other, newColumnId: p.current } : { oldColumnId: p.current, newColumnId: p.other },
    );
    const options: CompareOptions = { keyPairs: pairs, normalization: ignoreCase ? 'text' : 'none' };
    setRunning(true);
    setError(null);
    const call = workerClient.compareTables(oldT, newT, options);
    cancelRef.current = call.cancel;
    try {
      const value = await call.promise;
      setResult({ value, options, oldT, newT });
      setTab(value.modified.length > 0 ? 'modified' : value.added.length > 0 ? 'added' : 'removed');
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
      cancelRef.current = null;
    }
  };

  const detailTable = () => (result ? comparisonToTable(result.value, result.options, `Comparaison ${result.oldT.name} - ${result.newT.name}`) : null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Comparer avec une autre version</DialogTitle>
        </DialogHeader>

        {!other ? (
          <div className="space-y-3">
            <p className="text-[12px] text-text-muted">
              Choisissez l'autre version de « {table.name} » (ex. la liste de la semaine dernière). Les lignes sont appariées par une colonne
              clé, les autres colonnes par leur nom.
            </p>
            <MiniFileImport label="Importez l'autre version" onLoaded={loadOther} />
            <OpenTablePicker currentEntryId={entryId} allowLink={false} onPick={({ table: t }) => loadOther(t)} />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-[12.5px]">
              <span className="flex-1">
                <span className="text-text-muted">Ancienne :</span> <span className="cell-value font-medium">{currentIsNew ? other.name : table.name}</span>
              </span>
              <Button variant="ghost" size="sm" onClick={() => setCurrentIsNew((v) => !v)} title="Inverser ancienne et nouvelle version">
                <ArrowLeftRight size={13} />
              </Button>
              <span className="flex-1 text-right">
                <span className="text-text-muted">Nouvelle :</span> <span className="cell-value font-medium">{currentIsNew ? table.name : other.name}</span>
              </span>
              <Button variant="ghost" size="sm" onClick={() => setOther(null)}>
                Changer
              </Button>
            </div>

            <div>
              <p className="mb-1 text-xs font-medium text-text-muted">Colonne(s) clé — identifient une même ligne dans les deux versions</p>
              <div className="space-y-1.5">
                {keyPairs.map((p, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <ColumnSelect columns={table.columns} value={p.current} onChange={(id) => setKeyPairs(keyPairs.map((x, j) => (j === i ? { ...x, current: id } : x)))} placeholder={`Dans « ${table.name} »…`} />
                    <span className="text-text-faint">=</span>
                    <ColumnSelect columns={other.columns} value={p.other} onChange={(id) => setKeyPairs(keyPairs.map((x, j) => (j === i ? { ...x, other: id } : x)))} placeholder={`Dans « ${other.name} »…`} />
                    <Button variant="ghost" size="sm" disabled={keyPairs.length === 1} onClick={() => setKeyPairs(keyPairs.filter((_, j) => j !== i))} aria-label="Retirer">
                      <X size={13} />
                    </Button>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => setKeyPairs([...keyPairs, { current: '', other: '' }])}>
                  <Plus size={13} /> Ajouter une colonne clé
                </Button>
              </div>
            </div>
            <label className="flex items-center gap-2 text-[12.5px]">
              <Checkbox checked={ignoreCase} onChange={(e) => setIgnoreCase(e.target.checked)} /> Ignorer majuscules, accents et espaces superflus
            </label>

            {error && <p className="text-[12px] text-destructive">{error}</p>}
            {result && <ComparisonView result={result.value} tab={tab} onTab={setTab} oldT={result.oldT} newT={result.newT} />}
          </div>
        )}

        <DialogFooter>
          {result && (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  const t = detailTable();
                  if (!t) return;
                  downloadTextFile(suggestExportFilename(t.name, 'csv'), tableToCsvString(t, { delimiter: ';', bom: true, columns: t.columns }), 'text/csv;charset=utf-8;', true);
                }}
              >
                <Download size={13} /> Exporter le détail
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  const t = detailTable();
                  if (!t) return;
                  importTable(t);
                  onOpenChange(false);
                }}
              >
                <Table2 size={13} /> Ouvrir dans un onglet
              </Button>
            </>
          )}
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Fermer
          </Button>
          {other && (
            <Button disabled={!canRun} onClick={() => void run()}>
              {running ? 'Comparaison…' : result ? 'Recomparer' : 'Comparer'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ComparisonView({
  result,
  tab,
  onTab,
  oldT,
  newT,
}: {
  result: ComparisonResult;
  tab: Tab;
  onTab: (t: Tab) => void;
  oldT: EngineTable;
  newT: EngineTable;
}) {
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'modified', label: 'Modifiées', count: result.modified.length },
    { id: 'added', label: 'Ajoutées', count: result.added.length },
    { id: 'removed', label: 'Supprimées', count: result.removed.length },
  ];
  const warnings: string[] = [];
  if (result.duplicateKeys.old + result.duplicateKeys.new > 0) {
    warnings.push(
      `Clés en double (ancienne : ${result.duplicateKeys.old}, nouvelle : ${result.duplicateKeys.new}) — appariées dans l'ordre d'apparition ; ajoutez une colonne clé pour plus de précision.`,
    );
  }
  if (result.onlyInOld.length > 0) warnings.push(`Colonnes disparues : ${result.onlyInOld.join(', ')}.`);
  if (result.onlyInNew.length > 0) warnings.push(`Nouvelles colonnes : ${result.onlyInNew.join(', ')}.`);

  return (
    <div className="space-y-2">
      <p className="text-[12px] text-text-muted">
        {result.unchanged.toLocaleString('fr-FR')} ligne(s) identique(s) · colonnes comparées : {result.comparedColumns.join(', ') || 'aucune'}
      </p>
      {warnings.map((w) => (
        <p key={w} className="text-[11.5px] text-text-muted">
          ⚠ {w}
        </p>
      ))}
      <div className="flex gap-1 border-b border-border">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => onTab(t.id)}
            className={cn('-mb-px border-b-2 px-3 py-1.5 text-[12.5px]', tab === t.id ? 'border-text font-medium text-text' : 'border-transparent text-text-muted')}
          >
            {t.label} ({t.count.toLocaleString('fr-FR')})
          </button>
        ))}
      </div>
      <div className="max-h-[38vh] overflow-auto rounded-md border border-border text-[11.5px]">
        {tab === 'modified' ? (
          <table className="w-full">
            <thead className="sticky top-0 bg-surface-alt text-text-muted">
              <tr>
                <th className="px-2 py-1 text-left font-medium">Clé</th>
                <th className="px-2 py-1 text-left font-medium">Colonne</th>
                <th className="px-2 py-1 text-left font-medium">Avant</th>
                <th className="px-2 py-1 text-left font-medium">Après</th>
              </tr>
            </thead>
            <tbody>
              {result.modified.slice(0, PREVIEW_LIMIT).flatMap((m, i) =>
                m.changes.map((c, j) => (
                  <tr key={`${i}-${j}`} className="border-t border-border">
                    <td className="cell-value px-2 py-1">{j === 0 ? m.key : ''}</td>
                    <td className="px-2 py-1 text-text-muted">{c.column}</td>
                    <td className="cell-value px-2 py-1 text-destructive line-through">{c.oldValue || <span className="cell-empty">vide</span>}</td>
                    <td className="cell-value px-2 py-1 text-validated">{c.newValue || <span className="cell-empty">vide</span>}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        ) : (
          <RowList rows={tab === 'added' ? result.added : result.removed} table={tab === 'added' ? newT : oldT} />
        )}
        {(tab === 'modified' ? result.modified : tab === 'added' ? result.added : result.removed).length > PREVIEW_LIMIT && (
          <p className="px-2 py-1.5 text-text-faint">Aperçu limité à {PREVIEW_LIMIT} lignes — exportez le détail pour tout voir.</p>
        )}
      </div>
    </div>
  );
}

function RowList({ rows, table }: { rows: Row[]; table: EngineTable }) {
  const columns = table.columns.filter((c) => !c.hidden).slice(0, 8);
  if (rows.length === 0) return <p className="px-2 py-3 text-center text-text-faint">Aucune ligne.</p>;
  return (
    <table className="w-full">
      <thead className="sticky top-0 bg-surface-alt text-text-muted">
        <tr>
          {columns.map((c) => (
            <th key={c.id} className="px-2 py-1 text-left font-medium">
              {c.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.slice(0, PREVIEW_LIMIT).map((r) => (
          <tr key={r.id} className="border-t border-border">
            {columns.map((c) => (
              <td key={c.id} className="cell-value max-w-48 truncate px-2 py-1">
                {r.cells[c.id] ?? ''}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
