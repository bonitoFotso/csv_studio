import { useId } from 'react';

type Variant = 'full' | 'mark' | 'wordmark';
type Theme = 'light' | 'dark' | 'auto';

interface CsvStudioLogoProps {
  /** `full` = icône + logotype, `mark` = icône seule, `wordmark` = texte seul */
  variant?: Variant;
  /** `auto` hérite de `currentColor` pour le texte principal */
  theme?: Theme;
  /** Hauteur en px. La largeur suit le ratio. */
  height?: number;
  /** Masque la baseline sous le logotype */
  tagline?: boolean;
  className?: string;
}

const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Inter, sans-serif";

/**
 * Le bloc icône vit dans un repère 48×48.
 * La plaque sombre du bouclier est volontairement fixe : elle garantit le même
 * contraste des cellules sur fond clair comme sur fond sombre.
 */
function Mark({ ids }: { ids: Record<string, string> }) {
  return (
    <g transform="translate(0,-0.5)">
      <path
        d="M24 4 8 10v12c0 10.5 6.8 20.1 16 23 9.2-2.9 16-12.5 16-23V10L24 4Z"
        fill="#0B1220"
        stroke={`url(#${ids.shield})`}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <rect x={16} y={16} width={7} height={7} rx={1.6} fill="#818CF8" />
      <rect x={25} y={16} width={7} height={7} rx={1.6} fill={`url(#${ids.cellA})`} />
      <rect x={16} y={25} width={7} height={7} rx={1.6} fill={`url(#${ids.cellB})`} />
      <rect x={25} y={25} width={7} height={7} rx={1.6} fill="#34D399" />
      {/* Jointure floue : lien pointillé entre deux enregistrements rapprochés */}
      <path
        d="M19.5 19.5 28.5 28.5"
        stroke="#FFFFFF"
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeDasharray="0 3.4"
      />
      <circle cx={19.5} cy={19.5} r={2.3} fill="#FFFFFF" />
      <circle cx={28.5} cy={28.5} r={2.3} fill="#FFFFFF" />
    </g>
  );
}

function Defs({ ids }: { ids: Record<string, string> }) {
  return (
    <defs>
      <linearGradient id={ids.shield} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#818CF8" />
        <stop offset="55%" stopColor="#22D3EE" />
        <stop offset="100%" stopColor="#34D399" />
      </linearGradient>
      <linearGradient id={ids.cellA} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#818CF8" />
        <stop offset="100%" stopColor="#22D3EE" />
      </linearGradient>
      <linearGradient id={ids.cellB} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#22D3EE" />
        <stop offset="100%" stopColor="#34D399" />
      </linearGradient>
    </defs>
  );
}

export function CsvStudioLogo({
  variant = 'full',
  theme = 'auto',
  height = 40,
  tagline = true,
  className,
}: CsvStudioLogoProps) {
  const uid = useId().replace(/[:]/g, '');
  const ids = {
    shield: `cs-shield-${uid}`,
    cellA: `cs-cell-a-${uid}`,
    cellB: `cs-cell-b-${uid}`,
  };

  const ink = theme === 'auto' ? 'currentColor' : theme === 'dark' ? '#F8FAFC' : '#0F172A';
  const accent = theme === 'light' ? '#059669' : '#34D399';
  const muted = theme === 'light' ? '#64748B' : '#94A3B8';

  if (variant === 'mark') {
    return (
      <svg
        viewBox="0 0 48 48"
        height={height}
        width={height}
        fill="none"
        role="img"
        aria-label="CSV Studio"
        className={className}
      >
        <Defs ids={ids} />
        <Mark ids={ids} />
      </svg>
    );
  }

  if (variant === 'wordmark') {
    return (
      <svg
        viewBox="0 0 200 44"
        height={height}
        fill="none"
        role="img"
        aria-label="CSV Studio"
        className={className}
      >
        <text x={0} y={22} fontFamily={FONT} fontWeight={800} fontSize={22} letterSpacing={-0.5} fill={ink}>
          CSV <tspan fill={accent}>Studio</tspan>
        </text>
        {tagline && (
          <text x={0} y={36} fontFamily={FONT} fontWeight={600} fontSize={9.5} letterSpacing={1.6} fill={muted}>
            LOCAL-FIRST DATA ENGINE
          </text>
        )}
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 280 64"
      height={height}
      fill="none"
      role="img"
      aria-label="CSV Studio — local-first data engine"
      className={className}
    >
      <Defs ids={ids} />
      <g transform="translate(8,7.5)">
        <Mark ids={ids} />
      </g>
      <text
        x={68}
        y={tagline ? 32 : 39}
        fontFamily={FONT}
        fontWeight={800}
        fontSize={22}
        letterSpacing={-0.5}
        fill={ink}
      >
        CSV <tspan fill={accent}>Studio</tspan>
      </text>
      {tagline && (
        <text x={68} y={46} fontFamily={FONT} fontWeight={600} fontSize={9.5} letterSpacing={1.6} fill={muted}>
          LOCAL-FIRST DATA ENGINE
        </text>
      )}
    </svg>
  );
}

export default CsvStudioLogo;
