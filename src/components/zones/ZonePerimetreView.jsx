import { useMemo, useState } from 'react';
import { Building2, ChevronRight, ChevronsDownUp, ChevronsUpDown, Search, Smartphone, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import StatusBadge from '@/components/ui/status-badge';
import { cn } from '@/lib/utils';

const norm = (value) => String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const FILTERS = [
  { value: 'tout', label: 'Tout' },
  { value: 'agences', label: 'Agences' },
  { value: 'pvm', label: 'Points de vente' },
];

/** Ligne d'un point de vente Mobi : code, terminal, comment il est dans la zone. */
const PvmLine = ({ pvm, nested }) => (
  <li className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5 text-sm', nested ? 'pl-9 pr-3' : 'px-3')} data-zone-pvm={pvm.code}>
    <Smartphone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
    <span className="font-medium text-foreground" translate="no">{pvm.code}</span>
    {!nested && pvm.agenceNom ? <span className="text-xs text-muted-foreground" translate="no">{pvm.agenceNom}</span> : null}
    {pvm.terminal ? <span className="text-xs text-muted-foreground" translate="no">{pvm.terminal}</span> : null}
    <span className="ml-auto flex gap-1">
      {pvm.explicit ? <StatusBadge tone="info">Listé</StatusBadge> : <StatusBadge tone="neutral">Par son agence</StatusBadge>}
      {pvm.missing ? <StatusBadge tone="warning">Introuvable</StatusBadge> : null}
    </span>
  </li>
);

/**
 * Périmètre d'une zone, lisible même avec beaucoup d'éléments : résumé, recherche, filtre, et
 * chaque agence avec ses points de vente Mobi (listés ou rattachés par l'agence) ; les points de
 * vente listés dont l'agence n'est pas dans la zone sont regroupés à part.
 * @param elements  éléments du périmètre (zone.elements : agences et points de vente listés)
 * @param agences   agences trouvées de la zone (zone.agences)
 * @param pvms      points de vente Mobi de la zone (zone.pvms, avec explicit)
 */
const ZonePerimetreView = ({ elements = [], agences = [], pvms = [], agenceType, pvmType }) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('tout');
  // Agences dépliées (leurs points de vente visibles) ; repliées par défaut.
  const [expanded, setExpanded] = useState(() => new Set());
  const toggle = (key) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const model = useMemo(() => {
    const agenceRows = elements.filter((row) => row.element_type === agenceType).map((row) => {
      const agence = agences.find((item) => String(item.codePDV).trim() === row.element_cle);
      return {
        key: row.element_cle, code: row.element_cle, nom: agence?.nom || row.element_nom || row.element_cle,
        region: agence?.region || '', secteur: agence?.secteur || '', missing: !agence, pvms: [],
      };
    }).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const pvmRows = pvms.map((pvm) => ({
      code: pvm.codePointVente, agenceNom: pvm.agenceNom || '', agenceCode: String(pvm.agenceCodePDV ?? '').trim(), terminal: pvm.terminalReference || '', explicit: Boolean(pvm.explicit), missing: false,
    }));
    // Points de vente listés mais introuvables (clôturés) : gardés, signalés.
    const known = new Set(pvmRows.map((pvm) => norm(pvm.code)));
    elements.filter((row) => row.element_type === pvmType && !known.has(norm(row.element_cle))).forEach((row) => {
      pvmRows.push({ code: row.element_cle, agenceNom: row.agence_nom || '', agenceCode: '', terminal: '', explicit: true, missing: true });
    });
    const byName = new Map(agenceRows.map((row) => [norm(row.nom), row]));
    const byCode = new Map(agenceRows.map((row) => [row.code, row]));
    const autres = [];
    pvmRows.sort((a, b) => String(a.code).localeCompare(String(b.code), 'fr', { numeric: true })).forEach((pvm) => {
      const agence = (pvm.agenceCode && byCode.get(pvm.agenceCode)) || byName.get(norm(pvm.agenceNom));
      if (agence) agence.pvms.push(pvm);
      else autres.push(pvm);
    });
    return { agenceRows, autres, totalPvms: pvmRows.length, listed: pvmRows.filter((pvm) => pvm.explicit).length };
  }, [elements, agences, pvms, agenceType, pvmType]);

  const words = norm(query).split(/\s+/).filter(Boolean);
  const matches = (...values) => words.every((word) => norm(values.join(' ')).includes(word));
  const showPvms = filter !== 'agences';

  const visibleAgences = model.agenceRows
    .map((agence) => {
      const agenceMatch = matches(agence.nom, agence.code, agence.region, agence.secteur);
      const pvmsShown = showPvms ? agence.pvms.filter((pvm) => agenceMatch || matches(pvm.code, pvm.terminal, agence.nom)) : [];
      return { agence, agenceMatch, pvmsShown };
    })
    .filter(({ agenceMatch, pvmsShown }) => (filter === 'pvm' ? pvmsShown.length > 0 : agenceMatch || pvmsShown.length > 0));
  const visibleAutres = showPvms ? model.autres.filter((pvm) => matches(pvm.code, pvm.agenceNom, pvm.terminal)) : [];
  const nothing = visibleAgences.length === 0 && visibleAutres.length === 0;
  // Recherche ou filtre « Points de vente » : les agences concernées s'ouvrent d'elles-mêmes.
  const forcedOpen = Boolean(words.length) || filter === 'pvm';
  const isOpen = (key) => forcedOpen || expanded.has(key);
  const withPvms = model.agenceRows.filter((agence) => agence.pvms.length).map((agence) => agence.key);
  const allOpen = withPvms.length > 0 && withPvms.every((key) => expanded.has(key));

  return (
    <div className="space-y-3" data-zone-perimetre>
      <div className="flex flex-wrap gap-2 text-sm" data-zone-perimetre-resume>
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1 font-medium text-foreground"><Building2 className="h-4 w-4 text-primary" />{`${model.agenceRows.length} agence(s)`}</span>
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1 font-medium text-foreground"><Smartphone className="h-4 w-4 text-primary" />{`${model.totalPvms} point(s) de vente Mobi`}</span>
        <span className="self-center text-xs text-muted-foreground">{`${model.listed} listé(s) · ${model.totalPvms - model.listed} par leur agence`}</span>
      </div>

      <div className="overflow-hidden rounded-xl border border-border">
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/30 p-2.5">
          <div className="relative min-w-[12rem] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher une agence, un point de vente, un terminal..." aria-label="Rechercher dans le périmètre" className="h-9 pl-8 pr-8" />
            {query ? (
              <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => setQuery('')} aria-label="Effacer la recherche">
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
          {showPvms && withPvms.length && !forcedOpen ? (
            <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setExpanded(allOpen ? new Set() : new Set(withPvms))}>
              {allOpen ? <ChevronsDownUp className="mr-1 h-4 w-4" /> : <ChevronsUpDown className="mr-1 h-4 w-4" />} {allOpen ? 'Tout replier' : 'Tout déplier'}
            </Button>
          ) : null}
          <div className="inline-flex overflow-hidden rounded-md border border-input text-xs" role="radiogroup" aria-label="Afficher">
            {FILTERS.map((option, index) => (
              <button key={option.value} type="button" role="radio" aria-checked={filter === option.value} onClick={() => setFilter(option.value)}
                className={cn('px-2.5 py-1.5 font-medium', index > 0 && 'border-l border-input', filter === option.value ? 'bg-primary text-primary-foreground' : 'bg-card text-muted-foreground hover:text-foreground')}>
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto">
          {nothing ? (
            <p className="p-4 text-center text-sm text-muted-foreground">{model.agenceRows.length || model.totalPvms ? 'Aucun élément ne correspond.' : 'Périmètre vide.'}</p>
          ) : (
            <ul className="divide-y divide-border">
              {visibleAgences.map(({ agence, pvmsShown }) => {
                const foldable = showPvms && pvmsShown.length > 0;
                const open = foldable && isOpen(agence.key);
                const header = (
                  <>
                    {foldable ? <ChevronRight className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} /> : <span className="w-4 shrink-0" />}
                    <Building2 className="h-4 w-4 shrink-0 text-primary" />
                    <span className="font-medium text-foreground" translate="no">{agence.nom}</span>
                    <span className="text-xs text-muted-foreground" translate="no">{[agence.code, agence.secteur, agence.region].filter(Boolean).join(' · ')}</span>
                    <span className="ml-auto flex items-center gap-1">
                      {agence.missing ? <StatusBadge tone="warning">Introuvable</StatusBadge> : null}
                      {agence.pvms.length ? <span className="text-xs text-muted-foreground">{`${agence.pvms.length} point(s) de vente`}</span> : null}
                    </span>
                  </>
                );
                return (
                  <li key={agence.key} data-zone-agence={agence.code} data-open={open ? '' : undefined}>
                    {foldable ? (
                      <button type="button" className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 bg-card px-3 py-2 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        onClick={() => toggle(agence.key)} disabled={forcedOpen} aria-expanded={open} aria-label={open ? `Replier ${agence.nom}` : `Déplier ${agence.nom}`}>
                        {header}
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-card px-3 py-2">{header}</div>
                    )}
                    {open ? <ul className="border-t border-border/60 bg-muted/20">{pvmsShown.map((pvm) => <PvmLine key={pvm.code} pvm={pvm} nested />)}</ul> : null}
                  </li>
                );
              })}
              {visibleAutres.length ? (
                <li data-zone-autres>
                  <p className="bg-card px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{`Points de vente listés hors des agences de la zone (${visibleAutres.length})`}</p>
                  <ul className="border-t border-border/60 bg-muted/20">{visibleAutres.map((pvm) => <PvmLine key={pvm.code} pvm={pvm} />)}</ul>
                </li>
              ) : null}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

export default ZonePerimetreView;
