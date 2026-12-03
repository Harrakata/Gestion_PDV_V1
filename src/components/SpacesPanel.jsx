import { useMemo, useState } from 'react';
import { ChevronDown, CornerDownRight, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ThemeToggle } from '@/components/parametres/SettingControls';
import { t } from '@/i18n/translate';
import { getEnabledAppSpaceTabs } from '@/lib/exploitationProfiles';

const fold = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const visibleTabs = (tabs) => (tabs || []).filter((tab) => !tab.profileOnly);

/**
 * Onglet « Espaces » : une ligne par espace (accès à l'espace par interrupteur, nombre d'onglets
 * actifs) ; déplier un espace montre ses onglets et sous-onglets, chacun avec son interrupteur.
 * L'espace Exploitation reste toujours disponible (seuls ses onglets se règlent).
 */
const SpacesPanel = ({
  spaces, spaceFeatures, spaceValues, tabValues, exploitationGroups = [], canWrite,
  busySpaces, busyTabs, onToggleSpace, onToggleTab, onBulkTabs, alwaysAvailable = {},
}) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(() => new Set());
  const [openSubtabs, setOpenSubtabs] = useState(() => new Set());
  const toggleIn = (setter) => (key) => setter((previous) => {
    const next = new Set(previous);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const toggleOpen = toggleIn(setOpen);
  const toggleSubtabs = toggleIn(setOpenSubtabs);

  const needle = fold(query.trim());
  const matches = (label) => !needle || fold(label).includes(needle) || fold(t(label)).includes(needle);
  const labelOf = (tab) => tab.spaceLabel || tab.label;
  const tabMatches = (tab) => matches(labelOf(tab)) || visibleTabs(tab.subtabs).some(tabMatches);
  const featureOf = (key) => spaceFeatures.find((feature) => feature.key === key);

  const shown = useMemo(() => spaces
    .map((space) => {
      const tabs = visibleTabs(space.tabs);
      const spaceHit = matches(space.label);
      return { ...space, shownTabs: spaceHit ? tabs : tabs.filter(tabMatches), spaceHit };
    })
    .filter((space) => space.spaceHit || space.shownTabs.length > 0),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [spaces, needle]);

  const counts = useMemo(() => {
    const switchable = spaceFeatures.length;
    const activeSpaces = spaceFeatures.filter((feature) => spaceValues?.[feature.key] !== false).length;
    const totalTabs = spaces.reduce((sum, space) => sum + space.tabs.length, 0);
    const activeTabs = spaces.reduce((sum, space) => sum + getEnabledAppSpaceTabs(tabValues, space.spaceKey).length, 0);
    return { switchable, activeSpaces, totalTabs, activeTabs };
  }, [spaces, spaceFeatures, spaceValues, tabValues]);

  const tabRow = (spaceKey, tab, parentKey = null) => {
    if (tab.fixed) {
      // Menu toujours disponible (sans interrupteur) : c'est là qu'on réactive le reste.
      return (
        <div key={tab.key} className="break-inside-avoid py-1.5" data-onglet={`${spaceKey}:${tab.key}`}>
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-sm text-foreground">{tab.label}</span>
            <span className="shrink-0 text-xs text-muted-foreground">Toujours disponible</span>
          </div>
        </div>
      );
    }
    const fullKey = parentKey ? `${parentKey}.${tab.key}` : tab.key;
    const on = tabValues?.[spaceKey]?.[fullKey] !== false;
    const subtabs = visibleTabs(tab.subtabs);
    const subKey = `${spaceKey}::${fullKey}`;
    const subOpen = openSubtabs.has(subKey) || (needle && subtabs.some(tabMatches));
    return (
      <div key={fullKey} className={parentKey ? '' : 'break-inside-avoid py-1.5'} data-onglet={`${spaceKey}:${fullKey}`}>
        <div className="flex items-center gap-2">
          {parentKey ? <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : null}
          <span className={`min-w-0 flex-1 truncate ${parentKey ? 'text-xs' : 'text-sm'} ${on ? 'text-foreground' : 'text-muted-foreground'}`}>{labelOf(tab)}</span>
          {subtabs.length > 0 ? (
            <button type="button" aria-expanded={Boolean(subOpen)} onClick={() => toggleSubtabs(subKey)} className="flex shrink-0 items-center gap-0.5 rounded px-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground">
              {subtabs.length}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${subOpen ? 'rotate-180' : ''}`} />
            </button>
          ) : null}
          <ThemeToggle label={labelOf(tab)} checked={on} disabled={busyTabs || !canWrite} onChange={(next) => onToggleTab(spaceKey, fullKey, next)} />
        </div>
        {subOpen ? (
          <div className="ml-1 mt-1 space-y-1 rounded-lg bg-muted/40 px-2 py-1.5">
            {(needle ? subtabs.filter(tabMatches) : subtabs).map((subtab) => tabRow(spaceKey, subtab, fullKey))}
          </div>
        ) : null}
      </div>
    );
  };
  const tabColumns = (spaceKey, tabs) => <div className="gap-x-8 md:columns-2">{tabs.map((tab) => tabRow(spaceKey, tab))}</div>;

  return (
    <div className="space-y-4" data-espaces>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un espace ou un onglet..." className="pl-9" aria-label="Rechercher un espace ou un onglet" />
        </div>
        <p className="whitespace-nowrap text-xs text-muted-foreground" data-espaces-compteur>
          {counts.activeSpaces} / {counts.switchable} espaces actifs · {counts.activeTabs} / {counts.totalTabs} onglets actifs
        </p>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed py-6 text-center text-sm text-muted-foreground">Aucun espace ni onglet ne correspond.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border bg-background/70">
          {shown.map((space) => {
            const feature = featureOf(space.spaceKey);
            const spaceOn = !feature || spaceValues?.[space.spaceKey] !== false;
            const isOpen = open.has(space.spaceKey) || Boolean(needle && !space.spaceHit);
            const enabled = getEnabledAppSpaceTabs(tabValues, space.spaceKey).length;
            const grouped = space.spaceKey === 'espace-exploitation' && !needle;
            const groupedPaths = exploitationGroups.flatMap((group) => group.paths);
            return (
              <li key={space.spaceKey} className="px-4 py-3" data-espace={space.spaceKey}>
                <div className="flex items-center gap-3">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => toggleOpen(space.spaceKey)} aria-expanded={isOpen}>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className={`text-sm font-medium ${spaceOn ? 'text-foreground' : 'text-muted-foreground'}`}>{space.label}</span>
                      <span className="text-xs text-muted-foreground">{enabled} / {space.tabs.length} onglets</span>
                      <ChevronDown className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {!feature ? "Toujours disponible : seuls ses onglets se règlent." : spaceOn ? feature.description : 'Espace désactivé : ses onglets s’appliqueront dès sa réactivation.'}
                    </span>
                  </button>
                  {feature ? (
                    <ThemeToggle label={space.label} checked={spaceOn} disabled={busySpaces || !canWrite} onChange={(next) => onToggleSpace(space.spaceKey, next)} />
                  ) : null}
                </div>

                {isOpen ? (
                  <div className="mt-3 space-y-2 border-t pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Onglets</p>
                      <div className="flex gap-1">
                        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onBulkTabs(space.spaceKey, true)} disabled={busyTabs || !canWrite}>Tout activer</Button>
                        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onBulkTabs(space.spaceKey, false)} disabled={busyTabs || !canWrite}>Tout désactiver</Button>
                      </div>
                    </div>
                    {grouped ? (
                      <div className="space-y-3">
                        {[...exploitationGroups, { key: '__autres', label: 'Autres', paths: null }].map((group) => {
                          const groupTabs = group.paths
                            ? group.paths.map((path) => space.shownTabs.find((tab) => tab.key === path)
                              || (alwaysAvailable[path] ? { key: path, label: alwaysAvailable[path], fixed: true } : null)).filter(Boolean)
                            : space.shownTabs.filter((tab) => !groupedPaths.includes(tab.key));
                          if (!groupTabs.length) return null;
                          return (
                            <div key={group.key}>
                              <p className="mb-1 text-xs font-medium text-primary">{group.label}</p>
                              {tabColumns(space.spaceKey, groupTabs)}
                            </div>
                          );
                        })}
                      </div>
                    ) : tabColumns(space.spaceKey, space.shownTabs)}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default SpacesPanel;
