import { cn } from '@/lib/utils';

/**
 * Légende des campagnes d'un planning : une pastille par campagne (couleur de série, nom,
 * nombre d'interventions). Un clic filtre le calendrier sur cette campagne ; un second clic
 * remet toutes les campagnes. Rien n'est affiché sans campagne.
 * @param campagnes [{ nom, bar, count }]  (bar : classe de couleur, ex. 'bg-serie-1')
 * @param selected  noms des campagnes filtrées (filtre « campagne » du tableau de planning)
 * @param onChange  (noms) => void
 */
const CampagneLegend = ({ campagnes = [], selected = [], onChange, className = '' }) => {
  if (!campagnes.length) return null;
  const toggle = (nom) => onChange(selected.length === 1 && selected[0] === nom ? [] : [nom]);
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)} role="group" aria-label="Légende des campagnes" data-campagnes-legende>
      <span className="mr-1 text-xs font-medium text-muted-foreground">Campagnes :</span>
      {campagnes.map(({ nom, bar, count }) => {
        const active = selected.includes(nom);
        return (
          <button
            key={nom}
            type="button"
            aria-pressed={active}
            title={active ? 'Afficher toutes les campagnes' : `Afficher seulement ${nom}`}
            onClick={() => toggle(nom)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-xs font-medium transition-colors',
              active ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground',
              selected.length && !active && 'opacity-60',
            )}
            data-campagne-legende={nom}
          >
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${bar}`} aria-hidden="true" />
            <span translate="no">{nom}</span>
            {count != null ? <span className="text-muted-foreground">{count}</span> : null}
          </button>
        );
      })}
    </div>
  );
};

export default CampagneLegend;
