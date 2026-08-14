import { CsvStudioLogo } from '@/components/CsvStudioLogo.tsx';

/**
 * Écran de chargement plein bloc (rien à montrer sous les mains tant que le calcul n'a pas
 * produit de résultat) : le repère du logo reste fixe au centre, seul l'anneau de 4 boules tourne
 * autour — jamais l'inverse, sinon le logo devient illisible pendant la rotation.
 */
export function LoadingScreen({ label, fullScreen = false }: { label?: string; fullScreen?: boolean }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-4 ${fullScreen ? 'h-screen' : 'flex-1'}`}>
      <div className="relative h-16 w-16">
        <div className="absolute inset-0 animate-[orbit-spin_1.4s_linear_infinite]">
          <span className="absolute top-0 left-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent" />
          <span className="absolute top-1/2 right-0 h-2.5 w-2.5 translate-x-1/2 -translate-y-1/2 rounded-full bg-accent-data" />
          <span className="absolute bottom-0 left-1/2 h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-validated" />
          <span className="absolute top-1/2 left-0 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent-hover" />
        </div>
        <CsvStudioLogo variant="mark" height={30} className="absolute inset-0 m-auto" />
      </div>
      {label && <p className="text-[13px] text-text-muted">{label}</p>}
    </div>
  );
}
