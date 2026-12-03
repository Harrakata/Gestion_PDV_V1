import { useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import StatusBadge from '@/components/ui/status-badge';
import { getExploitationAccessLabel, withSectionHeadings } from '@/lib/exploitationProfiles';

const toneOf = (level) => (level === 'write' ? 'success' : level === 'read' ? 'info' : 'neutral');
const parentKeyOf = (key) => (key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : null);

/**
 * Accès d'un profil : compteurs, puis le détail dépliable dans la ligne. Onglets principaux en gras,
 * sous-onglets en retrait ; un sous-onglet n'affiche son niveau que s'il diffère de son onglet parent.
 */
export default function ProfileAccessSummary({ accessCount, accessibleTabs, permissions = {} }) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const Icon = expanded ? ChevronUp : ChevronDown;
  const rows = useMemo(() => withSectionHeadings(accessibleTabs).map((item) => {
    const level = permissions[item.key];
    const parentKey = parentKeyOf(item.key);
    const parentLevel = parentKey ? permissions[parentKey] : undefined;
    return { ...item, level, showLevel: !parentKey || parentLevel !== level };
  }), [accessibleTabs, permissions]);

  return <div className="min-w-[11rem] max-w-md space-y-1.5 whitespace-normal">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold">
      <span className="text-info-muted-foreground">Lecture : {accessCount.readCount}</span>
      <span className="text-success-muted-foreground">Écriture : {accessCount.writeCount}</span>
      {typeof accessCount.totalCount === 'number' ? (
        <span className="font-medium text-muted-foreground" data-access-total>{`sur ${accessCount.totalCount}`}</span>
      ) : null}
    </div>
    {accessibleTabs.length === 0 ? <p className="text-xs text-muted-foreground">Aucun onglet autorisé.</p> : <>
      <button type="button" aria-expanded={expanded} aria-controls={detailsId} onClick={() => setExpanded((value) => !value)}
        className="flex min-h-7 items-center gap-1.5 rounded-sm text-xs font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
        <Icon className="h-3.5 w-3.5 shrink-0" />
        {expanded ? 'Masquer les accès' : 'Voir les accès'}
        <span className="text-muted-foreground">({accessibleTabs.length})</span>
      </button>
      <div id={detailsId} hidden={!expanded}>
        {expanded && <ul aria-label="Onglets autorisés" tabIndex={0} className="max-h-48 w-full max-w-xs overflow-y-auto overscroll-contain rounded-lg border border-border px-3 py-1.5 text-xs leading-relaxed focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
          {rows.map((item) => {
            const depth = Math.min(item.depth || 0, 3);
            const row = <li key={item.key} className="flex items-baseline gap-2 py-0.5" style={{ paddingLeft: `${depth * 12}px` }}>
              {depth > 0 ? <span className="shrink-0 text-muted-foreground/70" aria-hidden="true">└</span> : null}
              <span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${depth === 0 ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{item.label}</span>
              {item.showLevel ? (
                <StatusBadge plain showDot={false} tone={toneOf(item.level)} className="shrink-0 whitespace-nowrap">{getExploitationAccessLabel(item.level)}</StatusBadge>
              ) : null}
            </li>;
            // Intertitre : menu de Configuration de la section (Utilisateurs, Fonctionnalités).
            return item.showHeading ? [
              <li key={`${item.key}-titre`} className="pt-1 text-xs font-medium text-primary" style={{ paddingLeft: `${depth * 12}px` }}>{item.showHeading}</li>,
              row,
            ] : row;
          })}
        </ul>}
      </div>
    </>}
  </div>;
}
