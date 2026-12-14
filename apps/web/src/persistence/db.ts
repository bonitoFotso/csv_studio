import Dexie, { type EntityTable } from 'dexie';
import type { Pipeline, Recipe, Table } from '@csv-studio/core/engine/types.ts';
import type { TableLink } from '@/lib/linkedTables.ts';
import type { DisplayFormat } from '@/lib/displayFormat.ts';

export interface StoredWorkspaceEntry {
  id: string;
  /** Projet auquel appartient cet onglet — sépare les fichiers d'un objectif de ceux d'un autre. */
  projectId: string;
  displayName: string;
  sourceTable: Table;
  pipeline: Pipeline;
  auxiliaryTables: Record<string, Table>;
  /** Liens vivants vers d'autres onglets (absent sur les onglets enregistrés avant cette fonctionnalité). Champ non indexé : pas de nouvelle version de schéma Dexie. */
  linkedTables?: Record<string, TableLink>;
  /** Formats d'affichage par colonne (absent sur les onglets plus anciens). Non indexé. */
  columnFormats?: Record<string, DisplayFormat>;
  order: number;
  updatedAt: number;
}

export interface ProjectTask {
  id: string;
  label: string;
  done: boolean;
}

export interface StoredProject {
  id: string;
  name: string;
  objective: string;
  tasks: ProjectTask[];
  /** Dernier onglet actif de ce projet, restauré au retour dessus après avoir travaillé ailleurs. */
  lastActiveEntryId: string | null;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface StoredMeta {
  key: string;
  value: string | null;
}

export interface StoredRecipe {
  id: string;
  name: string;
  createdAt: string;
  recipe: Recipe;
}

const db = new Dexie('csv-studio') as Dexie & {
  workspaceEntries: EntityTable<StoredWorkspaceEntry, 'id'>;
  meta: EntityTable<StoredMeta, 'key'>;
  recipes: EntityTable<StoredRecipe, 'id'>;
  projects: EntityTable<StoredProject, 'id'>;
};

db.version(1).stores({
  workspaceEntries: 'id, order',
  meta: 'key',
  recipes: 'id, name',
});

// v2 : introduction des projets (regroupement d'onglets par objectif). Les onglets déjà présents
// n'ont pas de `projectId` avant cette version — on les range tous dans un projet "Sans titre"
// généré ici, pour qu'aucun fichier existant ne disparaisse de la vue au premier chargement après
// la mise à jour.
db.version(2)
  .stores({
    workspaceEntries: 'id, projectId, order',
    meta: 'key',
    recipes: 'id, name',
    projects: 'id, order',
  })
  .upgrade(async (tx) => {
    const entries = await tx.table<StoredWorkspaceEntry>('workspaceEntries').toArray();
    if (entries.length === 0) return;
    const now = Date.now();
    const defaultProject: StoredProject = {
      id: crypto.randomUUID(),
      name: 'Sans titre',
      objective: '',
      tasks: [],
      lastActiveEntryId: null,
      order: 0,
      createdAt: now,
      updatedAt: now,
    };
    await tx.table('projects').put(defaultProject);
    await Promise.all(entries.map((e) => tx.table('workspaceEntries').update(e.id, { projectId: defaultProject.id })));
  });

export async function loadWorkspace(): Promise<{ entries: StoredWorkspaceEntry[]; activeId: string | null }> {
  const entries = await db.workspaceEntries.orderBy('order').toArray();
  const activeMeta = await db.meta.get('activeId');
  return { entries, activeId: activeMeta?.value ?? null };
}

export async function saveWorkspaceEntry(entry: StoredWorkspaceEntry): Promise<void> {
  await db.workspaceEntries.put(entry);
}

export async function deleteWorkspaceEntry(id: string): Promise<void> {
  await db.workspaceEntries.delete(id);
}

export async function saveActiveId(id: string | null): Promise<void> {
  await db.meta.put({ key: 'activeId', value: id });
}

export async function loadProjects(): Promise<{ projects: StoredProject[]; activeProjectId: string | null }> {
  const projects = await db.projects.orderBy('order').toArray();
  const activeMeta = await db.meta.get('activeProjectId');
  return { projects, activeProjectId: activeMeta?.value ?? null };
}

export async function saveProject(project: StoredProject): Promise<void> {
  await db.projects.put(project);
}

export async function deleteProject(id: string): Promise<void> {
  await db.projects.delete(id);
}

export async function saveActiveProjectId(id: string | null): Promise<void> {
  await db.meta.put({ key: 'activeProjectId', value: id });
}

export async function listRecipes(): Promise<StoredRecipe[]> {
  return db.recipes.orderBy('name').toArray();
}

export async function saveRecipe(stored: StoredRecipe): Promise<void> {
  await db.recipes.put(stored);
}

export async function deleteRecipe(id: string): Promise<void> {
  await db.recipes.delete(id);
}
