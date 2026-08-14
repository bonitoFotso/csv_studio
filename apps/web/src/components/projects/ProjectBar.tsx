import * as React from 'react';
import { ChevronDown, Plus, Target, Trash2 } from 'lucide-react';
import { useWorkspace } from '@/state/workspace.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.tsx';
import { ProjectObjectiveDialog } from '@/components/projects/ProjectObjectiveDialog.tsx';

/**
 * Regroupe les onglets par objectif : la barre d'onglets (TableTabs, rendue juste en dessous) ne
 * montre jamais que les fichiers du projet actif — changer de projet ici change tout ce qui suit.
 */
export function ProjectBar() {
  const { projects, activeProjectId, tableCountByProject, createProject, renameProject, deleteProject, setActiveProject } = useWorkspace();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [renaming, setRenaming] = React.useState(false);
  const [draftName, setDraftName] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [newName, setNewName] = React.useState('');
  const [objectiveOpen, setObjectiveOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const active = projects.find((p) => p.id === activeProjectId);

  React.useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setCreating(false);
      }
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  if (!active) return null;

  const commitRename = () => {
    setRenaming(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== active.name) renameProject(active.id, trimmed);
    else setDraftName(active.name);
  };

  const submitCreate = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    createProject(trimmed);
    setNewName('');
    setCreating(false);
    setMenuOpen(false);
  };

  const doneCount = active.tasks.filter((t) => t.done).length;
  const tableCount = tableCountByProject[active.id] ?? 0;

  return (
    <div className="flex items-center gap-2 border-b border-border bg-bg px-3 py-1.5">
      <div ref={containerRef} className="relative flex items-center">
        {renaming ? (
          <Input
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') {
                setDraftName(active.name);
                setRenaming(false);
              }
            }}
            className="h-7 w-40"
          />
        ) : (
          <button
            onDoubleClick={(e) => {
              e.stopPropagation();
              setDraftName(active.name);
              setRenaming(true);
            }}
            onClick={() => setMenuOpen((v) => !v)}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-[13px] font-semibold text-text hover:bg-surface-alt"
            title="Changer de projet (double-clic pour renommer)"
          >
            {active.name}
            <ChevronDown size={13} />
          </button>
        )}

        {menuOpen && (
          <div className="absolute left-0 top-full z-20 mt-1 w-56 rounded-md border border-border bg-surface py-1 shadow-lg">
            {projects.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  setActiveProject(p.id);
                  setMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-[12.5px] hover:bg-surface-alt ${
                  p.id === active.id ? 'font-medium text-text' : 'text-text-muted'
                }`}
              >
                <span className="truncate">{p.name}</span>
                <span className="ml-2 shrink-0 text-[11px] text-text-faint">{tableCountByProject[p.id] ?? 0}</span>
              </button>
            ))}
            <div className="my-1 border-t border-border" />
            {creating ? (
              <div className="flex items-center gap-1 px-2 py-1">
                <Input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitCreate();
                    if (e.key === 'Escape') setCreating(false);
                  }}
                  placeholder="Nom du projet"
                  className="h-7"
                />
                <Button size="sm" onClick={submitCreate}>
                  Créer
                </Button>
              </div>
            ) : (
              <button
                onClick={() => setCreating(true)}
                className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[12.5px] text-text-muted hover:bg-surface-alt"
              >
                <Plus size={12} /> Nouveau projet
              </button>
            )}
          </div>
        )}
      </div>

      <Button variant="ghost" size="sm" onClick={() => setObjectiveOpen(true)}>
        <Target size={13} />
        Objectif{active.tasks.length > 0 ? ` · ${doneCount}/${active.tasks.length}` : ''}
      </Button>

      <Button variant="ghost" size="icon" onClick={() => setDeleteOpen(true)} title="Supprimer ce projet">
        <Trash2 size={13} />
      </Button>

      <ProjectObjectiveDialog project={active} open={objectiveOpen} onOpenChange={setObjectiveOpen} />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Supprimer ce projet ?"
        description={
          tableCount > 0
            ? `« ${active.name} » et ${tableCount} onglet(s) qu'il contient seront définitivement supprimés.`
            : `« ${active.name} » sera définitivement supprimé.`
        }
        confirmLabel="Supprimer"
        onConfirm={() => deleteProject(active.id)}
      />
    </div>
  );
}
