// Accès à une demande de paiement de gain depuis la procédure de l'agence (page Paiement Gros Gain) :
// aucune liste n'est affichée ; la demande n'apparaît que si son code ET le numéro du ticket gagnant
// sont saisis. L'espace Chef d'agence garde les listes complètes.

/** Identifiant comparable : sans espaces, majuscules (« pgg-2026 … » = « PGG-2026… »). */
export const normalizeDemandeIdentifier = (value) =>
  String(value ?? '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();

/** Les deux identifiants sont renseignés. */
export const canLookupDemande = ({ code, ticket } = {}) =>
  normalizeDemandeIdentifier(code) !== '' && normalizeDemandeIdentifier(ticket) !== '';

/**
 * Demande dont le code et le numéro de ticket correspondent tous deux, sinon null.
 * Une demande sans numéro de ticket enregistré ne peut pas être retrouvée ainsi.
 */
export const findDemandeByIdentifiers = (demandes, { code, ticket } = {}) => {
  if (!canLookupDemande({ code, ticket })) return null;
  const wantedCode = normalizeDemandeIdentifier(code);
  const wantedTicket = normalizeDemandeIdentifier(ticket);
  return (demandes || []).find((demande) =>
    normalizeDemandeIdentifier(demande?.codeDemande) === wantedCode
    && normalizeDemandeIdentifier(demande?.numeroTicketGagnant) === wantedTicket
  ) || null;
};
