import * as React from 'react';
import { UploadCloud } from 'lucide-react';
import { fileToTables, IMPORT_ACCEPT } from '@/lib/importFile.ts';
import type { Table } from '@csv-studio/core/engine/types.ts';
import { Button } from '@/components/ui/button.tsx';

export function MiniFileImport({ label, onLoaded }: { label: string; onLoaded: (table: Table) => void }) {
  const [isDragging, setIsDragging] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // Classeur Excel à plusieurs feuilles : la première feuille non vide est utilisée.
  const importFile = async (file: File) => {
    setError(null);
    try {
      const [first] = await fileToTables(file);
      onLoaded(first);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files[0];
        if (file) void importFile(file);
      }}
      className={`flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-5 text-center ${isDragging ? 'border-text bg-surface-alt' : 'border-border'}`}
    >
      <UploadCloud size={18} className="text-text-faint" />
      <p className="text-[12px] text-text">{label}</p>
      <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
        Choisir un fichier
      </Button>
      <p className="text-[10.5px] text-text-faint">CSV ou Excel (.xlsx — première feuille)</p>
      {error && <p className="text-[11.5px] text-destructive">{error}</p>}
      <input
        ref={fileInputRef}
        type="file"
        accept={IMPORT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importFile(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}
