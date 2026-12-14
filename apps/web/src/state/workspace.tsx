import * as React from 'react';
import { createId } from '@csv-studio/core/engine/ids.ts';
import { createPipeline } from '@csv-studio/core/engine/pipeline.ts';
import type { ColumnId, OperationReport, Pipeline, Table } from '@csv-studio/core/engine/types.ts';
import {
  deleteProject,
  deleteWorkspaceEntry,
  loadProjects,
  loadWorkspace,
  saveActiveId,
  saveActiveProjectId,
  saveProject,
  saveWorkspaceEntry,
  type ProjectTask,
  type StoredProject,
  type StoredWorkspaceEntry,
} from '@/persistence/db.ts';
import { syncWorkspaceEntries } from '@/state/persistWorkspace.ts';
import { workerClient } from '@/worker/client.ts';
import { buildReplayJob, dependencyRefs, dependsOn as dependsOnEntry, refsKey, type BrokenLink, type ReplayJob, type TableLink } from '@/lib/linkedTables.ts';
import type { DisplayFormat } from '@/lib/displayFormat.ts';
import { LoadingScreen } from '@/components/ui/loading-screen.tsx';

export type { ProjectTask };

export interface WorkspaceEntry {
  id: string;
  /** Projet auquel appartient cet onglet — sépare les fichiers d'un objectif de ceux d'un autre. */
  projectId: string;
  displayName: string;
  sourceTable: Table;
  pipeline: Pipeline;
  /** Fichiers de droite importés pour un rapprochement (enrich_join), indexés par leur propre Table.id. */
  auxiliaryTables: Record<string, Table>;
  /**
   * Tables auxiliaires qui suivent un autre onglet (lien vivant), par `Table.id` de la copie
   * stockée dans `auxiliaryTables` — recalculées depuis cet onglet à chaque rejeu, la copie ne
   * servant que de repli s'il a été fermé. Voir `lib/linkedTables.ts`.
   */
  linkedTables: Record<string, TableLink>;
  /** Format d'affichage par colonne (ex. FCFA) — préférence de lecture, jamais appliquée à la donnée ni à l'export. */
  columnFormats: Record<ColumnId, DisplayFormat>;
}

export interface Project {
  id: string;
  name: string;
  objective: string;
  tasks: ProjectTask[];
  /** Dernier onglet actif de ce projet, restauré au retour dessus après avoir travaillé ailleurs. */
  lastActiveEntryId: string | null;
  createdAt: number;
}

interface WorkspaceState {
  entries: Record<string, WorkspaceEntry>;
  order: string[];
  activeId: string | null;
  projects: Record<string, Project>;
  projectOrder: string[];
  activeProjectId: string | null;
}

type Action =
  | { type: 'IMPORT_TABLE'; table: Table; pipeline?: Pipeline }
  | { type: 'RENAME_TABLE'; id: string; name: string }
  | { type: 'CLOSE_TABLE'; id: string }
  | { type: 'SET_ACTIVE'; id: string }
  | { type: 'SET_PIPELINE'; id: string; pipeline: Pipeline }
  | { type: 'SET_AUXILIARY_TABLE'; id: string; table: Table }
  | { type: 'SET_TABLE_LINK'; id: string; auxTableId: string; link: TableLink | null }
  | { type: 'SET_COLUMN_FORMAT'; id: string; columnIds: ColumnId[]; format: DisplayFormat | null }
  | { type: 'CREATE_PROJECT'; name: string }
  | { type: 'RENAME_PROJECT'; id: string; name: string }
  | { type: 'SET_PROJECT_OBJECTIVE'; id: string; objective: string }
  | { type: 'DELETE_PROJECT'; id: string }
  | { type: 'SET_ACTIVE_PROJECT'; id: string }
  | { type: 'ADD_TASK'; projectId: string; label: string }
  | { type: 'TOGGLE_TASK'; projectId: string; taskId: string }
  | { type: 'EDIT_TASK'; projectId: string; taskId: string; label: string }
  | { type: 'REMOVE_TASK'; projectId: string; taskId: string }
  | {
      type: 'HYDRATE';
      entries: StoredWorkspaceEntry[];
      activeId: string | null;
      projects: StoredProject[];
      activeProjectId: string | null;
    };

