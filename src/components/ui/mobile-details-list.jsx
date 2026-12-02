import { ChevronDown } from 'lucide-react';
import StatusBadge from '@/components/ui/status-badge';

/**
 * Liste compacte pour téléphone, à la place d'un tableau large : une ligne par élément
 * (titre, statut, date), les détails se déplient au toucher.
 *
 * @param items     éléments à afficher
 * @param getKey    (item) => clé unique
 * @param title     (item) => texte principal de la ligne
 * @param status    (item) => { label, tone } | null
 * @param date      (item) => texte court (date) ou null
 * @param details   (item) => [[libellé, valeur, valeur secondaire ?], …] (valeurs vides ignorées)
 * @param empty     texte sans élément
 * @param count     texte de pied (nombre d'éléments) ou null
 */
const MobileDetailsList = ({ items, getKey, title, status, date, details, empty, count = null, ...props }) => (
  <div className="space-y-1.5" {...props}>
    {items.length === 0 ? (
      <p className="py-3 text-center text-sm text-muted-foreground">{empty}</p>
    ) : items.map((item) => {
      const badge = status?.(item);
      const rows = (details?.(item) || []).filter(([, value]) => value !== null && value !== undefined && value !== '');
      return (
        <details key={getKey(item)} className="group rounded-lg border border-border bg-card">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{title(item)}</span>
            {badge ? <StatusBadge tone={badge.tone} className="shrink-0 text-xs">{badge.label}</StatusBadge> : null}
            {date?.(item) ? <span className="shrink-0 text-xs text-muted-foreground">{date(item)}</span> : null}
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          {rows.length ? (
            <dl className="grid grid-cols-[auto,minmax(0,1fr)] gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-xs">
              {rows.map(([label, value, secondary]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 break-words text-foreground">
                    {value}
                    {secondary ? <span className="block text-muted-foreground">{secondary}</span> : null}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </details>
      );
    })}
    {items.length && count ? <p className="pt-1 text-center text-xs text-muted-foreground">{count}</p> : null}
  </div>
);

export default MobileDetailsList;
