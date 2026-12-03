import { useMemo, useState } from 'react';
import { ChevronDown, Clock, RotateCcw, Save, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ThemeSegmented } from '@/components/parametres/SettingControls';
import { t } from '@/i18n/translate';
import { maxLevelOf } from '@/features/superUtilisateurs/superUtilisateursModel';
import { withSectionHeadings } from '@/lib/exploitationProfiles';

const LEVELS = [
  { value: 'none', label: 'Aucun', title: 'Aucun accès', active: 'bg-destructive-muted text-destructive-muted-foreground' },
  { value: 'read', label: 'Lecture', title: 'Lecture au plus', active: 'bg-warning-muted text-warning-muted-foreground' },
  { value: 'write', label: 'Écriture', title: 'Pas de limite', active: 'bg-card text-primary shadow-soft ring-1 ring-primary/30' },
];
const RANK = { none: 0, read: 1, write: 2 };
const fold = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Choix compact du niveau maximal (les niveaux au-delà du parent ne sont pas proposés). */
const LevelPicker = ({ label, value, max, onChange, disabled }) => (
  <div role="radiogroup" aria-label={`Plafond : ${label}`} className="inline-flex shrink-0 gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5">
    {LEVELS.filter((level) => RANK[level.value] <= RANK[max]).map((level) => {
      const active = value === level.value;
      return (
        <button
          key={level.value}
          type="button"
          role="radio"
          aria-checked={active}
          aria-label={level.label}
          title={level.title}
          disabled={disabled}
          onClick={() => onChange(level.value)}
          className={`h-6 rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${active ? level.active : 'text-muted-foreground hover:text-foreground'}`}
        >
          {level.label}
        </button>
      );
    })}
  </div>
);

/**
 * Plafond des droits que le client peut accorder : groupes du menu repliables, sous-onglets sous
 * leur onglet, niveau maximal par onglet (Aucun, Lecture, Écriture = pas de limite).
 *
 * @param tabItems  onglets et sous-onglets ({ key, label, depth }), dans l'ordre du menu
 * @param groups    groupes du menu (EXPLOITATION_MENU_GROUPS)
 * @param value     plafond { clé: 'none' | 'read' } ; onChange(next)
 */
