import { BellRing, CalendarClock, Mail, Phone, ShieldAlert, Ticket, Wrench } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/ui/status-badge';
import { ACTION_KINDS, ROLES, ROLE_LABELS, ZONE_ETAT_META, technicienName } from '@/features/zones/zonesModel';
import { formatZoneDate } from '@/hooks/useZonesTechniciens';

/** État d'une zone (À jour, Actions en attente, En retard, Sans technicien, Archivée). */
export const ZoneEtatBadge = ({ etat }) => {
  const meta = ZONE_ETAT_META[etat] || ZONE_ETAT_META.a_jour;
  return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>;
};

export const RoleBadge = ({ role }) => (
  <StatusBadge tone={role === ROLES.REMPLACANT ? 'info' : 'neutral'}>{ROLE_LABELS[role] || ROLE_LABELS.titulaire}</StatusBadge>
);

const initialsOf = (name) => String(name || '').split(' ').filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'T';

/**
 * Technicien et ses coordonnées (appel, e-mail), ou un bouton pour lui envoyer une notification.
 * @param technicien fiche technicien (nom, prenom, telephone, email, photo_url) ; fallbackName si absente
 * @param onNotify   si fourni : seul bouton proposé, « Envoyer une notification »
 */
export const TechnicienContact = ({ technicien, fallbackName, subtitle, actions = true, onNotify = null }) => {
  const name = technicienName(technicien) || fallbackName || 'Technicien';
  return (
    // Avec le bouton de notification : technicien et bouton sur une même ligne, même sur téléphone.
    <div className={onNotify ? 'flex items-center justify-between gap-3' : 'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'}>
      <div className="flex min-w-0 items-center gap-3">
        <Avatar className="h-11 w-11">
          {technicien?.photo_url ? <AvatarImage src={technicien.photo_url} alt={name} /> : null}
          <AvatarFallback>{initialsOf(name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="truncate font-semibold text-foreground" translate="no">{name}</p>
          {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
          {technicien?.telephone ? <p className="text-sm text-muted-foreground" translate="no">{technicien.telephone}</p> : null}
        </div>
      </div>
      {onNotify ? (
        // Bouton compact ; libellé court sur téléphone (« Notifier »), complet au-delà.
        <Button type="button" size="sm" className="h-8 shrink-0 px-3 text-xs sm:text-sm" onClick={onNotify} aria-label="Envoyer une notification">
          <BellRing className="mr-1.5 h-4 w-4" aria-hidden="true" />
          <span className="sm:hidden">Notifier</span>
          <span className="hidden sm:inline">Envoyer une notification</span>
        </Button>
      ) : actions && (technicien?.telephone || technicien?.email) ? (
        <div className="flex flex-wrap gap-2">
          {technicien?.telephone ? (
            <Button asChild size="sm"><a href={`tel:${technicien.telephone.replace(/\s+/g, '')}`}><Phone className="mr-1.5 h-4 w-4" /> Appeler</a></Button>
          ) : null}
          {technicien?.email ? (
            <Button asChild size="sm" variant="outline"><a href={`mailto:${technicien.email}`}><Mail className="mr-1.5 h-4 w-4" /> E-mail</a></Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

/** Période d'une affectation, lisible. */
export const periodText = (row) => (row?.fin
  ? `${formatZoneDate(row.debut, { withTime: true })} → ${formatZoneDate(row.fin, { withTime: true })}`
  : `Depuis le ${formatZoneDate(row?.debut, { withTime: true })}`);

export const ACTION_ICONS = {
  [ACTION_KINDS.TICKET]: Ticket,
  [ACTION_KINDS.PLANNING]: CalendarClock,
  [ACTION_KINDS.PREVENTIVE]: Wrench,
};

/** Une action en attente : icône, titre, détail, badges, boutons. */
export const ActionLine = ({ action, children }) => {
  const Icon = ACTION_ICONS[action.kind] || ShieldAlert;
  const detail = [
    action.kind === ACTION_KINDS.TICKET && action.code ? action.code : null,
    action.reference ? `Terminal ${action.reference}` : null,
    action.agenceNom,
    action.date ? formatZoneDate(action.date) : null,
    action.kind === ACTION_KINDS.TICKET ? (action.assigneNom ? `Assigné à ${action.assigneNom}` : 'Non assigné') : null,
  ].filter(Boolean).join(' · ');
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${action.retard ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'}`}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="font-medium text-foreground">{action.titre}</p>
          {detail ? <p className="text-sm text-muted-foreground">{detail}</p> : null}
          {action.detail ? <p className="text-xs text-muted-foreground">{action.detail}</p> : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {action.retard ? <StatusBadge tone="danger">En retard</StatusBadge> : null}
        {action.kind === ACTION_KINDS.TICKET && action.priorite === 'urgente' ? <StatusBadge tone="warning">Urgent</StatusBadge> : null}
        {children}
      </div>
    </div>
  );
};
