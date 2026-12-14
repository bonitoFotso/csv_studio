import { getOperationDefinition } from '../registry.ts';
import { getColumnId } from '../table.ts';
import { stepColumnIdFactory } from '../ids.ts';
import type { ApplyContext, OperationType, Table } from '../types.ts';

// Utilitaires partagés par les tests des opérations (jamais importés par le code de production).

export const ctx = (stepId = 'st') => ({ newColumnId: stepColumnIdFactory(stepId) }) as unknown as ApplyContext;

export function cell(table: Table, rowIndex: number, name: string): string {
  return table.rows[rowIndex].cells[getColumnId(table, name)];
}

/** toPortable puis rebind sur la même table doit redonner des params équivalents. */
export function roundTrip<P>(type: OperationType, params: P, table: Table): P {
  const def = getOperationDefinition(type);
  const portable = def.toPortable(params, table, {} as ApplyContext);
  const nameToId = Object.fromEntries(table.columns.map((c) => [c.name, c.id]));
  return def.rebind(portable.params, nameToId) as P;
}