function freshProject(name = 'Sans titre'): Project {
  return { id: createId(), name, objective: '', tasks: [], lastActiveEntryId: null, createdAt: Date.now() };
}

/** Choisit l'onglet actif d'un projet : `preferred` s'il existe encore et lui appartient, sinon le dernier onglet ouvert de ce projet, sinon aucun. */
function pickActiveId(order: string[], entries: Record<string, WorkspaceEntry>, projectId: string, preferred: string | null): string | null {
  if (preferred && entries[preferred]?.projectId === projectId) return preferred;
  const owned = order.filter((id) => entries[id]?.projectId === projectId);
  return owned.at(-1) ?? null;
}

function reducer(state: WorkspaceState, action: Action): WorkspaceState {
  switch (action.type) {
    case 'HYDRATE': {
      const sortedEntries = [...action.entries].sort((a, b) => a.order - b.order);
      const entries: Record<string, WorkspaceEntry> = {};
      for (const stored of sortedEntries) {
        entries[stored.id] = {
          id: stored.id,
          projectId: stored.projectId,
          displayName: stored.displayName,
          sourceTable: stored.sourceTable,
          pipeline: stored.pipeline,
          auxiliaryTables: stored.auxiliaryTables,
          linkedTables: stored.linkedTables ?? {},
          columnFormats: stored.columnFormats ?? {},
        };
      }
      const order = sortedEntries.map((s) => s.id);

      const sortedProjects = [...action.projects].sort((a, b) => a.order - b.order);
      let projects: Record<string, Project> = {};
      for (const stored of sortedProjects) {
        projects[stored.id] = {
          id: stored.id,
          name: stored.name,
          objective: stored.objective,
          tasks: stored.tasks,
          lastActiveEntryId: stored.lastActiveEntryId,
          createdAt: stored.createdAt,
        };
      }
      let projectOrder = sortedProjects.map((s) => s.id);

      // Aucun projet trouvé (première visite, ou aucun onglet à migrer) : l'app ne doit jamais se
      // retrouver sans projet actif, on en crée un tout de suite.
      if (projectOrder.length === 0) {
        const project = freshProject();
        projects = { [project.id]: project };
        projectOrder = [project.id];
      }

      const activeProjectId = action.activeProjectId && projects[action.activeProjectId] ? action.activeProjectId : projectOrder[0];
      const activeId = pickActiveId(order, entries, activeProjectId, action.activeId);

      return { entries, order, activeId, projects, projectOrder, activeProjectId };
    }
    case 'IMPORT_TABLE': {
      const id = createId();
      const entry: WorkspaceEntry = {
        id,
        projectId: state.activeProjectId!,
        displayName: action.table.name,
        sourceTable: action.table,
        pipeline: action.pipeline ?? createPipeline(action.table.id),
        auxiliaryTables: {},
        linkedTables: {},
        columnFormats: {},
      };
      return {
        ...state,
        entries: { ...state.entries, [id]: entry },
        order: [...state.order, id],
        activeId: id,
      };
    }
    case 'RENAME_TABLE': {
      const entry = state.entries[action.id];
      if (!entry) return state;
      return { ...state, entries: { ...state.entries, [action.id]: { ...entry, displayName: action.name } } };
    }
    case 'CLOSE_TABLE': {
      const closed = state.entries[action.id];
      const { [action.id]: _removed, ...rest } = state.entries;
      const order = state.order.filter((id) => id !== action.id);
      const activeId = state.activeId === action.id && closed ? pickActiveId(order, rest, closed.projectId, null) : state.activeId;
      return { ...state, entries: rest, order, activeId };
    }
    case 'SET_ACTIVE': {
      const entry = state.entries[action.id];
      if (!entry) return state;
      const project = state.projects[entry.projectId];
      const projects = project ? { ...state.projects, [entry.projectId]: { ...project, lastActiveEntryId: action.id } } : state.projects;
      return { ...state, activeId: action.id, projects };
    }
    case 'SET_PIPELINE': {
      const entry = state.entries[action.id];
      if (!entry) return state;
      return { ...state, entries: { ...state.entries, [action.id]: { ...entry, pipeline: action.pipeline } } };
    }
    case 'SET_AUXILIARY_TABLE': {
      const entry = state.entries[action.id];
      if (!entry) return state;
      return {
        ...state,
        entries: { ...state.entries, [action.id]: { ...entry, auxiliaryTables: { ...entry.auxiliaryTables, [action.table.id]: action.table } } },
      };
    }
    case 'SET_TABLE_LINK': {
      const entry = state.entries[action.id];
      if (!entry) return state;
      const { [action.auxTableId]: _previous, ...others } = entry.linkedTables;
      const linkedTables = action.link ? { ...others, [action.auxTableId]: action.link } : others;
      return { ...state, entries: { ...state.entries, [action.id]: { ...entry, linkedTables } } };
    }
    case 'SET_COLUMN_FORMAT': {
      const entry = state.entries[action.id];
      if (!entry) return state;
      const columnFormats = { ...entry.columnFormats };
      for (const columnId of action.columnIds) {
        if (action.format) columnFormats[columnId] = action.format;
        else delete columnFormats[columnId];
      }
      return { ...state, entries: { ...state.entries, [action.id]: { ...entry, columnFormats } } };
    }
    case 'CREATE_PROJECT': {
      const project = freshProject(action.name);
      return {
        ...state,
        projects: { ...state.projects, [project.id]: project },
        projectOrder: [...state.projectOrder, project.id],
        activeProjectId: project.id,
        activeId: null,
      };
    }
    case 'RENAME_PROJECT': {
      const project = state.projects[action.id];
      if (!project) return state;
      return { ...state, projects: { ...state.projects, [action.id]: { ...project, name: action.name } } };
    }
    case 'SET_PROJECT_OBJECTIVE': {
      const project = state.projects[action.id];
      if (!project) return state;
      return { ...state, projects: { ...state.projects, [action.id]: { ...project, objective: action.objective } } };
    }
    case 'SET_ACTIVE_PROJECT': {
      const project = state.projects[action.id];
      if (!project) return state;
      const activeId = pickActiveId(state.order, state.entries, action.id, project.lastActiveEntryId);
      return { ...state, activeProjectId: action.id, activeId };
    }
    case 'DELETE_PROJECT': {
      const { [action.id]: _removedProject, ...restProjects } = state.projects;
      let projectOrder = state.projectOrder.filter((id) => id !== action.id);
      const order = state.order.filter((id) => state.entries[id].projectId !== action.id);
      const entries: Record<string, WorkspaceEntry> = {};
      for (const id of order) entries[id] = state.entries[id];

      let projects = restProjects;
      if (projectOrder.length === 0) {
        const project = freshProject();
        projects = { [project.id]: project };
        projectOrder = [project.id];
      }

      if (state.activeProjectId !== action.id) return { ...state, entries, order, projects, projectOrder };

      const activeProjectId = projectOrder[0];
      const activeId = pickActiveId(order, entries, activeProjectId, projects[activeProjectId].lastActiveEntryId);
      return { entries, order, activeId, projects, projectOrder, activeProjectId };
    }
    case 'ADD_TASK': {
      const project = state.projects[action.projectId];
      if (!project) return state;
      const task: ProjectTask = { id: createId(), label: action.label, done: false };
      return { ...state, projects: { ...state.projects, [action.projectId]: { ...project, tasks: [...project.tasks, task] } } };
    }
    case 'TOGGLE_TASK': {
      const project = state.projects[action.projectId];
      if (!project) return state;
      const tasks = project.tasks.map((t) => (t.id === action.taskId ? { ...t, done: !t.done } : t));
      return { ...state, projects: { ...state.projects, [action.projectId]: { ...project, tasks } } };
    }
    case 'EDIT_TASK': {
      const project = state.projects[action.projectId];
      if (!project) return state;
      const tasks = project.tasks.map((t) => (t.id === action.taskId ? { ...t, label: action.label } : t));
      return { ...state, projects: { ...state.projects, [action.projectId]: { ...project, tasks } } };
    }
    case 'REMOVE_TASK': {
      const project = state.projects[action.projectId];
      if (!project) return state;
      const tasks = project.tasks.filter((t) => t.id !== action.taskId);
      return { ...state, projects: { ...state.projects, [action.projectId]: { ...project, tasks } } };
    }
  }
}

