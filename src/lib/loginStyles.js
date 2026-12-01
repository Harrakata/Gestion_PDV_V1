// Écrans de connexion (tous les espaces) : même gabarit pour les champs et pour les boutons.
// Bouton principal plein, alternative (mot de passe, empreinte, retour) en contour, même largeur.

/** Carte : étroite, marges intérieures réduites (data-login-card : titre de carte normal, pas d'en-tête de page). */
export const LOGIN_CARD_CLASS = 'w-full max-w-xs border-border';
/** En-tête : logo et titre sur une même ligne, description courte dessous. */
export const LOGIN_HEADER_CLASS = 'items-center space-y-1 px-5 pb-3 pt-5 text-center';
export const LOGIN_TITLE_ROW_CLASS = 'flex items-center justify-center gap-2 text-primary';
export const LOGIN_CONTENT_CLASS = 'px-5 pb-5 pt-0';

/** Champ de saisie : centré, resserré (une adresse e-mail longue défile dans le champ). */
export const LOGIN_FIELD_CLASS = 'mx-auto w-full max-w-56';

/** Champ du mot de passe : plus court et plus bas que les autres (cf. .password-field, index.css). */
export const LOGIN_PASSWORD_FIELD_CLASS = 'mx-auto w-full max-w-48';

/** Zone de saisie elle-même (champ et mot de passe) : compacte. */
export const LOGIN_INPUT_CLASS = 'h-8 text-sm';

/** Bouton : centré, largeur commune au bouton principal et à l'alternative. */
export const LOGIN_BUTTON_CLASS = 'mx-auto flex h-8 w-full max-w-44 text-sm';
