import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const norm = (value) => String(value ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const SANS_REGION = 'Sans région';

/** Case à cocher d'un groupe : cochée si tout est choisi, « partielle » si une partie l'est. */
const GroupCheckbox = ({ checked, partial, onChange, label, disabled }) => (
  <input
    type="checkbox"
    className="h-4 w-4 shrink-0 rounded border-input accent-primary"
    checked={checked}
    ref={(element) => { if (element) element.indeterminate = partial && !checked; }}
    onChange={onChange}
    aria-label={label}
    disabled={disabled}
  />
);

/**
 * Choix des agences du périmètre d'une campagne, intégré au formulaire (pas de liste flottante :
 * avec beaucoup d'agences, une liste déroulante était coupée par la fenêtre).
 * Recherche, filtre « sélectionnées », groupes par région (case de groupe), compteur.
 * @param options  perimeterOptions(agences) : { value, label, nom, code, region, secteur }
 * @param value    identifiants choisis
 * @param onChange (identifiants) => void
 */
const AgencesPerimetrePicker = ({ options = [], value = [], onChange, disabled = false }) => {
  const [query, setQuery] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const selected = useMemo(() => new Set(value), [value]);

  const visible = useMemo(() => {
    const words = norm(query).split(/\s+/).filter(Boolean);
    return options.filter((option) => (!onlySelected || selected.has(option.value))
      && words.every((word) => norm(`${option.nom} ${option.code} ${option.region} ${option.secteur}`).includes(word)));
  }, [options, query, onlySelected, selected]);

  const groups = useMemo(() => {
    const byRegion = new Map();
    visible.forEach((option) => {
      const region = option.region || SANS_REGION;
      if (!byRegion.has(region)) byRegion.set(region, []);
      byRegion.get(region).push(option);
    });
    return [...byRegion.entries()]
      .sort(([a], [b]) => (a === SANS_REGION ? 1 : b === SANS_REGION ? -1 : a.localeCompare(b, 'fr')))
      .map(([region, items]) => ({ region, items }));
  }, [visible]);

  const set = (values) => onChange([...new Set(values)]);
  const toggle = (key) => set(selected.has(key) ? value.filter((item) => item !== key) : [...value, key]);
  const setMany = (keys, on) => {
    const wanted = new Set(keys);
    set(on ? [...value, ...keys] : value.filter((item) => !wanted.has(item)));
  };
  const visibleKeys = visible.map((option) => option.value);
  const visibleSelected = visibleKeys.filter((key) => selected.has(key)).length;
  const filtered = Boolean(query.trim()) || onlySelected;

  return (
    <div className="overflow-hidden rounded-xl border border-border" role="group" aria-labelledby="campagne-agences-titre" data-agences-picker>
      <div className="space-y-2 border-b border-border bg-muted/30 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span id="campagne-agences-titre" className="text-sm font-medium text-foreground">Agences du périmètre</span>
          <span className={cn('rounded-pill px-2 py-0.5 text-xs font-semibold', value.length ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')} data-agences-compteur>
            {`${value.length} / ${options.length} agence(s)`}
          </span>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher une agence, un code, une région, un secteur..."
            aria-label="Rechercher une agence"
            className="h-9 pl-8 pr-8"
            disabled={disabled}
          />
          {query ? (
            <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => setQuery('')} aria-label="Effacer la recherche">
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex overflow-hidden rounded-md border border-input text-xs" role="radiogroup" aria-label="Afficher">
            <button type="button" role="radio" aria-checked={!onlySelected} onClick={() => setOnlySelected(false)}
              className={cn('px-2.5 py-1 font-medium', !onlySelected ? 'bg-primary text-primary-foreground' : 'bg-card text-muted-foreground hover:text-foreground')}>
              Toutes
            </button>
            <button type="button" role="radio" aria-checked={onlySelected} onClick={() => setOnlySelected(true)}
              className={cn('border-l border-input px-2.5 py-1 font-medium', onlySelected ? 'bg-primary text-primary-foreground' : 'bg-card text-muted-foreground hover:text-foreground')}>
              {`Sélectionnées (${value.length})`}
            </button>
          </div>
          <div className="ml-auto flex gap-1">
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setMany(visibleKeys, true)} disabled={disabled || !visibleKeys.length || visibleSelected === visibleKeys.length}>
              {filtered ? 'Cocher la liste' : 'Tout cocher'}
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setMany(visibleKeys, false)} disabled={disabled || !visibleSelected}>
              {filtered ? 'Décocher la liste' : 'Tout décocher'}
            </Button>
          </div>
        </div>
      </div>

      <div className="max-h-72 overflow-y-auto" data-agences-liste>
        {groups.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted-foreground">{onlySelected && !value.length ? 'Aucune agence sélectionnée.' : 'Aucune agence ne correspond.'}</p>
        ) : groups.map(({ region, items }) => {
          const keys = items.map((option) => option.value);
          const count = keys.filter((key) => selected.has(key)).length;
          return (
            <section key={region} data-agences-region={region}>
              <div className="sticky top-0 z-10 flex items-center gap-2.5 border-b border-border bg-card px-3 py-1.5">
                <GroupCheckbox checked={count === keys.length} partial={count > 0} onChange={() => setMany(keys, count !== keys.length)} label={`Toutes les agences : ${region}`} disabled={disabled} />
                <span className="flex-1 truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground" translate={region === SANS_REGION ? undefined : 'no'}>{region}</span>
                <span className="text-xs text-muted-foreground">{`${count} / ${keys.length}`}</span>
              </div>
              <ul className="grid gap-px sm:grid-cols-2">
                {items.map((option) => {
                  const checked = selected.has(option.value);
                  return (
                    <li key={option.value}>
                      <label className={cn('flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-muted/50', checked && 'bg-primary/5')} data-agence-option={option.value} data-checked={checked ? '' : undefined}>
                        <input type="checkbox" className="h-4 w-4 shrink-0 rounded border-input accent-primary" checked={checked} onChange={() => toggle(option.value)} disabled={disabled} />
                        <span className="min-w-0 flex-1">
                          <span className={cn('block truncate', checked ? 'font-medium text-foreground' : 'text-foreground')} translate="no">{option.nom}</span>
                          <span className="block truncate text-xs text-muted-foreground" translate="no">{[option.code, option.secteur].filter(Boolean).join(' · ')}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
};

export default AgencesPerimetrePicker;
