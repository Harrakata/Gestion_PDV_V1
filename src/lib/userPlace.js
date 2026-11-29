// Lieu de l'utilisateur connecté, affiché dans le menu de son espace sous le nom du client, à la
// place du nom de l'espace : son agence (chef d'agence, guichetière assignée), son secteur (chef de
// secteur) ou sa région (directeur régional).

// Libellé de repli des espaces quand l'agence n'est pas connue (EspaceChefAgencePage,
// EspaceGuichetierePage) : rien à afficher.
const NO_AGENCE = 'Agence non renseignée';

const clean = (value) => {
  const text = String(value || '').trim();
  return text && text !== NO_AGENCE && text !== '—' ? text : '';
};

/** @returns {{ agence: string } | { secteur: string } | { region: string } | null} */
export function userPlace({ agence, secteur, region } = {}) {
  for (const [key, value] of [['agence', agence], ['secteur', secteur], ['region', region]]) {
    const name = clean(value);
    if (name) return { [key]: name };
  }
  return null;
}

// Comparaison sans accents ni casse.
const plain = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

// Le nom porte-t-il déjà son niveau (« Secteur 1 », « Région Nord ») ? Alors pas de préfixe.
export const hasLevelPrefix = (name, level) => {
  const text = plain(name);
  const prefix = plain(level);
  return text === prefix || text.startsWith(`${prefix} `);
};
