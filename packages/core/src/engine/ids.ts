export function createId(): string {
  return crypto.randomUUID();
}

/** Identifiant d'une colonne créée par une opération : déterministe pendant un rejeu (voir `ApplyContext.newColumnId`), aléatoire sinon. */
export function nextColumnId(ctx?: { newColumnId?: () => string }): string {
  return ctx?.newColumnId?.() ?? createId();
}

/** Générateur `<stepId>:c0`, `<stepId>:c1`… — une instance neuve par étape et par rejeu. */
export function stepColumnIdFactory(stepId: string): () => string {
  let n = 0;
  return () => `${stepId}:c${n++}`;
}
