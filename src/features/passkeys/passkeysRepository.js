// Seul accès aux clés d'accès (Supabase Auth, client reçu en argument).

/** L'appareil sait-il vérifier l'utilisateur (empreinte, visage, Windows Hello) ? */
export async function isPasskeyAvailable(win = typeof window !== 'undefined' ? window : undefined) {
  try {
    const credential = win?.PublicKeyCredential;
    if (!credential || !win.isSecureContext) return false;
    if (typeof credential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return true;
    return await credential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function createPasskeysRepository(client) {
  const auth = client.auth;
  return {
    /** Enregistre une clé d'accès pour l'utilisateur connecté (cet appareil). */
    async register() {
      const { data, error } = await auth.registerPasskey();
      if (error) throw error;
      return data;
    },
    /** Connexion par clé d'accès : ouvre une session Supabase. */
    async signIn() {
      const { data, error } = await auth.signInWithPasskey();
      if (error) throw error;
      return data; // { user, session }
    },
    async list() {
      const { data, error } = await auth.passkey.list();
      if (error) throw error;
      return Array.isArray(data) ? data : data?.passkeys || [];
    },
    async rename(passkeyId, friendlyName) {
      const { error } = await auth.passkey.update({ passkeyId, friendlyName });
      if (error) throw error;
    },
    async remove(passkeyId) {
      const { error } = await auth.passkey.delete({ passkeyId });
      if (error) throw error;
    },
  };
}
