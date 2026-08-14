/**
 * Toujours montée (jamais conditionnelle) pour ne jamais décaler le contenu en dessous : une bande
 * de 3px, transparente au repos, qui ne se colore qu'en cas de calcul en cours. L'ancienne version
 * (busy-indicator.tsx) était insérée/retirée du DOM, ce qui poussait la barre d'outils et le
 * tableau de quelques pixels à chaque déclenchement — visible et désagréable sur un pipeline qui
 * recalcule souvent.
 */
export function TopProgressBar({ active, progress }: { active: boolean; progress?: { done: number; total: number } | null }) {
  const determinate = active && !!progress && progress.total > 0;
  const pct = determinate ? Math.round((progress!.done / progress!.total) * 100) : null;

  return (
    <div className="h-[3px] w-full shrink-0 overflow-hidden bg-transparent">
      {active &&
        (determinate ? (
          <div
            className="h-full bg-gradient-to-r from-accent via-accent-data to-validated transition-[width] duration-200"
            style={{ width: `${pct}%` }}
          />
        ) : (
          <div className="relative h-full w-full">
            <div className="absolute inset-y-0 w-1/3 animate-[busy-slide_1.2s_ease-in-out_infinite] bg-gradient-to-r from-accent via-accent-data to-validated" />
          </div>
        ))}
    </div>
  );
}