const WorkspaceContext = React.createContext<{ state: WorkspaceState; dispatch: React.Dispatch<Action> } | null>(null);

/** Écritures Dexie non débouncées : réécrire une table de 50 000 lignes à chaque frappe dans un dialogue rendrait l'UI perceptiblement saccadée. */
const PERSIST_DEBOUNCE_MS = 500;

const initialState: WorkspaceState = { entries: {}, order: [], activeId: null, projects: {}, projectOrder: [], activeProjectId: null };

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = React.useReducer(reducer, initialState);
  const [hydrated, setHydrated] = React.useState(false);
  const prevOrderRef = React.useRef<string[]>([]);
  /** Dernière version de chaque entrée réellement écrite (comparaison par référence) — permet de ne réécrire que ce qui a changé, jamais tout l'espace de travail à chaque frappe. */
  const lastPersistedRef = React.useRef<Record<string, WorkspaceEntry | undefined>>({});
  const prevProjectOrderRef = React.useRef<string[]>([]);
  const lastPersistedProjectRef = React.useRef<Record<string, Project | undefined>>({});

  // Restaure l'espace de travail (onglets + projets) depuis IndexedDB au premier montage. Toujours
  // hydraté, même sans aucune donnée existante : HYDRATE crée un premier projet par défaut s'il n'en
  // trouve aucun, pour qu'un `activeProjectId` existe avant le tout premier import.
  React.useEffect(() => {
    void Promise.all([loadWorkspace(), loadProjects()]).then(([workspace, storedProjects]) => {
      dispatch({
        type: 'HYDRATE',
        entries: workspace.entries,
        activeId: workspace.activeId,
        projects: storedProjects.projects,
        activeProjectId: storedProjects.activeProjectId,
      });
      setHydrated(true);
    });
  }, []);

  // Persiste chaque table ouverte (et son pipeline) après hydratation, pour retrouver le travail
  // après fermeture de l'onglet. Débouncée (une frappe qui déclenche plusieurs dispatches
  // rapprochés ne réécrit qu'une fois, après une pause) et différentielle (seules les entrées dont
  // la référence a changé depuis la dernière écriture réelle sont réécrites, pas tout l'espace de
  // travail à chaque dispatch). Un vidage immédiat (non débouncé) a lieu à la fermeture de l'onglet
  // pour ne jamais perdre la dernière modification si elle tombe dans la fenêtre de la debounce.
  React.useEffect(() => {
    if (!hydrated) return;
    const entries = state.entries;
    const order = state.order;

    const flush = () => {
      prevOrderRef.current = syncWorkspaceEntries({ entries, order }, prevOrderRef.current, lastPersistedRef.current, {
        save: (entry, entryOrder) => void saveWorkspaceEntry({ ...entry, order: entryOrder, updatedAt: Date.now() }),
        remove: (id) => void deleteWorkspaceEntry(id),
      });
    };

    const timer = window.setTimeout(flush, PERSIST_DEBOUNCE_MS);
    window.addEventListener('pagehide', flush);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', flush);
    };
  }, [hydrated, state.entries, state.order]);

  // Même logique de persistance (débouncée, différentielle, réutilise `syncWorkspaceEntries` telle
  // quelle) pour les projets — ce ne sont que des enregistrements identifiés par `id` de plus.
  React.useEffect(() => {
    if (!hydrated) return;
    const projects = state.projects;
    const projectOrder = state.projectOrder;

    const flush = () => {
      prevProjectOrderRef.current = syncWorkspaceEntries(
        { entries: projects, order: projectOrder },
        prevProjectOrderRef.current,
        lastPersistedProjectRef.current,
        {
          save: (project, order) => void saveProject({ ...project, order, updatedAt: Date.now() }),
          remove: (id) => void deleteProject(id),
        },
      );
    };

    const timer = window.setTimeout(flush, PERSIST_DEBOUNCE_MS);
    window.addEventListener('pagehide', flush);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', flush);
    };
  }, [hydrated, state.projects, state.projectOrder]);

  React.useEffect(() => {
    if (!hydrated) return;
    void saveActiveId(state.activeId);
  }, [hydrated, state.activeId]);

  React.useEffect(() => {
    if (!hydrated) return;
    void saveActiveProjectId(state.activeProjectId);
  }, [hydrated, state.activeProjectId]);

  const value = React.useMemo(() => ({ state, dispatch }), [state]);

  if (!hydrated) {
    return <LoadingScreen label="Chargement de l'espace de travail…" fullScreen />;
  }

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

