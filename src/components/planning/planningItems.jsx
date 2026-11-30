import { CheckCircle2, Smartphone, Wrench } from 'lucide-react';
import { PLANNING_ETATS, PLANNING_STATUTS, localDate, planningEtat } from '@/features/mobi/mobiPlanningModel';

// Éléments du tableau de planning (PlanningBoard) pour les plannings MOBI et 20XX.

/** Une couleur de série par campagne : voir campagneSeries (src/lib/planningBoard.js). */
export { SERIE_CLASSES as SERIE_BARS } from '@/lib/planningBoard';

/** Couleurs par état (même code que la Planification 20XX). */
export const PLANNING_LEGEND = [
  { etat: 'a_venir', label: 'À venir', dot: 'bg-primary', pin: 'bg-primary text-primary-foreground' },
  { etat: 'aujourdhui', label: "Aujourd'hui", dot: 'bg-info', pin: 'bg-info text-info-foreground' },
  { etat: 'en_retard', label: 'En retard', dot: 'bg-destructive', pin: 'bg-destructive text-destructive-foreground' },
  { etat: 'realisee', label: 'Réalisée', dot: 'bg-success', pin: 'bg-success text-success-foreground' },
  { etat: 'annulee', label: 'Annulée', dot: 'bg-muted-foreground/60', pin: 'bg-muted-foreground text-background' },
];

/** Ligne de mobi_planning. */
export const mobiPlanningItem = (row, today = localDate()) => {
  const etat = planningEtat(row, today);
  return {
    key: `mobi-${row.id}`,
    date: String(row.date_prevue).slice(0, 10),
    creneau: row.creneau,
    cible: 'mobi',
    titre: `${row.code_point_vente} · ${row.agence_nom}`,
    region: row.region,
    agenceNom: row.agence_nom,
    technicienId: String(row.technicien_id),
    technicienNom: row.technicien_nom,
    pointVente: row.code_point_vente || '',
    campagneId: row.campagne_id ?? null,
    etat,
    recherche: [row.terminal_reference, row.notes].filter(Boolean).join(' '),
    editable: row.statut === PLANNING_STATUTS.PLANIFIEE,
    icon: etat === PLANNING_ETATS.REALISEE ? <CheckCircle2 className="h-2.5 w-2.5" /> : <Smartphone className="h-2.5 w-2.5" />,
    raw: row,
  };
};

/**
 * Ligne de planning_maintenance (20XX) déjà enrichie par buildMaintenancePlanningRows
 * (executionStatus : planifiee, effectuee, non_effectuee, annulee).
 */
export const maintenancePlanningItem = (row, today = localDate()) => {
  const date = String(row.date_planification).slice(0, 10);
  const etat = {
    effectuee: 'realisee', non_effectuee: 'en_retard', annulee: 'annulee',
  }[row.executionStatus] || (date === today ? 'aujourdhui' : date < today ? 'en_retard' : 'a_venir');
  return {
    key: `20xx-${row.id}`,
    date,
    creneau: row.creneau,
    cible: '20xx',
    titre: row.agenceNom || row.agence_nom,
    region: row.regionNom || row.region,
    agenceNom: row.agenceNom || row.agence_nom,
    technicienId: String(row.technicien_id),
    technicienNom: row.technicienNom || row.technicien_label,
    campagneId: row.campagne_id ?? null,
    etat,
    recherche: row.notes || '',
    editable: false,
    icon: etat === 'realisee' ? <CheckCircle2 className="h-2.5 w-2.5" /> : <Wrench className="h-2.5 w-2.5" />,
    raw: row,
  };
};
