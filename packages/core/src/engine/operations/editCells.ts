import type { ColumnId, OperationDefinition, RowId, Table } from '../types.ts';
import { columnName, makeReport } from './reportUtil.ts';

export interface CellEdit {
  rowId: RowId;
  columnId: ColumnId;
  value: string;
}

export interface EditCellsParams {
  edits: CellEdit[];
}

export const editCellsDefinition: OperationDefinition<EditCellsParams> = {
  type: 'edit_cells',

  apply(table: Table, params: EditCellsParams) {
    const validColumnIds = new Set(table.columns.map((c) => c.id));
    const byRow = new Map<RowId, Map<ColumnId, string>>();
    for (const edit of params.edits) {
      if (!validColumnIds.has(edit.columnId)) throw new Error(`Colonne introuvable: ${edit.columnId}`);
      let forRow = byRow.get(edit.rowId);
      if (!forRow) {
        forRow = new Map();
        byRow.set(edit.rowId, forRow);
      }
      forRow.set(edit.columnId, edit.value);
    }

    let rowsModified = 0;
    const rows = table.rows.map((r) => {
      // Ligne absente de cette table (déjà filtrée/supprimée par une étape précédente) : édition
      // ignorée silencieusement plutôt que de risquer de toucher la mauvaise ligne — jamais de
      // correspondance approximative par position.
      const rowEdits = byRow.get(r.id);
      if (!rowEdits) return r;
      let changed = false;
      const cells = { ...r.cells };
      for (const [columnId, value] of rowEdits) {
        if (cells[columnId] === value) continue;
        cells[columnId] = value;
        changed = true;
      }
      if (!changed) return r;
      rowsModified++;
      return { ...r, cells };
    });

    return {
      table: { ...table, rows },
      report: makeReport({ rowsIn: table.rows.length, rowsOut: rows.length, rowsModified }),
    };
  },

  toPortable(params, tableBeforeStep) {
    // `rowId` n'a de sens que pour la table du fichier en cours (recréé à chaque import) : on
    // sérialise par position dans la table à cette étape plutôt que par identifiant, uniquement
    // pour que le JSON exporté reste lisible — `rebind` refuse explicitement de rejouer cette
    // étape (voir plus bas), donc cette position n'est jamais réinterprétée.
    const rowIndexById = new Map(tableBeforeStep.rows.map((r, i) => [r.id, i]));
    const columnNames = new Set<string>();
    const edits = params.edits.map((e) => {
      const rowIndex = rowIndexById.get(e.rowId) ?? -1;
      const name = columnName(tableBeforeStep, e.columnId);
      columnNames.add(name);
      return { rowIndex, columnName: name, value: e.value };
    });
    return { params: { edits }, columnNames: [...columnNames] };
  },

  // Une édition manuelle de cellule cible des lignes précises d'un fichier précis — contrairement
  // aux autres étapes (structurelles, portables par nom de colonne), elle n'a pas de sens rejouée
  // sur un autre fichier : un nouvel import régénère des RowId frais, et la position de ligne
  // enregistrée ne garantit pas de retomber sur "la bonne" ligne. Refus explicite et immédiat,
  // plutôt qu'un remappage silencieux qui toucherait la mauvaise ligne — même philosophie que le
  // refus explicite d'enrich_join/append_rows dans apps/mcp/src/pipelineRun.ts.
  rebind(): never {
    throw new Error(
      "L'étape « Modifier des cellules » ne peut pas être rejouée depuis une recette : les cellules éditées appartiennent à ce fichier précis, pas à sa structure. Retire cette étape avant d'enregistrer la recette, ou refais les corrections manuellement sur le nouveau fichier.",
    );
  },
};