function useWorkspaceContext() {
  const ctx = React.useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within a WorkspaceProvider');
  return ctx;
}

export function useWorkspace() {
  const { state, dispatch } = useWorkspaceContext();

  return {
    tables: state.order.filter((id) => state.entries[id].projectId === state.activeProjectId).map((id) => state.entries[id]),
    activeId: state.activeId,
    /** `pipeline` : pipeline déjà prêt (recette appliquée à plusieurs fichiers), sinon pipeline vide. */
    importTable: (table: Table, pipeline?: Pipeline) => dispatch({ type: 'IMPORT_TABLE', table, pipeline }),
    renameTable: (id: string, name: string) => dispatch({ type: 'RENAME_TABLE', id, name }),
    closeTable: (id: string) => dispatch({ type: 'CLOSE_TABLE', id }),
    setActive: (id: string) => dispatch({ type: 'SET_ACTIVE', id }),
    setPipeline: (id: string, pipeline: Pipeline) => dispatch({ type: 'SET_PIPELINE', id, pipeline }),
    setAuxiliaryTable: (id: string, table: Table) => dispatch({ type: 'SET_AUXILIARY_TABLE', id, table }),
    setTableLink: (id: string, auxTableId: string, link: TableLink | null) => dispatch({ type: 'SET_TABLE_LINK', id, auxTableId, link }),
    setColumnFormat: (id: string, columnIds: ColumnId[], format: DisplayFormat | null) => dispatch({ type: 'SET_COLUMN_FORMAT', id, columnIds, format }),
    /** Tous les onglets ouverts, tous projets confondus, dans l'ordre des projets puis des onglets — pour choisir un second fichier parmi eux. */
    allTables: state.projectOrder.flatMap((projectId) =>
      state.order
        .filter((id) => state.entries[id].projectId === projectId)
        .map((id) => ({ entry: state.entries[id], projectId, projectName: state.projects[projectId]?.name ?? '' })),
    ),
    /** Tâche de rejeu d'un onglet, liens vivants résolus — pour calculer la table affichée d'un onglet qui n'est pas l'onglet actif. */
    buildReplayJob: (entryId: string): ReplayJob => buildReplayJob(entryId, state.entries).job,
    /** Vrai si `fromId` dépend (par liens vivants, directement ou non) de `targetId` : le lier à `targetId` créerait un cycle. */
    entryDependsOn: (fromId: string, targetId: string): boolean => dependsOnEntry(state.entries, fromId, targetId),

    projects: state.projectOrder.map((id) => state.projects[id]),
    activeProjectId: state.activeProjectId,
    /** Nombre d'onglets par projet — affiché dans le sélecteur pour repérer un projet vide en un coup d'œil. */
    tableCountByProject: state.order.reduce<Record<string, number>>((acc, id) => {
      const projectId = state.entries[id].projectId;
      acc[projectId] = (acc[projectId] ?? 0) + 1;
      return acc;
    }, {}),
    createProject: (name: string) => dispatch({ type: 'CREATE_PROJECT', name }),
    renameProject: (id: string, name: string) => dispatch({ type: 'RENAME_PROJECT', id, name }),
    setProjectObjective: (id: string, objective: string) => dispatch({ type: 'SET_PROJECT_OBJECTIVE', id, objective }),
    deleteProject: (id: string) => dispatch({ type: 'DELETE_PROJECT', id }),
    setActiveProject: (id: string) => dispatch({ type: 'SET_ACTIVE_PROJECT', id }),
    addTask: (projectId: string, label: string) => dispatch({ type: 'ADD_TASK', projectId, label }),
    toggleTask: (projectId: string, taskId: string) => dispatch({ type: 'TOGGLE_TASK', projectId, taskId }),
    editTask: (projectId: string, taskId: string, label: string) => dispatch({ type: 'EDIT_TASK', projectId, taskId, label }),
    removeTask: (projectId: string, taskId: string) => dispatch({ type: 'REMOVE_TASK', projectId, taskId }),
  };
}

