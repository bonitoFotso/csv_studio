import * as React from 'react';
import { FileJson, Trash2 } from 'lucide-react';
import type { Recipe } from '@csv-studio/core/engine/types.ts';
import { deleteRecipe, listRecipes, type StoredRecipe } from '@/persistence/db.ts';
import { Button } from '@/components/ui/button.tsx';
import { isRecipeShape } from '@/components/recipes/recipeShape.ts';

/** Choisir une recette : parmi celles enregistrées, ou depuis un fichier .json. */
export function RecipePicker({ onPick }: { onPick: (recipe: Recipe) => void }) {
  const [savedRecipes, setSavedRecipes] = React.useState<StoredRecipe[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const jsonInputRef = React.useRef<HTMLInputElement>(null);

  const refreshRecipes = () => void listRecipes().then(setSavedRecipes);
  React.useEffect(refreshRecipes, []);

  const importJsonFile = async (file: File) => {
    setError(null);
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isRecipeShape(parsed)) throw new Error('format inattendu');
      onPick(parsed);
    } catch {
      setError('Ce fichier ne ressemble pas à une recette CSV Studio valide.');
    }
  };

  return (
    <div className="space-y-3">
      {savedRecipes.length > 0 ? (
        <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border">
          {savedRecipes.map((r) => (
            <div key={r.id} className="flex items-center justify-between border-b border-border px-2.5 py-1.5 text-[12.5px] last:border-b-0">
              <div>
                <span className="font-medium text-text">{r.name}</span>
                <span className="ml-2 text-[11px] text-text-faint">{new Date(r.createdAt).toLocaleDateString('fr-FR', { timeZone: 'Africa/Douala' })}</span>
              </div>
              <div className="flex gap-1">
                <Button size="sm" onClick={() => onPick(r.recipe)}>
                  Charger
                </Button>
                <Button size="icon" variant="ghost" onClick={() => void deleteRecipe(r.id).then(refreshRecipes)} title="Supprimer">
                  <Trash2 size={13} />
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[12.5px] text-text-faint">Aucune recette enregistrée pour l'instant.</p>
      )}

      <Button variant="outline" size="sm" onClick={() => jsonInputRef.current?.click()}>
        <FileJson size={14} /> Importer un fichier .json
      </Button>
      {error && <p className="text-[11.5px] text-destructive">{error}</p>}
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importJsonFile(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}
