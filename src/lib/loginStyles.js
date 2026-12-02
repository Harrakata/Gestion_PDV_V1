// Écrans de connexion (tous les espaces) : même gabarit pour les champs et pour les boutons.
// Identifiant plus large ; mot de passe et bouton d'action plus étroits ; deux actions côte à côte.

/** Carte : étroite, marges intérieures réduites (data-login-card : titre de carte normal, pas d'en-tête de page). */
export const LOGIN_CARD_CLASS = 'w-full max-w-xs border-border';
/** En-tête : logo et titre sur une même ligne, description courte dessous. */
export const LOGIN_HEADER_CLASS = 'items-center space-y-1 px-5 pb-3 pt-5 text-center';
export const LOGIN_TITLE_ROW_CLASS = 'flex items-center justify-center gap-2 text-primary';
export const LOGIN_CONTENT_CLASS = 'px-5 pb-5 pt-0';

/** Champ d'identifiant (e-mail, matricule) : centré. */
export const LOGIN_FIELD_CLASS = 'mx-auto w-full max-w-60';

/** Champ du mot de passe : plus étroit, même largeur que le bouton « Se connecter ». */
export const LOGIN_PASSWORD_FIELD_CLASS = 'mx-auto w-full max-w-52';

/** Zone de saisie : 32 px de haut partout (hauteur aussi réglée sur téléphone, cf. index.css). */
export const LOGIN_INPUT_CLASS = 'h-8 text-sm';

/** Bouton d'action (Se connecter, Continuer, Vérifier) : largeur du champ du mot de passe. */
export const LOGIN_BUTTON_CLASS = 'mx-auto flex h-8 w-full max-w-52 text-sm';

/** Bouton principal seul (Se connecter, Continuer) : le plus étroit, texte sur une ligne. */
export const LOGIN_SUBMIT_BUTTON_CLASS = 'mx-auto flex h-8 w-full max-w-40 whitespace-nowrap text-sm';

/** Boutons de la connexion rapide (« Utiliser le mot de passe » tient sur une ligne). */
export const LOGIN_WIDE_BUTTON_CLASS = 'mx-auto flex h-8 w-full max-w-60 text-sm';

/** Deux boutons sur une ligne (Annuler / Retour à gauche, action principale à droite) : même hauteur,
 *  texte jamais coupé sur deux lignes (la rangée est un peu plus large que le champ du mot de passe). */
export const LOGIN_ACTIONS_ROW_CLASS = 'mx-auto flex w-full max-w-64 items-center gap-2';
export const LOGIN_ROW_BUTTON_CLASS = 'h-8 min-w-0 flex-1 whitespace-nowrap px-2 text-sm';
