import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Clock, Link, Plus, Save, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import { SettingsFields, ThemeSettingRow, ThemeToggle } from '@/components/parametres/SettingControls';
import { supabase } from '@/lib/supabaseClient';
import { describeError } from '@/lib/errors';
import { createPowerBiReportsRepository } from '@/features/powerbi/powerBiReportsRepository';
import { createPowerBiReport, extractIframeSrc, isPowerBiUrl, powerBiReportsError } from '@/features/powerbi/powerBiReportsModel';

/**
 * Paramètres → Rapports Power BI : plusieurs rapports nommés. L'accès des profils Exploitation se
 * règle dans Profil et Fonctionnalité (un sous-onglet par rapport) ; les directeurs, ici.
 */
export default function PowerBiReportsSection({ readOnly = false, onDenied }) {
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const repository = useMemo(() => createPowerBiReportsRepository(supabase), []);
  const [reports, setReports] = useState([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    repository.load().then(setReports).catch((error) => {
      toast({ title: 'Rapports Power BI', description: describeError(error, 'PowerBiReportsSection'), variant: 'destructive' });
    });
  }, [repository, toast]);

  const update = (id, patch) => setReports((current) => current.map((report) => (report.id === id ? { ...report, ...patch } : report)));
  const add = () => setReports((current) => [...current, createPowerBiReport(`Rapport ${current.length + 1}`)]);
  const remove = async (report) => {
    const ok = await confirm({
      title: `Supprimer le rapport « ${report.nom || 'sans nom'} » ?`,
      description: 'Il disparaîtra pour tous les utilisateurs après l’enregistrement.',
      confirmLabel: 'Supprimer',
      destructive: true,
    });
    if (ok) setReports((current) => current.filter((item) => item.id !== report.id));
  };

  const error = powerBiReportsError(reports);
  const save = async () => {
    if (readOnly) { onDenied?.(); return; }
    if (error) { toast({ title: 'Rapports Power BI', description: error, variant: 'destructive' }); return; }
    setIsSaving(true);
    try {
      setReports(await repository.save(reports));
      toast({ title: 'Rapports Power BI enregistrés', description: 'Attribuez-les aux profils dans Profil et Fonctionnalité → États comptables → Rapport Power BI.' });
    } catch (failure) {
      toast({ title: 'Erreur', description: describeError(failure, 'PowerBiReportsSection'), variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SettingsFields className="space-y-5 border-t px-5 py-5">
      <p className="text-xs text-muted-foreground">
        Chaque rapport apparaît comme un sous-onglet de « Rapport Power BI » dans Profil et Fonctionnalité : donnez-y accès profil par profil.
        Un lien « Publier sur le web » de Power BI reste public pour qui le connaît : pour des données sensibles, préférez un lien d’intégration sécurisé.
      </p>

      {reports.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">Aucun rapport. Ajoutez le premier.</p>
      ) : null}

      {reports.map((report, index) => {
        const iframeOk = isPowerBiUrl(report.iframeUrl);
        const webOk = isPowerBiUrl(report.webUrl);
        return (
          <section key={report.id} className="rounded-xl border border-border" data-powerbi-report={report.nom}>
            <div className="flex items-center gap-3 border-b px-4 py-3">
              <span className="text-xs font-semibold text-muted-foreground">{index + 1}</span>
              <Input
                value={report.nom}
                onChange={(event) => update(report.id, { nom: event.target.value })}
                placeholder="Nom du rapport (ex. Rapport Finance)"
                aria-label="Nom du rapport"
                className="h-9 max-w-sm font-semibold"
              />
              {!readOnly ? (
                <Button type="button" size="icon" variant="ghost" className="ml-auto h-8 w-8 text-destructive hover:text-destructive" onClick={() => remove(report)} aria-label={`Supprimer ${report.nom || 'le rapport'}`}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
            <div className="divide-y divide-border px-4">
              <ThemeSettingRow title="Lien intégré (iframe)" hint="Affichage dans l'application. Collez l'URL ou le code <iframe> complet : l'URL est extraite.">
                <div className="space-y-1.5">
                  <Input
                    value={report.iframeUrl}
                    onChange={(event) => update(report.id, { iframeUrl: extractIframeSrc(event.target.value) })}
                    placeholder="https://app.powerbi.com/reportEmbed?reportId=…"
                    aria-label={`Lien intégré du rapport ${report.nom}`}
                    className={`font-mono text-xs ${iframeOk ? '' : 'border-destructive'}`}
                  />
                  {!iframeOk ? (
                    <p className="flex items-start gap-1.5 text-xs text-destructive"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Lien Power BI attendu (https://…powerbi.com/…).</p>
                  ) : null}
                </div>
              </ThemeSettingRow>
              <ThemeSettingRow title="Lien web" hint="Ouverture du rapport dans une fenêtre du navigateur.">
                <div className="space-y-1.5">
                  <Input
                    value={report.webUrl}
                    onChange={(event) => update(report.id, { webUrl: event.target.value.trim() })}
                    placeholder="https://app.powerbi.com/view?r=…"
                    aria-label={`Lien web du rapport ${report.nom}`}
                    className={`font-mono text-xs ${webOk ? '' : 'border-destructive'}`}
                  />
                  {report.webUrl && webOk ? (
                    <a href={report.webUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                      <Link className="h-3.5 w-3.5" /> Tester dans un nouvel onglet
                    </a>
                  ) : null}
                </div>
              </ThemeSettingRow>
              <ThemeSettingRow title="Garder le rapport dans l'application" hint="Masque le lien « Microsoft Power BI » et le partage de la barre Power BI ; le rapport ne s'ouvre pas ailleurs. La navigation entre les pages reste possible.">
                <ThemeToggle label={`Garder le rapport dans l'application — ${report.nom}`} checked={report.bloquerSorties} onChange={(value) => update(report.id, { bloquerSorties: value })} />
              </ThemeSettingRow>
              <ThemeSettingRow title="Bouton « Ouvrir dans le navigateur »" hint={report.bloquerSorties ? 'Indisponible tant que le rapport reste dans l’application.' : 'Dans la barre du rapport.'}>
                <ThemeToggle label={`Bouton Ouvrir dans le navigateur — ${report.nom}`} checked={report.showWebButton && !report.bloquerSorties} disabled={report.bloquerSorties} onChange={(value) => update(report.id, { showWebButton: value })} />
              </ThemeSettingRow>
              <ThemeSettingRow title="Directeurs régionaux" hint="Visible dans l'espace Directeur régional.">
                <ThemeToggle label={`Directeurs régionaux — ${report.nom}`} checked={report.directeurs.regional} onChange={(value) => update(report.id, { directeurs: { ...report.directeurs, regional: value } })} />
              </ThemeSettingRow>
              <ThemeSettingRow title="Directeur général" hint="Visible dans l'espace Directeur général.">
                <ThemeToggle label={`Directeur général — ${report.nom}`} checked={report.directeurs.general} onChange={(value) => update(report.id, { directeurs: { ...report.directeurs, general: value } })} />
              </ThemeSettingRow>
            </div>
          </section>
        );
      })}

      {!readOnly ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <Button type="button" size="sm" variant="outline" onClick={add} className="gap-1.5">
            <Plus className="h-3.5 w-3.5" /> Ajouter un rapport
          </Button>
          <div className="flex items-center gap-3">
            {error ? <span className="text-xs text-destructive" data-powerbi-error>{error}</span> : null}
            <Button type="button" size="sm" onClick={save} disabled={isSaving || Boolean(error)} className="gap-1.5">
              {isSaving ? <Clock className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Enregistrer les rapports
            </Button>
          </div>
        </div>
      ) : null}
    </SettingsFields>
  );
}
