import * as React from 'react';
import { parseCsvText } from '@csv-studio/core/csv.ts';
import { fileToTables, IMPORT_ACCEPT, isImportableFile } from '@/lib/importFile.ts';
import { createTableFromRows } from '@csv-studio/core/engine/table.ts';
import { useWorkspace } from '@/state/workspace.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { CsvStudioLogo } from '@/components/CsvStudioLogo.tsx';

export function ImportZone({ onImported }: { onImported?: () => void }) {
  const { importTable } = useWorkspace();
  const [isDragging, setIsDragging] = React.useState(false);
  const [pasteOpen, setPasteOpen] = React.useState(false);
  const [pasteText, setPasteText] = React.useState('');
  const [importError, setImportError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const importFiles = async (files: FileList | File[]) => {
    let importedAny = false;
    const errors: string[] = [];
    setImportError(null);
    setLoading(true);
    for (const file of Array.from(files)) {
      if (!isImportableFile(file.name)) {
        errors.push(`« ${file.name} » : format non pris en charge (CSV, TXT ou XLSX).`);
        continue;
      }
      try {
        for (const table of await fileToTables(file)) importTable(table);
        importedAny = true;
      } catch (err) {
        errors.push(`« ${file.name} » : ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    setLoading(false);
    if (errors.length > 0) setImportError(errors.join(' '));
    if (importedAny && errors.length === 0) onImported?.();
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files.length > 0) void importFiles(e.dataTransfer.files);
  };

  const importPastedText = () => {
    if (!pasteText.trim()) return;
    const parsed = parseCsvText(pasteText);
    importTable(createTableFromRows(`table collée ${new Date().toLocaleTimeString('fr-FR', { timeZone: 'Africa/Douala' })}`, parsed.columnNames, parsed.rows));
    setPasteText('');
    setPasteOpen(false);
    onImported?.();
  };

  return (
    <div className="flex h-full flex-col items-center justify-center gap-8 p-8">
      <div className="flex flex-col items-center gap-3">
        <CsvStudioLogo height={44} />
        <Badge variant="validated">100 % local · aucune donnée envoyée sur le réseau</Badge>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
        className={`flex w-full max-w-xl flex-col items-center gap-3 rounded-lg border-2 border-dashed p-10 text-center transition-colors ${
          isDragging ? 'border-text bg-surface-alt' : 'border-border'
        }`}
      >
        <p className="text-sm text-text">Glissez-déposez un ou plusieurs fichiers CSV ou Excel (.xlsx) ici</p>
        <p className="text-xs text-text-muted">ou</p>
        <div className="flex gap-2">
          <Button variant="accent" size="sm" onClick={() => fileInputRef.current?.click()}>
            Choisir des fichiers
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setPasteOpen((v) => !v)}>
            Coller du texte CSV
          </Button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept={IMPORT_ACCEPT}
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void importFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {loading && <p className="text-xs text-text-muted">Lecture du fichier…</p>}
        {importError && <p className="text-xs text-destructive">{importError}</p>}

        {pasteOpen && (
          <div className="mt-2 w-full text-left">
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="nom,prenom,note&#10;Fotso,Bonito,15"
              rows={6}
              className="w-full rounded-md border border-border bg-surface p-2 font-mono text-xs text-text outline-none"
            />
            <div className="mt-2 flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setPasteOpen(false)}>
                Annuler
              </Button>
              <Button size="sm" onClick={importPastedText}>
                Importer
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
