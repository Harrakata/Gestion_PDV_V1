// Connexion par empreinte ou visage (clé d'accès WebAuthn de l'appareil) : règles pures.
// La biométrie reste sur l'appareil ; l'application ne connaît qu'une clé publique (Supabase Auth).

/** Clé de l'appareil : « cet appareil a une clé d'accès pour cet espace » (pour proposer le choix). */
export const PASSKEY_DEVICE_PREFIX = 'gpdv:passkey:';
export const passkeyDeviceKey = (spaceKey) => `${PASSKEY_DEVICE_PREFIX}${spaceKey}`;

/**
 * Mémoire de l'appareil, lue de façon sûre (stockage indisponible ou valeur abîmée → rien).
 * @returns {{ passkeyId?: string, userId: string, label?: string, at: string } | null}
 */
export function readDevicePasskey(storage, spaceKey) {
  try {
    const raw = storage?.getItem(passkeyDeviceKey(spaceKey));
    if (!raw) return null;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && value.userId ? value : null;
  } catch {
    return null;
  }
}

export function writeDevicePasskey(storage, spaceKey, value) {
  try {
    storage?.setItem(passkeyDeviceKey(spaceKey), JSON.stringify({ ...value, at: value.at || new Date().toISOString() }));
  } catch { /* stockage indisponible : le choix ne sera simplement pas proposé */ }
}

export function clearDevicePasskey(storage, spaceKey) {
  try { storage?.removeItem(passkeyDeviceKey(spaceKey)); } catch { /* rien à faire */ }
}

/**
 * Version mobile de l'application : téléphone ou tablette (Android, iPhone, iPad). La connexion par
 * empreinte ou visage n'y est proposée que là ; jamais sur ordinateur (même avec Windows Hello).
 */
export function isMobileDevice(nav) {
  if (nav?.userAgentData && typeof nav.userAgentData.mobile === 'boolean' && nav.userAgentData.mobile) return true;
  const ua = String(nav?.userAgent || '');
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  // iPadOS se présente comme un Mac, mais tactile.
  return /Macintosh/i.test(ua) && Number(nav?.maxTouchPoints) > 1;
}

/** E-mail partiellement masqué pour l'écran de connexion (« ab•••@gmail.com »). */
export function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return '';
  return `${local.slice(0, 2)}•••@${domain}`;
}

/** Nom lisible de l'appareil (« Windows · Chrome »), proposé à l'enregistrement. */
export function deviceLabel(userAgent = '') {
  const ua = String(userAgent);
  const os = /Android/i.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua) ? 'iPhone / iPad'
      : /Windows/i.test(ua) ? 'Windows'
        : /Mac OS X|Macintosh/i.test(ua) ? 'Mac'
          : /Linux/i.test(ua) ? 'Linux' : 'Appareil';
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
      : /Firefox\//.test(ua) ? 'Firefox'
        : /Chrome\//.test(ua) ? 'Chrome'
          : /Safari\//.test(ua) ? 'Safari' : '';
  return browser ? `${os} · ${browser}` : os;
}

/** Message utilisateur pour une erreur de cérémonie WebAuthn ou de Supabase. */
export function passkeyErrorMessage(error) {
  const code = String(error?.code || error?.name || error?.error_code || '');
  const message = String(error?.message || '');
  if (/NotAllowed|ERROR_CEREMONY_ABORTED|AbortError|cancel/i.test(`${code} ${message}`)) return 'Opération annulée ou délai dépassé.';
  if (/InvalidState|already|exists/i.test(`${code} ${message}`)) return 'Cet appareil est déjà enregistré pour ce compte.';
  if (/NotSupported|not supported|SecurityError/i.test(`${code} ${message}`)) return "Cet appareil ou ce navigateur ne permet pas la connexion par empreinte ou visage.";
  if (/challenge_expired/i.test(`${code} ${message}`)) return 'La demande a expiré : réessayez.';
  if (/passkey|webauthn/i.test(`${code} ${message}`) && /disabled|not enabled|not_found|404/i.test(`${code} ${message}`)) {
    return "La connexion par empreinte ou visage n'est pas activée sur le serveur. Contactez l'exploitation.";
  }
  return null;
}
