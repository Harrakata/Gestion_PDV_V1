import { useCallback, useEffect, useState } from 'react';
import { Clock, MessageSquare, RotateCcw, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { CustomizationSection, SettingGroup, SettingsFields, ThemeToggle } from '@/components/parametres/SettingControls';
import { useReadOnlySettings } from '@/hooks/useReadOnlySettings';
import { describeError } from '@/lib/errors';
import { t } from '@/i18n/translate';
import { loadAppSetting, saveAppSetting } from '@/lib/appSettings';
import {
  SMS_EXAMPLE_VALUES, SMS_SETTING_KEY, SMS_STEPS, SMS_VARIABLES, normalizeSmsSettings, renderSmsTemplate, smsSegments, unknownSmsVariables,
} from '@/features/paiementGain/smsParieurModel';

/**
 * Paramètres → Notification SMS : pour chaque étape du circuit de paiement de gain, envoyer ou
 * non un SMS au parieur, et son texte (avec variables). Relu par la fonction notify-parieur-sms.
 */
export default function SmsParieurSection({ isOpen, onToggle }) {
  const { toast } = useToast();
  const readOnly = useReadOnlySettings();
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const value = normalizeSmsSettings(await loadAppSetting(SMS_SETTING_KEY), t);
      setSaved(value);
      setDraft(value);
    } catch {
      setLoadFailed(true);
    }
  }, []);
  useEffect(() => {
    if (isOpen && saved === null) load();
  }, [isOpen, saved, load]);

  const setStep = (key, patch) => setDraft((current) => ({ ...current, etapes: { ...current.etapes, [key]: { ...current.etapes[key], ...patch } } }));
  const isDirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const invalid = draft ? SMS_STEPS.filter(({ key }) => draft.etapes[key].actif && !draft.etapes[key].message.trim()) : [];

  const handleSave = async () => {
    if (readOnly || invalid.length) return;
    setIsSaving(true);
    try {
      await saveAppSetting(SMS_SETTING_KEY, draft);
      setSaved(draft);
      toast({ title: 'Notifications SMS enregistrées', description: 'Appliquées aux prochaines étapes des demandes de paiement.', className: 'bg-success text-success-foreground' });
    } catch (error) {
      toast({ title: 'Enregistrement impossible', description: describeError(error, 'SmsParieurSection'), variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  const activeCount = draft ? SMS_STEPS.filter(({ key }) => draft.etapes[key].actif).length : 0;
  return (
    <CustomizationSection
      icon={<MessageSquare className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />}
      title="Notification SMS"
      hint="SMS envoyés au parieur à chaque étape de sa demande de paiement de gain"
      isOpen={isOpen}
      onToggle={onToggle}
      control={{ isDirty, isLoaded: saved !== null, loadFailed, retry: load }}
    >
      {draft ? (
        <div className="space-y-5 border-t p-5" data-sms-parieur>
          <p className="text-xs text-muted-foreground">
            {activeCount} / {SMS_STEPS.length} étapes envoient un SMS. Variables :{' '}
            {SMS_VARIABLES.map((variable) => <code key={variable.key} className="mr-1 rounded bg-muted px-1 py-0.5 text-xs" title={variable.label} translate="no">{`{${variable.key}}`}</code>)}
          </p>
          <SettingGroup title="Étapes de la demande de paiement">
            {SMS_STEPS.map((step) => {
              const value = draft.etapes[step.key];
              const preview = renderSmsTemplate(value.message, SMS_EXAMPLE_VALUES);
              const unknown = unknownSmsVariables(value.message);
              return (
                <div key={step.key} className="space-y-2 py-3" data-sms-etape={step.key}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className={`text-sm font-medium ${value.actif ? 'text-foreground' : 'text-muted-foreground'}`}>{step.label}</p>
                      <p className="text-xs text-muted-foreground">{step.hint}</p>
                    </div>
                    <SettingsFields className="shrink-0">
                      <ThemeToggle label={step.label} checked={value.actif} onChange={(actif) => setStep(step.key, { actif })} disabled={readOnly} />
                    </SettingsFields>
                  </div>
                  {value.actif ? (
                    <div className="space-y-1.5">
                      <SettingsFields>
                        <Textarea
                          rows={3}
                          value={value.message}
                          onChange={(event) => setStep(step.key, { message: event.target.value })}
                          aria-label={`Message : ${step.label}`}
                          translate="no"
                        />
                      </SettingsFields>
                      <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-muted-foreground">
                        <p className="min-w-0 flex-1"><span className="font-medium">Aperçu</span> : <span translate="no">{preview || '—'}</span></p>
                        <span className="shrink-0">{preview.length} car. · {smsSegments(preview)} SMS</span>
                      </div>
                      {unknown.length ? (
                        <p className="text-xs text-warning-muted-foreground">Variable inconnue, laissée telle quelle : <span translate="no">{unknown.map((key) => `{${key}}`).join(', ')}</span></p>
                      ) : null}
                      {!readOnly && value.message !== t(step.defaultMessage) ? (
                        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setStep(step.key, { message: t(step.defaultMessage) })}>
                          <RotateCcw className="mr-1 h-3.5 w-3.5" />Texte par défaut
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </SettingGroup>
          {!readOnly && (
            <div className="flex flex-wrap items-center justify-end gap-3">
              {invalid.length ? <p className="text-xs text-destructive">Écrivez le message de chaque étape active.</p> : null}
              <Button type="button" size="sm" onClick={handleSave} disabled={!isDirty || isSaving || invalid.length > 0}>
                {isSaving ? <Clock className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />} Enregistrer les SMS
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </CustomizationSection>
  );
}
