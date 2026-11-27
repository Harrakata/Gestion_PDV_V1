import { useCallback, useEffect, useState } from 'react';
import { Clock, Coins, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { CustomizationSection, SettingGroup, SettingsFields, ThemeSettingRow } from '@/components/parametres/SettingControls';
import { useReadOnlySettings } from '@/hooks/useReadOnlySettings';
import { describeError } from '@/lib/errors';
import { loadAppSetting, saveAppSetting } from '@/lib/appSettings';
import { CLOTURE_SETTING_KEY, readClotureSettings } from '@/features/caisse/clotureCaisseModel';

const FIELDS = [
  { key: 'tolerance', title: 'Tolérance', hint: "Écart accepté sans justification, en plus ou en moins (0 : tout écart se justifie).", min: 0, step: 1 },
  { key: 'recidiveSeuil', title: "Seuil d'alerte", hint: "Nombre d'écarts négatifs hors tolérance qui déclenche l'alerte au chef de secteur et à l'Exploitation.", min: 1, max: 31, step: 1 },
  { key: 'recidiveJours', title: 'Période observée', hint: 'Nombre de jours pris en compte pour compter les écarts (7 à 90).', min: 7, max: 90, step: 1 },
];

const asDraft = (settings) => Object.fromEntries(FIELDS.map(({ key }) => [key, String(settings[key])]));

/** Paramètres → Clôture de caisse : tolérance et alerte sur les écarts répétés. */
export default function ClotureCaisseSection({ isOpen, onToggle }) {
  const { toast } = useToast();
  const readOnly = useReadOnlySettings();
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const settings = readClotureSettings(await loadAppSetting(CLOTURE_SETTING_KEY));
      setSaved(settings);
      setDraft(asDraft(settings));
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    if (isOpen && saved === null) load();
  }, [isOpen, saved, load]);

  const next = draft ? readClotureSettings(draft) : null;
  const isDirty = Boolean(saved && next) && FIELDS.some(({ key }) => next[key] !== saved[key]);

  const handleSave = async () => {
    if (readOnly) return;
    setIsSaving(true);
    try {
      await saveAppSetting(CLOTURE_SETTING_KEY, next);
      setSaved(next);
      setDraft(asDraft(next));
      toast({ title: 'Réglages enregistrés', className: 'bg-success text-success-foreground' });
    } catch (error) {
      toast({ title: 'Enregistrement impossible', description: describeError(error, 'ClotureCaisseSection'), variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <CustomizationSection
      icon={<Coins className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />}
      title="Clôture de caisse"
      hint="Tolérance des écarts et alerte sur les écarts répétés"
      isOpen={isOpen}
      onToggle={onToggle}
      control={{ isDirty, isLoaded: saved !== null, loadFailed, retry: load }}
    >
      {draft && (
        <div className="space-y-5 border-t p-5">
          <SettingsFields>
            <SettingGroup title="Écarts de caisse">
              {FIELDS.map((field) => (
                <ThemeSettingRow key={field.key} title={field.title} hint={field.hint}>
                  <Input
                    type="number"
                    className="max-w-[10rem]"
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    value={draft[field.key]}
                    aria-label={field.title}
                    onChange={(event) => setDraft((current) => ({ ...current, [field.key]: event.target.value }))}
                  />
                </ThemeSettingRow>
              ))}
            </SettingGroup>
          </SettingsFields>
          {!readOnly && (
            <div className="flex justify-end">
              <Button type="button" size="sm" onClick={handleSave} disabled={!isDirty || isSaving}>
                {isSaving ? <Clock className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />} Enregistrer
              </Button>
            </div>
          )}
        </div>
      )}
    </CustomizationSection>
  );
}
