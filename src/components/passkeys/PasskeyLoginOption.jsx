import { useEffect, useMemo, useState } from 'react';
import { Fingerprint, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useFeature } from '@/hooks/useFeatureFlags';
import { supabase } from '@/lib/supabaseClient';
import { describeError } from '@/lib/errors';
import { isMobileDevice, passkeyErrorMessage, readDevicePasskey } from '@/features/passkeys/passkeysModel';
import { createPasskeysRepository, isPasskeyAvailable } from '@/features/passkeys/passkeysRepository';

/**
 * Écran de connexion : « Se connecter avec l'empreinte ou le visage », proposé seulement si la
 * fonctionnalité est active, que l'appareil sait vérifier l'utilisateur et que cette personne a activé
 * la méthode sur cet appareil (Profil → Sécurité). Le mot de passe reste proposé en dessous.
 * @param spaceKey   espace (même clé que dans le profil)
 * @param onSignedIn ({ user, session }) => Promise : la suite habituelle de la connexion (fiche, statut…)
 */
const PasskeyLoginOption = ({ spaceKey, onSignedIn, disabled = false, className = '' }) => {
  // Version mobile seulement (téléphone, tablette).
  const enabled = useFeature('connexion-biometrique') && isMobileDevice(typeof navigator !== 'undefined' ? navigator : null);
  const { toast } = useToast();
  const repository = useMemo(() => createPasskeysRepository(supabase), []);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const device = useMemo(() => readDevicePasskey(typeof localStorage !== 'undefined' ? localStorage : null, spaceKey), [spaceKey]);

  useEffect(() => {
    if (!enabled || !device) return;
    let active = true;
    isPasskeyAvailable().then((value) => { if (active) setAvailable(value); });
    return () => { active = false; };
  }, [enabled, device]);

  if (!enabled || !device || !available) return null;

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

  return (
    <div className={`space-y-4 ${className}`} data-passkey-login>
      <Button type="button" size="touch" className="w-full" onClick={signIn} disabled={disabled || busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Fingerprint className="h-4 w-4" aria-hidden="true" />}
        Se connecter avec l'empreinte ou le visage
      </Button>
      <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        ou avec le mot de passe
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
};

export default PasskeyLoginOption;
