import { useMemo, useState } from 'react';
import { ChevronDown, CornerDownRight, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { ThemeSegmented, ThemeToggle } from '@/components/parametres/SettingControls';
import { t } from '@/i18n/translate';
import { functionalityCounts, groupFunctionalities } from '@/lib/functionalityGroups';

/**
 * Onglet « Fonctionnalités » : une ligne par fonctionnalité (interrupteur à droite), regroupées par
 * domaine, avec recherche et filtre d'état. Les sous-fonctionnalités (écrans concernés) sont
 * rattachées à leur fonctionnalité et ne se règlent que lorsqu'elle est active.
 */
const FunctionalitiesPanel = ({ catalog, values, canWrite, busy, onToggle, renderDetails }) => {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [expanded, setExpanded] = useState(() => new Set());

  const groups = useMemo(() => groupFunctionalities(catalog, values, { query, status, translate: t }), [catalog, values, query, status]);
  const counts = useMemo(() => functionalityCounts(catalog, values), [catalog, values]);
  const toggleExpanded = (key) => setExpanded((previous) => {
    const next = new Set(previous);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  return (
    <div className="space-y-4" data-fonctionnalites>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher une fonctionnalité..." className="pl-9" aria-label="Rechercher une fonctionnalité" />
        </div>
        <div className="flex items-center justify-between gap-3">
          <ThemeSegmented
            ariaLabel="État"
            value={status}
            onChange={setStatus}
            options={[{ value: 'all', label: 'Toutes' }, { value: 'on', label: 'Actives' }, { value: 'off', label: 'Inactives' }]}
          />
          <span className="whitespace-nowrap text-xs text-muted-foreground" data-fonctionnalites-compteur>{counts.active} / {counts.total} actives</span>
        </div>
      </div>

      {groups.length === 0 ? (
        <p className="rounded-lg border border-dashed py-6 text-center text-sm text-muted-foreground">Aucune fonctionnalité ne correspond.</p>
      ) : (
        <div className="gap-4 xl:columns-2">
          {groups.map((group) => (
            <section key={group.key} className="mb-4 break-inside-avoid rounded-xl border bg-background/70" data-groupe-fonctionnalites={group.key}>
              <header className="flex items-center justify-between gap-2 border-b px-4 py-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group.label}</p>
                <span className="text-xs text-muted-foreground">{group.active} / {group.items.length}</span>
              </header>
              <ul className="divide-y divide-border">
                {group.items.map((feature) => {
                  const isOpen = expanded.has(feature.key);
                  const details = renderDetails?.(feature);
                  return (
                    <li key={feature.key} className="px-4 py-3" data-fonctionnalite={feature.key}>
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          className="min-w-0 flex-1 text-left"
                          onClick={() => toggleExpanded(feature.key)}
                          aria-expanded={isOpen}
                        >
                          <span className="flex items-center gap-1.5">
                            <span className={`text-sm font-medium ${feature.on ? 'text-foreground' : 'text-muted-foreground'}`}>{feature.label}</span>
                            <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                          </span>
                          <span className={`text-xs text-muted-foreground ${isOpen ? 'block' : 'line-clamp-1'}`}>{feature.description}</span>
                        </button>
                        <ThemeToggle
                          label={feature.label}
                          checked={feature.on}
                          disabled={busy || !canWrite}
                          onChange={(next) => onToggle(feature, next)}
                        />
                      </div>

                      {isOpen && details ? <div className="mt-3">{details}</div> : null}

                      {feature.children.length > 0 && (
                        <div className="mt-2 space-y-1 rounded-lg bg-muted/40 px-3 py-2" data-sous-fonctionnalites={feature.key}>
                          {!feature.on && (
                            <p className="text-xs text-muted-foreground">Activez « {feature.label} » pour choisir les écrans concernés.</p>
                          )}
                          {feature.children.map((child) => (
                            <div key={child.key} className="flex items-center gap-2" data-fonctionnalite={child.key}>
                              <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                              <div className="min-w-0 flex-1">
                                <p className={`truncate text-xs font-medium ${child.effectiveOn ? 'text-foreground' : 'text-muted-foreground'}`}>{child.label}</p>
                                {isOpen ? <p className="text-xs text-muted-foreground">{child.description}</p> : null}
                              </div>
                              <ThemeToggle
                                label={child.label}
                                checked={child.effectiveOn}
                                disabled={busy || !canWrite || !feature.on}
                                onChange={(next) => onToggle(child, next)}
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};

export default FunctionalitiesPanel;
