import { useEffect, useMemo, useState } from 'react';
import { Fingerprint, KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useFeature } from '@/hooks/useFeatureFlags';
import { supabase } from '@/lib/supabaseClient';
import { describeError } from '@/lib/errors';
import { isMobileDevice, maskEmail, passkeyErrorMessage, readDevicePasskey } from '@/features/passkeys/passkeysModel';
import { createPasskeysRepository, isPasskeyAvailable } from '@/features/passkeys/passkeysRepository';
import { LOGIN_BUTTON_CLASS } from '@/lib/loginStyles';

/**
 * Connexion par empreinte ou visage sur l'écran de connexion d'un espace : disponible si la
 * fonctionnalité est active, sur téléphone ou tablette, que l'appareil sait vérifier l'utilisateur et
 * que cette personne a activé la méthode sur cet appareil (Profil → Sécurité).
 * @param spaceKey   espace (même clé que dans le profil) ; null = jamais disponible
 * @param onSignedIn ({ user, session }) => Promise : la suite habituelle de la connexion (fiche, statut…)
 * @returns {{ available: boolean, busy: boolean, email: string|null, signIn: () => Promise<void> }}
 */
export function usePasskeyLogin(spaceKey, onSignedIn) {
  const featureEnabled = useFeature('connexion-biometrique');
  const enabled = Boolean(spaceKey) && featureEnabled && isMobileDevice(typeof navigator !== 'undefined' ? navigator : null);
  const { toast } = useToast();
  const repository = useMemo(() => createPasskeysRepository(supabase), []);
  const [deviceReady, setDeviceReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const device = useMemo(() => (spaceKey ? readDevicePasskey(typeof localStorage !== 'undefined' ? localStorage : null, spaceKey) : null), [spaceKey]);

  useEffect(() => {
    if (!enabled || !device) return undefined;
    let active = true;
    isPasskeyAvailable().then((value) => { if (active) setDeviceReady(value); });
    return () => { active = false; };
  }, [enabled, device]);

  const signIn = async () => {
    setBusy(true);
    try {
      const data = await repository.signIn();
      if (!data?.user) throw new Error('Connexion refusée.');
      await onSignedIn(data);
    } catch (error) {
      toast({ title: 'Connexion par empreinte ou visage impossible', description: passkeyErrorMessage(error) || describeError(error, 'PasskeyLoginOption'), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  return { available: Boolean(enabled && device && deviceReady), busy, email: device?.email || null, signIn };
}

/**
 * Connexion rapide : « Se connecter » (empreinte ou visage) et, en dessous, l'alternative du mot de
 * passe, au même gabarit. Le compte reconnu (e-mail masqué) est rappelé s'il est connu.
 */
export function PasskeyQuickLogin({ quick, disabled = false, onUsePassword }) {
  const busy = quick.busy;
  return (
    <div className="space-y-3 text-center" data-passkey-login>
      {quick.email ? <p className="text-sm text-muted-foreground" translate="no" data-passkey-account>{maskEmail(quick.email)}</p> : null}
      <Button type="button" className={LOGIN_BUTTON_CLASS} onClick={quick.signIn} disabled={disabled || busy} aria-label="Se connecter avec l'empreinte ou le visage">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Fingerprint className="h-4 w-4" aria-hidden="true" />}
        Se connecter
      </Button>
      <Button type="button" variant="outline" className={LOGIN_BUTTON_CLASS} onClick={onUsePassword} disabled={busy}>
        <KeyRound className="h-4 w-4" aria-hidden="true" />
        Utiliser le mot de passe
      </Button>
    </div>
  );
}

/** Retour à la connexion rapide, sous le bouton du formulaire, au même gabarit. */
export function PasskeyBackLink({ onClick }) {
  return (
    <Button type="button" variant="outline" className={LOGIN_BUTTON_CLASS} onClick={onClick}>
      <Fingerprint className="h-4 w-4" aria-hidden="true" />
      Utiliser l'empreinte ou le visage
    </Button>
  );
}
