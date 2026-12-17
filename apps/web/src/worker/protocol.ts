import type { DedupMode, DuplicateGroup, FuzzyDedupOptions } from '@csv-studio/core/engine/dedupe.ts';
import type { KeyPair, MatchResult } from '@csv-studio/core/engine/join.ts';
import type { FuzzyMatchConfig, FuzzyResolution } from '@csv-studio/core/engine/fuzzyJoin.ts';
import type { LinkedJob, LinkedReplayResult } from '../lib/linkedTables.ts';
import type { DetectedType } from '@csv-studio/core/engine/profile.ts';
import type { ComputedReport } from '@csv-studio/core/engine/reportSpecCompute.ts';
import type { ReportSpec } from '@csv-studio/core/engine/reportSpec.ts';
import type { CompareOptions, ComparisonResult } from '@csv-studio/core/engine/compare.ts';
import type { ColumnId, ColumnMapping, PipelineStep, Row, Table } from '@csv-studio/core/engine/types.ts';

export type WorkerRequest =
  | { kind: 'replay'; requestId: string; sourceTable: Table; steps: PipelineStep[]; cursor: number; auxiliaryTables: Table[]; links: LinkedJob[] }
  | { kind: 'dedupe'; requestId: string; table: Table; keyColumnIds: ColumnId[]; mode: DedupMode; fuzzy?: FuzzyDedupOptions }
  | { kind: 'matchExact'; requestId: string; leftRows: Row[]; rightRows: Row[]; keyPairs: KeyPair[] }
  | { kind: 'matchFuzzy'; requestId: string; leftRows: Row[]; rightRows: Row[]; config: FuzzyMatchConfig }
  | { kind: 'detectTypes'; requestId: string; table: Table }
  | { kind: 'computeReport'; requestId: string; spec: ReportSpec; table: Table; mapping: ColumnMapping }
  | { kind: 'compare'; requestId: string; oldTable: Table; newTable: Table; options: CompareOptions }
  | { kind: 'cancel'; requestId: string };

export type WorkerResponse =
  | { kind: 'replayResult'; requestId: string; result: LinkedReplayResult }
  | { kind: 'dedupeResult'; requestId: string; result: DuplicateGroup[] }
  | { kind: 'matchExactResult'; requestId: string; result: MatchResult[] }
  | { kind: 'matchFuzzyResult'; requestId: string; result: FuzzyResolution }
  | { kind: 'detectTypesResult'; requestId: string; result: Record<ColumnId, DetectedType> }
  | { kind: 'computeReportResult'; requestId: string; result: ComputedReport }
  | { kind: 'compareResult'; requestId: string; result: ComparisonResult }
  | { kind: 'progress'; requestId: string; done: number; total: number }
  | { kind: 'error'; requestId: string; message: string }
  | { kind: 'cancelled'; requestId: string };
