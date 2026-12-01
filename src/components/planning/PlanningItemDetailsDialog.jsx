import { CalendarDays } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import StatusBadge from '@/components/ui/status-badge';
import { appLocale } from '@/i18n/language';

const CRENEAU_LABELS = { matin: 'Matin', apres_midi: 'Après-midi' };
const CIBLE_LABELS = { '20xx': 'Terminaux 20XX', mobi: 'Terminaux MOBI' };
const TYPE_LABELS = { preventive: 'Préventive', curative: 'Curative' };
const ETAT_TONES = { a_venir: 'info', aujourdhui: 'info', en_retard: 'danger', realisee: 'success', annulee: 'neutral' };

const formatLongDay = (key) => {
  const [y, m, d] = String(key || '').slice(0, 10).split('-').map(Number);
  return y ? new Date(y, m - 1, d).toLocaleDateString(appLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '—';
};

const Field = ({ label, children, translate }) => (children ? (
  <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 px-3 py-2">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="text-sm font-medium text-foreground" translate={translate}>{children}</dd>
  </div>
) : null);

/**
 * Détails d'une intervention du calendrier (planning 20XX, MOBI, campagne), en lecture.
 * @param item  élément du tableau de planning (cf. src/lib/planningBoard.js), ou null
 * @param legend libellés des états
 */
const PlanningItemDetailsDialog = ({ item, legend = [], onClose }) => {
  const raw = item?.raw || {};
  const etatLabel = legend.find((entry) => entry.etat === item?.etat)?.label || item?.etat;
  const consignes = [raw.notes, raw.commentaire].filter(Boolean).join(' — ');
  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" data-planning-details>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CalendarDays className="h-5 w-5 text-primary" /> <span translate="no">{item?.titre}</span></DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-2">
            <span>{`${formatLongDay(item?.date)} · ${CRENEAU_LABELS[item?.creneau] || item?.creneau || ''}`}</span>
            {item ? <StatusBadge tone={ETAT_TONES[item.etat] || 'neutral'}>{etatLabel}</StatusBadge> : null}
          </DialogDescription>
        </DialogHeader>
        {item ? (
          <dl className="grid gap-2 sm:grid-cols-2">
            <Field label="Terminaux">{CIBLE_LABELS[item.cible] || null}</Field>
            <Field label="Type d'intervention">{TYPE_LABELS[raw.type] || null}</Field>
            <Field label="Agence" translate="no">{item.agenceNom}</Field>
            <Field label="Région" translate="no">{item.region}</Field>
            <Field label="Point de vente" translate="no">{item.pointVente || null}</Field>
            <Field label="Terminal" translate="no">{raw.terminal_reference || null}</Field>
            <Field label="Technicien" translate="no">{item.technicienNom}</Field>
            <Field label="Campagne" translate="no">
              {item.campagneNom ? (
                <span className="inline-flex items-center gap-1.5">
                  {item.serie?.bar ? <span className={`h-2.5 w-2.5 rounded-full ${item.serie.bar}`} aria-hidden="true" /> : null}
                  {item.campagneNom}
                </span>
              ) : null}
            </Field>
            <Field label="Zone" translate="no">{item.zoneNom || null}</Field>
            {consignes ? <div className="sm:col-span-2"><Field label="Consignes">{consignes}</Field></div> : null}
          </dl>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

export default PlanningItemDetailsDialog;
