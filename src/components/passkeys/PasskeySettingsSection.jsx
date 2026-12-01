import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, Fingerprint, Loader2, Smartphone, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import { useFeature } from '@/hooks/useFeatureFlags';
import { supabase } from '@/lib/supabaseClient';
import { describeError, reportError } from '@/lib/errors';
import { appLocale } from '@/i18n/language';
import {
  clearDevicePasskey, deviceLabel, isMobileDevice, passkeyErrorMessage, readDevicePasskey, writeDevicePasskey,
} from '@/features/passkeys/passkeysModel';
import { createPasskeysRepository, isPasskeyAvailable } from '@/features/passkeys/passkeysRepository';

const formatDate = (value) => (value ? new Date(value).toLocaleDateString(appLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');

/**
 * Profil → Sécurité : connexion par empreinte ou visage, sur téléphone ou tablette uniquement.
 * Un interrupteur active ou retire la clé d'accès de cet appareil ; les autres appareils enregistrés
 * restent consultables et retirables (téléphone perdu).
 * @param spaceKey espace de connexion (ex. 'espace-chef-agence')
 */
const PasskeySettingsSection = ({ spaceKey }) => {
  const enabled = useFeature('connexion-biometrique');
  const mobile = useMemo(() => isMobileDevice(typeof navigator !== 'undefined' ? navigator : null), []);
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const repository = useMemo(() => createPasskeysRepository(supabase), []);
  const [available, setAvailable] = useState(null);
  const [passkeys, setPasskeys] = useState([]);
  const [userId, setUserId] = useState(null);
  const [userEmail, setUserEmail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showOthers, setShowOthers] = useState(false);
  const [device, setDevice] = useState(() => readDevicePasskey(typeof localStorage !== 'undefined' ? localStorage : null, spaceKey));

  const load = useCallback(async () => {
    try {
      const { data } = await supabase.auth.getUser();
      setUserId(data?.user?.id || null);
      setUserEmail(data?.user?.email || null);
      setPasskeys(await repository.list());
    } catch (error) {
      reportError(error, { where: 'PasskeySettingsSection' });
    }
  }, [repository]);

  useEffect(() => {
    if (!enabled || !mobile) return;
    isPasskeyAvailable().then(setAvailable);
    load();
  }, [enabled, mobile, load]);

  if (!enabled || !mobile) return null;

  // La clé de cet appareil existe-t-elle encore côté serveur (et pour cet utilisateur) ?
  const deviceActive = Boolean(device && device.userId === userId && (!device.passkeyId || passkeys.some((row) => row.id === device.passkeyId)));
  const others = passkeys.filter((row) => row.id !== device?.passkeyId);

  const activate = async () => {
    setBusy(true);
    try {
      const created = await repository.register();
      const label = deviceLabel(navigator.userAgent);
      if (created?.id) await repository.rename(created.id, label).catch(() => {});
      // L'e-mail sert à reconnaître le compte sur l'écran de connexion (affiché masqué).
      const value = { passkeyId: created?.id || null, userId, email: userEmail, label };
      writeDevicePasskey(localStorage, spaceKey, value);
      setDevice(value);
      toast({ title: 'Connexion par empreinte ou visage activée', description: 'À la prochaine connexion, vous pourrez choisir cette méthode sur cet appareil.', className: 'bg-success text-success-foreground' });
      await load();
    } catch (error) {
      toast({ title: 'Activation impossible', description: passkeyErrorMessage(error) || describeError(error, 'PasskeySettingsSection'), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const removeKey = async (row, { thisDevice = false } = {}) => {
    const ok = await confirm({
      title: thisDevice ? 'Désactiver sur cet appareil ?' : 'Retirer cet appareil ?',
      description: `${row?.friendly_name || 'Cet appareil'} ne pourra plus se connecter par empreinte ou visage. Le mot de passe reste valable.`,
      confirmLabel: thisDevice ? 'Désactiver' : 'Retirer',
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      if (row?.id) await repository.remove(row.id);
      if (thisDevice || device?.passkeyId === row?.id) {
        clearDevicePasskey(localStorage, spaceKey);
        setDevice(null);
      }
      toast({ title: thisDevice ? 'Connexion par empreinte ou visage désactivée' : 'Appareil retiré' });
      await load();
    } catch (error) {
      toast({ title: 'Retrait impossible', description: describeError(error, 'PasskeySettingsSection'), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    if (deviceActive) removeKey(passkeys.find((row) => row.id === device?.passkeyId) || { friendly_name: device?.label }, { thisDevice: true });
    else activate();
  };

  const hint = available === false
    ? 'Ce téléphone ou ce navigateur ne permet pas la connexion par empreinte ou visage.'
    : deviceActive
      ? `Activée sur cet appareil${device?.label ? ` (${device.label})` : ''}. Le mot de passe reste valable.`
      : 'Connectez-vous sans saisir votre mot de passe, avec l’empreinte ou le visage de ce téléphone. Votre biométrie reste sur l’appareil.';

  return (
    <div className="mb-4 rounded-xl border border-border bg-card p-4" data-passkey-settings>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Fingerprint className="h-4 w-4 text-primary" />
            Connexion par empreinte ou visage
          </p>
          <p className="mt-1 text-xs text-muted-foreground" data-passkey-hint>{hint}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={deviceActive}
          aria-label="Connexion par empreinte ou visage sur cet appareil"
          disabled={busy || available !== true}
          onClick={toggle}
          className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${deviceActive ? 'bg-primary' : 'bg-muted-foreground/40'}`}
        >
          <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full bg-card shadow transition-transform ${deviceActive ? 'translate-x-5' : 'translate-x-0.5'}`}>
            {busy ? <Loader2 className="h-3 w-3 animate-spin text-primary" /> : null}
          </span>
        </button>
      </div>

      {others.length ? (
        <div className="mt-3 border-t border-border pt-2">
          <button
            type="button"
            onClick={() => setShowOthers((value) => !value)}
            aria-expanded={showOthers}
            className="flex w-full items-center justify-between rounded text-xs font-medium text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {`Autres appareils enregistrés (${others.length})`}
            <ChevronDown className={`h-4 w-4 transition-transform ${showOthers ? 'rotate-180' : ''}`} />
          </button>
          {showOthers ? (
            <ul className="mt-2 space-y-1">
              {others.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-2 text-xs" data-passkey={row.friendly_name || row.id}>
                  <span className="flex min-w-0 items-center gap-2">
                    <Smartphone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate font-medium text-foreground">{row.friendly_name || 'Appareil'}</span>
                    <span className="shrink-0 text-muted-foreground">{formatDate(row.created_at)}</span>
                  </span>
                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => removeKey(row)} disabled={busy} aria-label={`Retirer ${row.friendly_name || 'cet appareil'}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default PasskeySettingsSection;
