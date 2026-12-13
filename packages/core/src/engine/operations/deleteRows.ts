import type { OperationDefinition, RowId, Table } from '../types.ts';
import { makeReport } from './reportUtil.ts';

export interface DeleteRowsParams {
  rowIds: RowId[];
}

export const deleteRowsDefinition: OperationDefinition<DeleteRowsParams> = {
  type: 'delete_rows',

  apply(table: Table, params: DeleteRowsParams) {
    const toDelete = new Set(params.rowIds);
    const affectedRowIds: RowId[] = [];
    const rows = table.rows.filter((r) => {
      if (!toDelete.has(r.id)) return true;
      affectedRowIds.push(r.id);
      return false;
    });

    return {
      table: { ...table, rows },
      report: makeReport({
        rowsIn: table.rows.length,
        rowsOut: rows.length,
        rowsRemoved: affectedRowIds.length,
        affectedRowIds,
      }),
    };
  },

  toPortable(params, tableBeforeStep) {
    // `rowId` n'a de sens que pour la table du fichier en cours (recréé à chaque import) : on
    // sérialise par position dans la table à cette étape plutôt que par identifiant, uniquement
    // pour que le JSON exporté reste lisible — `rebind` refuse explicitement de rejouer cette
    // étape (voir plus bas), donc cette position n'est jamais réinterprétée. Même approche que
    // edit_cells.ts.
    const rowIndexById = new Map(tableBeforeStep.rows.map((r, i) => [r.id, i]));
    const rowIndexes = params.rowIds.map((id) => rowIndexById.get(id) ?? -1);
    return { params: { rowIndexes }, columnNames: [] };
  },

  // Une suppression manuelle de lignes cible des lignes précises d'un fichier précis — même
  // raisonnement que edit_cells.ts : un nouvel import régénère des RowId frais, donc rejouer
  // cette étape depuis une recette risquerait de supprimer les mauvaises lignes. Refus explicite.
  rebind(): never {
    throw new Error(
      "L'étape « Supprimer des lignes » ne peut pas être rejouée depuis une recette : les lignes supprimées appartiennent à ce fichier précis, pas à sa structure. Retire cette étape avant d'enregistrer la recette, ou refais la suppression manuellement sur le nouveau fichier.",
    );
  },
};