interface CachedReplay {
  /** Clé des références dont dépend ce résultat (onglet + onglets liés), voir `dependencyRefs`. */
  depsKey: string;
  table: Table;
  reportsByIndex: Map<number, OperationReport>;
  /** Tables auxiliaires effectives : copies stockées, sauf celles d'un lien vivant, recalculées. */
  auxiliaryTables: Table[];
  brokenLinks: BrokenLink[];
}

/**
 * Table active + son pipeline + la table affichée (rejouée jusqu'au curseur).
 * Le rejeu tourne dans un Worker (voir `src/worker/`) pour ne jamais geler l'UI sur une grosse table.
 * On garde le dernier résultat connu par onglet : changer d'onglet ou rouvrir un onglet déjà calculé
 * ne redéclenche pas de calcul tant que ni son pipeline ni celui d'un onglet qu'il suit par lien
 * vivant n'a changé (comparaison par référence, `dependencyRefs`).
 */
export function useActiveTable() {
  const { state } = useWorkspaceContext();
  const entry = state.activeId ? state.entries[state.activeId] : null;
  const entryId = entry?.id ?? null;
  const depsKey = entryId ? refsKey(dependencyRefs(entryId, state.entries)) : '';

  const cacheRef = React.useRef(new Map<string, CachedReplay>());
  const [, forceRender] = React.useReducer((c: number) => c + 1, 0);
  const [recalculating, setRecalculating] = React.useState(false);
  const [progress, setProgress] = React.useState<{ done: number; total: number } | null>(null);

  // `state.entries` est lu au moment où `depsKey` change (il en est dérivé) : inutile de le mettre
  // en dépendance, ce qui relancerait le rejeu à chaque modification d'un onglet sans rapport.
  const entriesRef = React.useRef(state.entries);
  entriesRef.current = state.entries;

  React.useEffect(() => {
    if (!entryId) return;
    const cached = cacheRef.current.get(entryId);
    if (cached && cached.depsKey === depsKey) return;

    setRecalculating(true);
    setProgress(null);

    const { job, broken } = buildReplayJob(entryId, entriesRef.current);
    const call = workerClient.replay(job.sourceTable, job.steps, job.cursor, {
      auxiliaryTables: job.auxiliaryTables,
      links: job.links,
      onStepProgress: (done, total) => setProgress({ done, total }),
    });

    call.promise
      .then((result) => {
        const byId = new Map(job.auxiliaryTables.map((t) => [t.id, t]));
        for (const t of result.linkedAuxiliaryTables) byId.set(t.id, t);
        cacheRef.current.set(entryId, {
          depsKey,
          table: result.table,
          reportsByIndex: result.reportsByIndex,
          auxiliaryTables: [...byId.values()],
          brokenLinks: broken,
        });
        setRecalculating(false);
        setProgress(null);
        forceRender();
      })
      .catch((err) => {
        console.error('Échec du rejeu du pipeline', err);
        setRecalculating(false);
        setProgress(null);
      });

    return () => call.cancel();
  }, [entryId, depsKey]);

  if (!entry) return null;
  const cached = cacheRef.current.get(entry.id);
  if (!cached) return null; // premier calcul de cet onglet, pas encore de résultat à afficher

  return {
    entry,
    displayTable: cached.table,
    reportsByIndex: cached.reportsByIndex,
    /** À utiliser plutôt que `entry.auxiliaryTables` (traçabilité, recettes) : tient compte des liens vivants. */
    auxiliaryTables: cached.auxiliaryTables,
    brokenLinks: cached.brokenLinks,
    recalculating,
    progress,
  };
}