const PlafondDroitsEditor = ({ tabItems = [], groups = [], value = {}, onChange, dirty, busy, onSave, onCancel }) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const keyOf = (item) => item.key;
  const childrenOf = useMemo(() => {
    const map = new Map();
    tabItems.forEach((item) => map.set(item.key, tabItems.filter((other) => other.depth === item.depth + 1 && other.key.startsWith(`${item.key}.`))));
    return map;
  }, [tabItems]);
  const descendantsOf = (key) => tabItems.filter((item) => item.key.startsWith(`${key}.`));
  const isLimited = (key) => Boolean(value[key]);
  const limitedIn = (key) => isLimited(key) || descendantsOf(key).some((item) => isLimited(item.key));

  const sections = useMemo(() => {
    const grouped = groups.flatMap((group) => group.paths);
    const tops = tabItems.filter((item) => item.depth === 0);
    return [
      ...groups.map((group) => ({ key: group.key, label: group.label, items: group.paths.map((path) => tops.find((item) => item.key === path)).filter(Boolean) })),
      { key: 'autres', label: 'Autres', items: tops.filter((item) => !grouped.includes(item.key)) },
    ].filter((section) => section.items.length);
  }, [tabItems, groups]);

  // Ouverts au départ : les groupes déjà limités.
  const [openGroups, setOpenGroups] = useState(() => new Set(sections.filter((section) => section.items.some((item) => limitedIn(item.key))).map((section) => section.key)));
  const [openRows, setOpenRows] = useState(() => new Set());
  const toggleIn = (setter, key) => setter((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const needle = fold(query.trim());
  const matches = (item) => !needle || fold(item.label).includes(needle) || fold(t(item.label)).includes(needle);
  const visible = (item) => (matches(item) || descendantsOf(item.key).some(matches))
    && (filter === 'all' || limitedIn(item.key));

  const setLevel = (key, level) => {
    const next = { ...value };
    if (level === 'write') delete next[key]; else next[key] = level;
    // Un sous-onglet ne dépasse pas son onglet : limites plus larges retirées.
    descendantsOf(key).forEach((item) => { if (next[item.key] && RANK[next[item.key]] >= RANK[maxLevelOf(key, next)]) delete next[item.key]; });
    onChange(next);
  };
  const setGroup = (section, level) => {
    let next = { ...value };
    section.items.forEach((item) => {
      [item, ...descendantsOf(item.key)].forEach((entry) => { delete next[entry.key]; });
      if (level !== 'write') next = { ...next, [item.key]: level };
    });
    onChange(next);
  };

  const limitedCount = Object.keys(value).length;
  const renderRow = (item) => {
    const parentKey = item.key.split('.').slice(0, -1).join('.');
    const parentMax = parentKey ? maxLevelOf(parentKey, value) : 'write';
    const own = value[item.key] || (RANK[parentMax] < RANK.write ? parentMax : 'write');
    const kids = (childrenOf.get(item.key) || []).filter((child) => !needle || matches(child) || descendantsOf(child.key).some(matches));
    const rowOpen = openRows.has(item.key) || Boolean(needle && kids.length);
    return (
      <div key={item.key} className={item.depth ? 'pl-4' : ''}>
        <div className="flex items-center gap-2 py-1.5" data-plafond={keyOf(item)}>
          <span className={`min-w-0 flex-1 truncate ${item.depth ? 'text-xs' : 'text-sm'} ${isLimited(item.key) ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>{item.label}</span>
          {kids.length ? (
            <button type="button" aria-expanded={rowOpen} onClick={() => toggleIn(setOpenRows, item.key)} className="flex shrink-0 items-center gap-0.5 rounded px-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground">
              {kids.length}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${rowOpen ? 'rotate-180' : ''}`} />
              {!rowOpen && descendantsOf(item.key).some((entry) => isLimited(entry.key)) ? <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" /> : null}
            </button>
          ) : null}
          <LevelPicker label={item.label} value={own} max={parentMax} onChange={(level) => setLevel(item.key, level)} disabled={busy} />
        </div>
        {rowOpen && kids.length ? (
          <div className="border-l border-border pl-1">
            {withSectionHeadings(kids).map((child) => (child.showHeading ? [
              <p key={`${child.key}-titre`} className="pl-4 pt-1.5 text-xs font-medium text-primary">{child.showHeading}</p>,
              renderRow(child),
            ] : renderRow(child)))}
          </div>
        ) : null}
      </div>
    );
  };

  const shown = sections.map((section) => ({ ...section, items: section.items.filter(visible) })).filter((section) => section.items.length);
  return (
    <div className="space-y-4" data-plafond-editeur>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un onglet..." className="pl-9" aria-label="Rechercher un onglet" />
        </div>
        <div className="flex items-center justify-between gap-3">
          <ThemeSegmented ariaLabel="Onglets affichés" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Tous' }, { value: 'limited', label: 'Limités' }]} />
          <span className="whitespace-nowrap text-xs text-muted-foreground" data-plafond-compteur>{limitedCount} limité(s)</span>
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed py-6 text-center text-sm text-muted-foreground">{filter === 'limited' ? 'Aucun onglet limité : le client peut tout accorder.' : 'Aucun onglet ne correspond.'}</p>
      ) : (
        <div className="gap-4 xl:columns-2">
          {shown.map((section) => {
            const open = openGroups.has(section.key) || Boolean(needle) || filter === 'limited';
            const count = section.items.reduce((total, item) => total + [item, ...descendantsOf(item.key)].filter((entry) => isLimited(entry.key)).length, 0);
            return (
              <section key={section.key} className="mb-4 break-inside-avoid rounded-xl border bg-background/70" data-plafond-groupe={section.key}>
                <button type="button" className="flex w-full items-center gap-2 px-4 py-2.5 text-left" aria-expanded={open} onClick={() => toggleIn(setOpenGroups, section.key)}>
                  <span className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{section.label}</span>
                  <span className={`text-xs ${count ? 'font-medium text-warning-muted-foreground' : 'text-muted-foreground'}`}>{count ? `${count} limité(s)` : 'Sans limite'}</span>
                  <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
                {open ? (
                  <div className="border-t px-4 pb-2 pt-1">
                    <div className="flex flex-wrap justify-end gap-1 pb-1">
                      <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setGroup(section, 'read')} disabled={busy}>Tout en lecture</Button>
                      <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setGroup(section, 'none')} disabled={busy}>Tout fermer</Button>
                      <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setGroup(section, 'write')} disabled={busy}>Sans limite</Button>
                    </div>
                    <div className="divide-y divide-border">{section.items.map(renderRow)}</div>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {limitedCount ? <Button type="button" variant="ghost" size="sm" onClick={() => onChange({})} disabled={busy}><RotateCcw className="mr-1.5 h-4 w-4" />Tout réinitialiser</Button> : null}
        {dirty ? <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>Annuler</Button> : null}
        <Button type="button" size="sm" onClick={onSave} disabled={busy || !dirty}>
          {busy ? <Clock className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Enregistrer le plafond
        </Button>
      </div>
    </div>
  );
};

export default PlafondDroitsEditor;
