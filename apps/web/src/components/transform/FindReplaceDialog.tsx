import * as React from 'react';
import type { ColumnId, Table as EngineTable } from '@csv-studio/core/engine/types.ts';
import { countFindReplace, type FindReplaceParams } from '@csv-studio/core/engine/operations/findReplace.ts';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Checkbox } from '@/components/ui/checkbox.tsx';
import { ColumnChecklist, Field } from '@/components/transform/fields.tsx';
import { selectClass } from '@/components/transform/fieldUtils.ts';

export function FindReplaceDialog({
  open,
  onOpenChange,
  table,
  initialColumnIds,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: EngineTable;
  initialColumnIds: ColumnId[];
  onConfirm: (params: FindReplaceParams) => void;
}) {
  const [allColumns, setAllColumns] = React.useState(true);
  const [columnIds, setColumnIds] = React.useState<ColumnId[]>([]);
  const [find, setFind] = React.useState('');
  const [replace, setReplace] = React.useState('');
  const [mode, setMode] = React.useState<FindReplaceParams['mode']>('contains');
  const [caseSensitive, setCaseSensitive] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setAllColumns(initialColumnIds.length === 0);
    setColumnIds(initialColumnIds);
    setFind('');
    setReplace('');
    setMode('contains');
    setCaseSensitive(false);
  }, [open, initialColumnIds]);

  const params: FindReplaceParams = { columnIds: allColumns ? [] : columnIds, find, replace, mode, caseSensitive };
  // Aperçu différé : le décompte parcourt toute la table, il ne doit pas bloquer la saisie.
  const deferredKey = React.useDeferredValue(JSON.stringify(params));
  const preview = React.useMemo(() => {
    const p = JSON.parse(deferredKey) as FindReplaceParams;
    if (!open || p.find === '' || (!allColumns && p.columnIds.length === 0)) return null;
    try {
      return countFindReplace(table, p);
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [open, table, deferredKey, allColumns]);

  const valid = find !== '' && (allColumns || columnIds.length > 0) && !(preview && 'error' in preview);

  const submit = () => {
    if (!valid) return;
    onConfirm(params);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Rechercher / remplacer</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Rechercher">
              <Input value={find} onChange={(e) => setFind(e.target.value)} autoFocus className="cell-value" />
            </Field>
            <Field label="Remplacer par" hint={mode === 'regex' ? '$1, $2… = groupes du motif' : 'Vide = supprimer le texte trouvé'}>
              <Input value={replace} onChange={(e) => setReplace(e.target.value)} className="cell-value" />
            </Field>
          </div>
          <Field label="Correspondance">
            <select className={selectClass} value={mode} onChange={(e) => setMode(e.target.value as FindReplaceParams['mode'])}>
              <option value="contains">partout dans la cellule</option>
              <option value="whole">cellule entière uniquement</option>
              <option value="regex">expression régulière</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-[12.5px]">
            <Checkbox checked={caseSensitive} onChange={(e) => setCaseSensitive(e.target.checked)} /> Respecter majuscules / minuscules
          </label>
          <label className="flex items-center gap-2 text-[12.5px]">
            <Checkbox checked={allColumns} onChange={(e) => setAllColumns(e.target.checked)} /> Dans toutes les colonnes
          </label>
          {!allColumns && <ColumnChecklist columns={table.columns} selected={columnIds} onChange={setColumnIds} maxHeight="max-h-32" />}
          {preview && (
            <p className={`text-[12px] ${'error' in preview ? 'text-destructive' : 'text-text-muted'}`}>
              {'error' in preview
                ? preview.error
                : preview.cells === 0
                  ? 'Aucune cellule ne correspond.'
                  : `${preview.cells} cellule(s) modifiée(s) sur ${preview.rows} ligne(s).`}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button disabled={!valid} onClick={submit}>
            Remplacer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
