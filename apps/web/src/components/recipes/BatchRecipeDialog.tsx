import * as React from 'react';
import { CheckCircle2, AlertTriangle, XCircle, UploadCloud, X } from 'lucide-react';
import { instantiateRecipe, planRecipeForTable, recipeNeedsSecondary, type BatchPlan } from '@csv-studio/core/engine/recipe.ts';
import { suggestExportFilename, tableToCsvString } from '@csv-studio/core/csv.ts';
import { createId } from '@csv-studio/core/engine/ids.ts';
import type { Recipe, Table } from '@csv-studio/core/engine/types.ts';
import { useWorkspace } from '@/state/workspace.tsx';
import { workerClient } from '@/worker/client.ts';
import { downloadBlob } from '@/lib/download.ts';
import { fileToTables, IMPORT_ACCEPT, isImportableFile } from '@/lib/importFile.ts';
import { createZip, uniqueNames, type ZipEntry } from '@/lib/zip.ts';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Checkbox } from '@/components/ui/checkbox.tsx';
import { RecipePicker } from '@/components/recipes/RecipePicker.tsx';
import { cn } from '@/lib/utils.ts';

interface BatchItem {
  key: string;
  table: Table;
  plan: BatchPlan;
}

type ItemStatus = 'ready' | 'approximate' | 'missing';

function statusOf(item: BatchItem): ItemStatus {
  if (item.plan.missing.length > 0) return 'missing';
  if (item.plan.approximate.length > 0) return 'approximate';
  return 'ready';
}

interface RunOutcome {
  name: string;
  ok: boolean;
  detail: string;
}

const encoder = new TextEncoder();

/**
 * Applique une recette à plusieurs fichiers d'un coup. Chaque fichier est remappé sans écran de
 * confirmation (`planRecipeForTable`) : les correspondances de colonnes approchées ne sont
 * appliquées que si l'utilisateur coche la case, un fichier à qui il manque une colonne est écarté.
 * Sortie au choix : un onglet par fichier (pipeline modifiable ensuite) ou une archive .zip des
 * résultats, calculés dans le Worker.
 */
