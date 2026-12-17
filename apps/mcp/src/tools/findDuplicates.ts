import { computeDuplicateGroups, DEFAULT_FUZZY_DEDUP, type DedupMode, type FuzzyDedupOptions } from '@csv-studio/core/engine/dedupe.ts';
import { loadTableFromCsvFile } from '../csvIo.ts';
import { resolveInWorkdir } from '../workdir.ts';
import { clampSampleCap } from '../bounded.ts';
import { boundRecords } from '../records.ts';
import { resolveExactColumnIds } from '../records.ts';
import { asRecord, optionalBoolean, optionalNumber, optionalString, requireString, requireStringArray } from '../validate.ts';
import { ToolInputError } from '../validate.ts';
import type { ToolContext, ToolDefinition } from './types.ts';

const ROWS_PER_GROUP_SAMPLE = 10;

export const findDuplicatesTool: ToolDefinition = {
  name: 'find_duplicates',
  description:
    "Détecte les groupes de lignes en doublon dans un fichier CSV sur des colonnes-clés données (comparaison exacte, normalisée — casse/accents/ponctuation/espaces ignorés — ou approchée — fautes de frappe, score de ressemblance 0-100 >= threshold). Renvoie les compteurs et un échantillon plafonné de groupes, jamais la table entière.",
  inputSchema: {
    type: 'object',
    required: ['path', 'keyColumns'],
    properties: {
      path: { type: 'string', description: 'Chemin du fichier CSV, relatif au répertoire de travail.' },
      keyColumns: { type: 'array', items: { type: 'string' }, description: 'Noms des colonnes formant la clé de doublon.' },
      mode: { type: 'string', enum: ['exact', 'normalized', 'fuzzy'], description: "Mode de comparaison (défaut 'normalized')." },
      threshold: { type: 'number', description: "Mode 'fuzzy' : ressemblance minimale 0-100 (défaut 85)." },
      tokenized: { type: 'boolean', description: "Mode 'fuzzy' : ordre des mots indifférent (défaut true)." },
      sampleGroups: { type: 'number', description: 'Nombre de groupes à renvoyer en échantillon (défaut 30, plafond 200).' },
    },
  },
  handler(args, ctx: ToolContext) {
    const input = asRecord(args);
    const path = requireString(input, 'path');
    const keyColumns = requireStringArray(input, 'keyColumns');
    const modeRaw = optionalString(input, 'mode') ?? 'normalized';
    if (modeRaw !== 'exact' && modeRaw !== 'normalized' && modeRaw !== 'fuzzy') {
      throw new ToolInputError('"mode" doit être "exact", "normalized" ou "fuzzy".');
    }
    const threshold = optionalNumber(input, 'threshold') ?? DEFAULT_FUZZY_DEDUP.threshold;
    if (threshold < 0 || threshold > 100) throw new ToolInputError('"threshold" doit être compris entre 0 et 100.');
    const mode: DedupMode = modeRaw;
    const cap = clampSampleCap(optionalNumber(input, 'sampleGroups'));

    const absPath = resolveInWorkdir(ctx.workdir, path);
    const table = loadTableFromCsvFile(absPath);
    const keyColumnIds = resolveExactColumnIds(table, keyColumns);

    const fuzzy: FuzzyDedupOptions | undefined =
      mode === 'fuzzy' ? { threshold, tokenized: optionalBoolean(input, 'tokenized', DEFAULT_FUZZY_DEDUP.tokenized) } : undefined;
    const groups = computeDuplicateGroups(table, keyColumnIds, mode, fuzzy);
    const totalDuplicateRows = groups.reduce((sum, g) => sum + g.rows.length, 0);
    const sampledGroups = groups.slice(0, cap);

    return {
      path,
      keyColumns,
      mode,
      ...(fuzzy ? { fuzzy } : {}),
      totalRows: table.rows.length,
      totalGroups: groups.length,
      totalDuplicateRows,
      groupsSample: {
        totalCount: groups.length,
        truncated: groups.length > cap,
        sample: sampledGroups.map((g) => ({
          rowCount: g.rows.length,
          ...(g.score !== undefined ? { score: g.score } : {}),
          rows: boundRecords(table, g.rows, ROWS_PER_GROUP_SAMPLE),
        })),
      },
    };
  },
};
