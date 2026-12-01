import { useEffect, useMemo, useState } from 'react';
import { Fingerprint, KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useFeature } from '@/hooks/useFeatureFlags';
import { supabase } from '@/lib/supabaseClient';
import { describeError } from '@/lib/errors';
import { isMobileDevice, maskEmail, passkeyErrorMessage, readDevicePasskey } from '@/features/passkeys/passkeysModel';
import { createPasskeysRepository, isPasskeyAvailable } from '@/features/passkeys/passkeysRepository';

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

/** Bloc « Connexion rapide » : la méthode activée sur ce téléphone, le mot de passe à un geste. */
export function PasskeyQuickLogin({ quick, disabled = false, onUsePassword }) {
  const busy = quick.busy;
  return (
    <div className="space-y-4 text-center" data-passkey-login>
      <button
        type="button"
        onClick={quick.signIn}
        disabled={disabled || busy}
        // Doublon visuel du bouton principal : ignoré au clavier et par les lecteurs d'écran.
        tabIndex={-1}
        aria-hidden="true"
        className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-primary/30 text-primary transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" /> : <Fingerprint className="h-8 w-8" aria-hidden="true" />}
      </button>
      <div className="space-y-0.5">
        <p className="font-semibold text-foreground">Connexion rapide</p>
        <p className="text-sm text-muted-foreground" translate="no" data-passkey-account>{quick.email ? maskEmail(quick.email) : null}</p>
      </div>
      <Button type="button" className="mx-auto flex w-fit min-w-40 px-8" onClick={quick.signIn} disabled={disabled || busy} aria-label="Se connecter avec l'empreinte ou le visage">
        <Fingerprint className="h-4 w-4" aria-hidden="true" />
        Se connecter
      </Button>
      <button type="button" onClick={onUsePassword} className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <KeyRound className="h-4 w-4" aria-hidden="true" />
        Utiliser le mot de passe
      </button>
    </div>
  );
}

/** Lien de retour vers la connexion rapide, sous le formulaire du mot de passe. */
export function PasskeyBackLink({ onClick }) {
  return (
    <div className="pt-1 text-center">
      <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Fingerprint className="h-4 w-4" aria-hidden="true" />
        Utiliser l'empreinte ou le visage
      </button>
    </div>
  );
}