export function BatchRecipeDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { importTable } = useWorkspace();
  const [recipe, setRecipe] = React.useState<Recipe | null>(null);
  const [items, setItems] = React.useState<BatchItem[]>([]);
  const [readErrors, setReadErrors] = React.useState<string[]>([]);
  const [acceptApprox, setAcceptApprox] = React.useState(false);
  const [output, setOutput] = React.useState<'tabs' | 'zip'>('zip');
  const [zipFormat, setZipFormat] = React.useState<'csv' | 'xlsx'>('csv');
  const [progress, setProgress] = React.useState<{ done: number; total: number } | null>(null);
  const [outcomes, setOutcomes] = React.useState<RunOutcome[] | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const cancelRef = React.useRef<(() => void) | null>(null);
  const cancelledRef = React.useRef(false);

  React.useEffect(() => {
    if (!open) return;
    setRecipe(null);
    setItems([]);
    setReadErrors([]);
    setAcceptApprox(false);
    setProgress(null);
    setOutcomes(null);
  }, [open]);

  React.useEffect(
    () => () => {
      cancelledRef.current = true;
      cancelRef.current?.();
    },
    [],
  );

  const addFiles = async (files: FileList | File[]) => {
    if (!recipe) return;
    const errors: string[] = [];
    const added: BatchItem[] = [];
    for (const file of Array.from(files)) {
      if (!isImportableFile(file.name)) {
        errors.push(`« ${file.name} » : format non pris en charge.`);
        continue;
      }
      try {
        for (const table of await fileToTables(file)) added.push({ key: createId(), table, plan: planRecipeForTable(recipe, table) });
      } catch (err) {
        errors.push(`« ${file.name} » : ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    setItems((prev) => [...prev, ...added]);
    setReadErrors(errors);
    setOutcomes(null);
  };

  const runnable = items.filter((it) => {
    const s = statusOf(it);
    return s === 'ready' || (s === 'approximate' && acceptApprox);
  });

  const run = async () => {
    if (!recipe || runnable.length === 0) return;
    cancelledRef.current = false;
    const results: RunOutcome[] = [];
    const prepared = runnable.map((it) => {
      try {
        return { it, pipeline: instantiateRecipe(recipe, it.table, it.plan.mapping).pipeline, error: null };
      } catch (err) {
        return { it, pipeline: null, error: err instanceof Error ? err.message : String(err) };
      }
    });

    if (output === 'tabs') {
      for (const p of prepared) {
        if (p.pipeline) {
          importTable(p.it.table, p.pipeline);
          results.push({ name: p.it.table.name, ok: true, detail: 'ouvert dans un onglet' });
        } else {
          results.push({ name: p.it.table.name, ok: false, detail: p.error ?? 'erreur' });
        }
      }
      setOutcomes(results);
      return;
    }

    const entries: Array<{ name: string; data: Uint8Array }> = [];
    const writeXlsx = zipFormat === 'xlsx' ? (await import('@/lib/xlsx.ts')).writeXlsx : null;
    setProgress({ done: 0, total: prepared.length });
    for (const [i, p] of prepared.entries()) {
      if (cancelledRef.current) return;
      if (!p.pipeline) {
        results.push({ name: p.it.table.name, ok: false, detail: p.error ?? 'erreur' });
        continue;
      }
      const call = workerClient.replay(p.it.table, p.pipeline.steps, p.pipeline.cursor);
      cancelRef.current = call.cancel;
      try {
        const out = (await call.promise).table;
        const data = writeXlsx
          ? new Uint8Array(await writeXlsx(out, out.columns))
          : encoder.encode('﻿' + tableToCsvString(out, { delimiter: ';', bom: true, columns: out.columns }));
        entries.push({ name: `${p.it.table.name}.${zipFormat}`, data });
        results.push({ name: p.it.table.name, ok: true, detail: `${p.it.table.rows.length} → ${out.rows.length} lignes` });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        results.push({ name: p.it.table.name, ok: false, detail: err instanceof Error ? err.message : String(err) });
      } finally {
        cancelRef.current = null;
      }
      setProgress({ done: i + 1, total: prepared.length });
    }
    setProgress(null);
    setOutcomes(results);
    if (entries.length === 0) return;

    const names = uniqueNames(entries.map((e) => e.name.replace(/[\\/:*?"<>|]/g, '_')));
    const zipEntries: ZipEntry[] = entries.map((e, i) => ({ name: names[i], data: e.data }));
    const report = [
      `Recette « ${recipe.name} » appliquée le ${new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Douala' })}`,
      '',
      ...results.map((r) => `${r.ok ? 'OK    ' : 'ÉCHEC '} ${r.name} — ${r.detail}`),
      ...items.filter((it) => !runnable.includes(it)).map((it) => `ÉCARTÉ ${it.table.name} — ${skipReason(it)}`),
    ].join('\n');
    zipEntries.push({ name: '_rapport.txt', data: encoder.encode(report + '\n') });
    const zip = createZip(zipEntries);
    downloadBlob(suggestExportFilename(`recette ${recipe.name}`, 'zip'), new Blob([zip], { type: 'application/zip' }));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Appliquer une recette à plusieurs fichiers</DialogTitle>
        </DialogHeader>

        {!recipe ? (
          <RecipePicker onPick={setRecipe} />
        ) : recipeNeedsSecondary(recipe) ? (
          <div className="space-y-2">
            <p className="text-[12.5px] text-destructive">
              La recette « {recipe.name} » contient un rapprochement ou un ajout de lignes : elle demande un second fichier par étape et ne peut
              pas s'appliquer en lot. Chargez-la plutôt fichier par fichier (« Charger une recette »).
            </p>
            <Button variant="outline" size="sm" onClick={() => setRecipe(null)}>
              Choisir une autre recette
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-md border border-border bg-surface-alt px-2.5 py-1.5 text-[12px]">
              <span>
                Recette : <span className="font-medium text-text">{recipe.name}</span> · {recipe.steps.length} étape(s)
              </span>
              <Button variant="ghost" size="sm" onClick={() => setRecipe(null)} disabled={progress !== null}>
                Changer
              </Button>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                void addFiles(e.dataTransfer.files);
              }}
              className={cn('flex items-center justify-center gap-3 rounded-lg border-2 border-dashed p-4', isDragging ? 'border-text bg-surface-alt' : 'border-border')}
            >
              <UploadCloud size={18} className="text-text-faint" />
              <span className="text-[12px]">Déposez les fichiers (CSV ou Excel)</span>
              <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                Choisir des fichiers
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={IMPORT_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>
            {readErrors.map((e) => (
              <p key={e} className="text-[11.5px] text-destructive">
                {e}
              </p>
            ))}

            {items.length > 0 && (
              <div className="max-h-56 overflow-y-auto rounded-md border border-border">
                {items.map((it) => {
                  const s = statusOf(it);
                  return (
                    <div key={it.key} className="flex items-start gap-2 border-b border-border px-2.5 py-1.5 text-[12px] last:border-b-0">
                      {s === 'ready' ? (
                        <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-validated" />
                      ) : s === 'approximate' ? (
                        <AlertTriangle size={14} className="mt-0.5 shrink-0 text-text-muted" />
                      ) : (
                        <XCircle size={14} className="mt-0.5 shrink-0 text-destructive" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="cell-value truncate font-medium">
                          {it.table.name} <span className="font-normal text-text-faint">· {it.table.rows.length.toLocaleString('fr-FR')} lignes</span>
                        </p>
                        {s !== 'ready' && <p className="text-[11px] text-text-muted">{skipReason(it)}</p>}
                      </div>
                      <button
                        className="text-text-faint hover:text-text"
                        onClick={() => setItems((prev) => prev.filter((x) => x.key !== it.key))}
                        aria-label={`Retirer ${it.table.name}`}
                        disabled={progress !== null}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {items.some((it) => statusOf(it) === 'approximate') && (
              <label className="flex items-center gap-2 text-[12.5px]">
                <Checkbox checked={acceptApprox} onChange={(e) => setAcceptApprox(e.target.checked)} /> Accepter les correspondances de colonnes
                approchées
              </label>
            )}

            <div className="flex flex-wrap gap-4 text-[12.5px]">
              <span className="text-text-muted">Résultat :</span>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={output === 'zip'} onChange={() => setOutput('zip')} /> Une archive .zip
              </label>
              {output === 'zip' && (
                <select
                  value={zipFormat}
                  onChange={(e) => setZipFormat(e.target.value as 'csv' | 'xlsx')}
                  className="h-7 rounded-md border border-border bg-surface px-1.5 text-[12px]"
                >
                  <option value="csv">fichiers CSV (;)</option>
                  <option value="xlsx">fichiers Excel</option>
                </select>
              )}
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={output === 'tabs'} onChange={() => setOutput('tabs')} /> Un onglet par fichier
              </label>
            </div>

            {progress && (
              <p className="text-[12px] text-text-muted">
                Calcul… {progress.done}/{progress.total}
              </p>
            )}
            {outcomes && (
              <div className="rounded-md border border-border p-2 text-[11.5px]">
                {outcomes.map((o) => (
                  <p key={o.name} className={o.ok ? 'text-text' : 'text-destructive'}>
                    {o.ok ? '✓' : '✗'} {o.name} — {o.detail}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Fermer
          </Button>
          {recipe && !recipeNeedsSecondary(recipe) && (
            <Button disabled={runnable.length === 0 || progress !== null} onClick={() => void run()}>
              Appliquer à {runnable.length} fichier{runnable.length > 1 ? 's' : ''}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function skipReason(it: BatchItem): string {
  if (it.plan.missing.length > 0) return `colonne(s) introuvable(s) : ${it.plan.missing.join(', ')}`;
  return `correspondances approchées : ${it.plan.approximate.map((a) => `« ${a.expected} » ← « ${a.actual} »`).join(', ')}`;
}
