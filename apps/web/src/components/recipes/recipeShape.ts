import type { Recipe } from '@csv-studio/core/engine/types.ts';

export function isRecipeShape(value: unknown): value is Recipe {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return Array.isArray(r.expectedColumns) && Array.isArray(r.steps) && typeof r.name === 'string';
}
