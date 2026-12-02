import { triggerPush } from '@/lib/pushNotifications';
import { isNotifTypeEnabled, isRoleNotifEnabled } from '@/lib/notificationSettings';
import { appLocale } from '@/i18n/language';
import { buildFicheInterventionHtml } from './ficheInterventionHtml';
import { CIBLES, DESTINATAIRES, VALIDATION_ROUTES, ficheParams } from './validationInterventionModel';

// Effets d'une demande de validation : notification push et fiche d'intervention.

const placeOf = (row) => (row?.cible === CIBLES.MOBI
  ? [row.code_point_vente, row.agence_nom].filter(Boolean).join(' · ')
  : [row?.terminal_reference, row?.agence_nom].filter(Boolean).join(' · '));

/**
 * Notification push (au mieux, jamais bloquante).
 * kind : 'demande' | 'rappel' → destinataire ; 'validee' | 'refusee' → technicien.
 */
export function notifyValidation(kind, row) {
  if (!row || !isNotifTypeEnabled('validation_intervention')) return;
  const place = placeOf(row);
  if (kind === 'demande' || kind === 'rappel') {
    const role = row.destinataire_role;
    if (!isRoleNotifEnabled(role)) return;
    // Chef d'agence : celui de l'agence ; guichetière : la personne choisie (sinon personne).
    const target = role === DESTINATAIRES.GUICHETIERE
      ? (row.destinataire_id ? { role, user_id: String(row.destinataire_id) } : null)
      : (row.agence_nom ? { role, agence_nom: row.agence_nom } : null);
    if (!target) return;
    triggerPush(target, {
      title: kind === 'rappel' ? 'Rappel : intervention à valider' : 'Intervention à valider',
      body: [row.technicien_nom, place, row.resume].filter(Boolean).join(' · '),
      url: VALIDATION_ROUTES[role],
      tag: `validation-${row.id}`,
    });
    return;
  }
  if (!row.technicien_id || !isRoleNotifEnabled('technicien')) return;
  triggerPush({ role: 'technicien', user_id: String(row.technicien_id) }, {
    title: kind === 'validee' ? 'Intervention validée' : 'Intervention refusée',
    body: [place, kind === 'refusee' ? row.motif_refus : row.traitee_par_nom].filter(Boolean).join(' · '),
    url: VALIDATION_ROUTES.technicien,
    tag: `validation-${row.id}`,
  });
}

const formatValidationDate = (value = new Date()) => new Intl.DateTimeFormat(appLocale(), { dateStyle: 'full', timeStyle: 'short' }).format(new Date(value));

/**
 * Génère et enregistre la fiche d'une demande validée (complète : contenu et signatures).
 * Renvoie l'adresse de la fiche.
 */
export async function genererFiche(repository, row, { signature = null, signataireNom = '' } = {}) {
  const html = buildFicheInterventionHtml(ficheParams(row, {
    signature,
    signataireNom,
    validationDate: formatValidationDate(row.traitee_le || new Date()),
  }));
  return repository.enregistrerFiche(row, html);
}
