import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { useWorkspace, type Project } from '@/state/workspace.tsx';

export function ProjectObjectiveDialog({
  project,
  open,
  onOpenChange,
}: {
  project: Project;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { setProjectObjective, addTask, toggleTask, editTask, removeTask } = useWorkspace();
  const [objectiveDraft, setObjectiveDraft] = React.useState(project.objective);
  const [newTask, setNewTask] = React.useState('');

  React.useEffect(() => {
    if (open) setObjectiveDraft(project.objective);
  }, [open, project.objective]);

  const commitObjective = () => {
    if (objectiveDraft !== project.objective) setProjectObjective(project.id, objectiveDraft);
  };

  const submitTask = () => {
    const trimmed = newTask.trim();
    if (!trimmed) return;
    addTask(project.id, trimmed);
    setNewTask('');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Objectif — {project.name}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Ce que ce projet doit produire</label>
            <textarea
              value={objectiveDraft}
              onChange={(e) => setObjectiveDraft(e.target.value)}
              onBlur={commitObjective}
              rows={3}
              placeholder="Ex. les statistiques d'inscription pour la réunion de vendredi"
              className="w-full rounded-md border border-border bg-surface p-2 text-[13px] text-text outline-none focus-visible:border-text-muted"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Tâches — ajustables à tout moment</label>
            {project.tasks.length > 0 && (
              <div className="mb-2 space-y-0.5">
                {project.tasks.map((task) => (
                  <div key={task.id} className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-surface-alt">
                    <input
                      type="checkbox"
                      checked={task.done}
                      onChange={() => toggleTask(project.id, task.id)}
                      className="shrink-0"
                      aria-label={task.done ? 'Marquer non faite' : 'Marquer faite'}
                    />
                    <input
                      value={task.label}
                      onChange={(e) => editTask(project.id, task.id, e.target.value)}
                      className={`flex-1 truncate bg-transparent text-[13px] outline-none ${task.done ? 'text-text-faint line-through' : 'text-text'}`}
                    />
                    <button
                      onClick={() => removeTask(project.id, task.id)}
                      className="shrink-0 rounded p-0.5 text-text-faint opacity-0 hover:bg-surface-alt group-hover:opacity-100"
                      title="Supprimer cette tâche"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <Input
                value={newTask}
                onChange={(e) => setNewTask(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitTask();
                }}
                placeholder="Ajouter une tâche"
                className="h-7"
              />
              <Button size="sm" variant="outline" onClick={submitTask}>
                <Plus size={12} />
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Fermer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
