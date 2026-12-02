import { useEffect, useMemo, useState } from 'react';
import { BellRing, Check, FileText, Loader2, Send } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import { useToast } from '@/components/ui/use-toast';
import { describeError } from '@/lib/errors';
import { appLocale } from '@/i18n/language';
import { useInterventionValidations } from '@/hooks/useInterventionValidations';
import FicheInterventionDialog from '@/components/validationIntervention/FicheInterventionDialog';
import {
  DESTINATAIRE_LABELS, VALIDATION_STATUTS, VALIDATION_STATUT_META, canRemind, minutesBeforeReminder, technicienVisible,
} from '@/features/validationIntervention/validationInterventionModel';
import { genererFiche, notifyValidation } from '@/features/validationIntervention/validationInterventionActions';

const formatDateTime = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString(appLocale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';
};

/**
 * Espace Technicien (Terminaux 20XX, Terminaux MOBI) : ses interventions envoyées pour validation.
 * En attente (relance), refusées (motif, à acquitter), validées depuis peu (fiche).
 */
const MesDemandesValidation = ({ cible = null, technicien, hideWhenEmpty = false }) => {
  const { toast } = useToast();
  const { rows, loaded, notInstalled, reload, repository } = useInterventionValidations(
    { technicienId: technicien?.id, cible },
    { enabled: technicien?.id != null, name: `mes-validations-${cible || 'toutes'}` },
  );
  // Validations pas encore vues : badge « Nouveau » le temps de l'affichage, puis vues (cloche).
  const [fresh, setFresh] = useState(() => new Set());
  useEffect(() => {
    const unseen = rows.filter((row) => row.statut === VALIDATION_STATUTS.VALIDEE && !row.validation_vue_le).map((row) => row.id);
    if (!unseen.length) return;
    setFresh((current) => new Set([...current, ...unseen]));
    repository.marquerValidationsVues(unseen).catch(() => {});
  }, [rows, repository]);
  const [busy, setBusy] = useState(null);
  const [ficheUrl, setFicheUrl] = useState(null);
  // Le délai avant relance s'affiche à la minute près (horloge locale, aucune lecture).
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);
  const visible = useMemo(() => technicienVisible(rows, now), [rows, now]);
  const pendingCount = visible.filter((row) => row.statut === VALIDATION_STATUTS.EN_ATTENTE).length;

  const run = async (row, action) => {
    setBusy(row.id);
    try {
      await action();
      await reload();
    } catch (error) {
      toast({ title: 'Action impossible', description: describeError(error, 'MesDemandesValidation'), variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };
  const remind = (row) => run(row, async () => {
    await repository.relancer(row.id);
    notifyValidation('rappel', row);
    toast({ title: 'Rappel envoyé', description: `${row.destinataire_nom} est de nouveau prévenu(e).`, className: 'bg-success text-success-foreground' });
  });
  const acknowledge = (row) => run(row, () => repository.marquerRefusVu(row.id));
  const generate = (row) => run(row, async () => {
    const url = await genererFiche(repository, await repository.get(row.id));
    setFicheUrl(url);
  });

  if (notInstalled || (hideWhenEmpty && (!loaded || visible.length === 0))) return null;

  return (
    <Card data-mes-validations={cible || 'toutes'}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2"><Send className="h-5 w-5 text-primary" /> {`Mes interventions à faire valider (${pendingCount})`}</CardTitle>
        <CardDescription>En attente de signature, refusées, et validées ces 7 derniers jours.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {!loaded ? (
          <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
        ) : visible.length === 0 ? (
          <EmptyState compact plain title="Aucune intervention en attente de validation" />
        ) : visible.map((row) => {
          const meta = VALIDATION_STATUT_META[row.statut];
          const wait = minutesBeforeReminder(row, now);
          return (
            <div key={row.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-border p-3 text-sm" data-validation={row.id}>
              <div className="min-w-0 space-y-0.5">
                <p className="font-medium text-foreground" translate="no">
                  {[row.cible === 'mobi' ? row.code_point_vente : row.terminal_reference, row.agence_nom].filter(Boolean).join(' · ')}
                </p>
                {row.resume ? <p className="text-muted-foreground">{row.resume}</p> : null}
                <p className="text-xs text-muted-foreground">
                  <span>{formatDateTime(row.date_intervention)}</span> · <span>{DESTINATAIRE_LABELS[row.destinataire_role]}</span> <span translate="no">{row.destinataire_nom}</span>
                  {row.rappels > 0 ? <> · <span>{`${row.rappels} rappel(s)`}</span></> : null}
                </p>
                {row.statut === VALIDATION_STATUTS.REFUSEE ? (
                  <p className="rounded-lg border border-destructive/30 bg-destructive-muted px-2 py-1 text-destructive-muted-foreground">
                    <span>Motif :</span> {row.motif_refus}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {fresh.has(row.id) ? <StatusBadge tone="info">Nouveau</StatusBadge> : null}
                <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                {row.statut === VALIDATION_STATUTS.EN_ATTENTE ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => remind(row)} disabled={busy === row.id || !canRemind(row, now)}>
                    <BellRing className="mr-1.5 h-4 w-4" /> {wait > 0 ? `Relancer dans ${wait} min` : 'Relancer'}
                  </Button>
                ) : null}
                {row.statut === VALIDATION_STATUTS.REFUSEE ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => acknowledge(row)} disabled={busy === row.id}>
                    <Check className="mr-1.5 h-4 w-4" /> J'ai compris
                  </Button>
                ) : null}
                {row.statut === VALIDATION_STATUTS.VALIDEE ? (
                  row.fiche_url ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => setFicheUrl(row.fiche_url)}>
                      <FileText className="mr-1.5 h-4 w-4" /> Voir la fiche
                    </Button>
                  ) : (
                    <Button type="button" size="sm" variant="outline" onClick={() => generate(row)} disabled={busy === row.id}>
                      <FileText className="mr-1.5 h-4 w-4" /> Générer la fiche
                    </Button>
                  )
                ) : null}
              </div>
            </div>
          );
        })}
      </CardContent>
      <FicheInterventionDialog url={ficheUrl} onClose={() => setFicheUrl(null)} />
    </Card>
  );
};

export default MesDemandesValidation;
