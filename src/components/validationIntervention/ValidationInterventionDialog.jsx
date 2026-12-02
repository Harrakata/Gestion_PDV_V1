import { useEffect, useState } from 'react';
import { CheckCircle2, FileText, Loader2, XCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import StatusBadge from '@/components/ui/status-badge';
import { useToast } from '@/components/ui/use-toast';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import PhotoGallery from '@/components/photos/PhotoGallery';
import SignaturePad from '@/components/mobi/SignaturePad';
import FicheInterventionDialog from '@/components/validationIntervention/FicheInterventionDialog';
import { describeError } from '@/lib/errors';
import { appLocale } from '@/i18n/language';
import {
  CIBLES, DESTINATAIRE_LABELS, VALIDATION_STATUTS, VALIDATION_STATUT_META, ficheParams,
} from '@/features/validationIntervention/validationInterventionModel';
import { genererFiche, notifyValidation } from '@/features/validationIntervention/validationInterventionActions';

const formatDateTime = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString(appLocale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';
};

const Info = ({ label, children }) => (
  <div className="min-w-0 rounded-lg border border-border bg-muted/50 px-3 py-2">
    <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
    <div className="mt-0.5 break-words text-sm font-medium text-foreground">{children}</div>
  </div>
);

/**
 * Chef d'agence (Planning Maintenance) ou guichetière (Mes points de vente Mobi) : relire une
 * intervention envoyée par le technicien, la signer et la valider, ou la refuser avec un motif.
 * À la validation, la base enregistre l'intervention (et le remplacement), puis la fiche est générée.
 */
const ValidationInterventionDialog = ({ repository, validationId, signataireNom = '', onClose, onDone }) => {
  const { toast } = useToast();
  const { prompt } = useConfirm();
  const [row, setRow] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nom, setNom] = useState(signataireNom);
  const [signature, setSignature] = useState(null);
  const [ficheUrl, setFicheUrl] = useState(null);

  useEffect(() => {
    if (validationId == null) return undefined;
    let active = true;
    setRow(null);
    setSignature(null);
    setNom(signataireNom);
    setLoading(true);
    repository.get(validationId)
      .then((data) => { if (active) setRow(data); })
      .catch((error) => {
        if (!active) return;
        toast({ title: 'Chargement impossible', description: describeError(error, 'ValidationInterventionDialog'), variant: 'destructive' });
        onClose();
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [validationId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = row?.statut === VALIDATION_STATUTS.EN_ATTENTE;
  const details = row ? ficheParams(row, { validationDate: '' }) : null;
  const items = details?.interventions || [];

  const saveFiche = async (validated, options) => {
    try {
      const url = await genererFiche(repository, validated, options);
      setRow((current) => ({ ...current, ...validated, fiche_url: url }));
      return url;
    } catch (error) {
      toast({
        title: 'Fiche non enregistrée',
        description: `${describeError(error, 'ValidationInterventionDialog')} Réessayez avec « Générer la fiche ».`,
        variant: 'destructive',
      });
      return null;
    }
  };

  const validate = async () => {
    if (!nom.trim()) {
      toast({ title: 'Nom requis', description: 'Indiquez le nom du signataire.', variant: 'destructive' });
      return;
    }
    if (!signature) {
      toast({ title: 'Signature requise', description: "Signez dans le cadre pour valider l'intervention.", variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const result = await repository.valider(row.id, signature, nom.trim());
      const validated = {
        ...row, statut: VALIDATION_STATUTS.VALIDEE, signature_validation: signature, traitee_par_nom: nom.trim(),
        traitee_le: new Date().toISOString(), intervention_id: result?.intervention_id,
      };
      setRow(validated);
      notifyValidation('validee', validated);
      const url = await saveFiche(validated, { signature, signataireNom: nom.trim() });
      toast({
        title: 'Intervention validée',
        description: url ? "L'intervention est enregistrée et la fiche d'intervention générée." : "L'intervention est enregistrée.",
        className: 'bg-success text-success-foreground',
      });
      onDone?.();
    } catch (error) {
      toast({ title: 'Validation impossible', description: describeError(error, 'ValidationInterventionDialog'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const refuse = async () => {
    const motif = await prompt({
      title: "Refuser l'intervention",
      description: "Le technicien est prévenu avec ce motif ; rien n'est enregistré.",
      label: 'Motif du refus',
      placeholder: 'Ex. terminal toujours en panne',
      confirmLabel: 'Refuser',
      maxLength: 300,
    });
    if (!motif) return;
    setSaving(true);
    try {
      await repository.refuser(row.id, motif, nom.trim() || signataireNom);
      notifyValidation('refusee', { ...row, motif_refus: motif });
      toast({ title: 'Intervention refusée', description: 'Le technicien est prévenu.' });
      onDone?.();
      onClose();
    } catch (error) {
      toast({ title: 'Refus impossible', description: describeError(error, 'ValidationInterventionDialog'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const regenerate = async () => {
    setSaving(true);
    try {
      const full = await repository.get(row.id);
      const url = await saveFiche(full, {});
      if (url) setFicheUrl(url);
    } finally {
      setSaving(false);
    }
  };

  const meta = row ? VALIDATION_STATUT_META[row.statut] : null;
  const isMobi = row?.cible === CIBLES.MOBI;

  return (
    <>
      <Dialog open={validationId != null} onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
        <DialogContent className="max-h-[92vh] w-full max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Valider l'intervention</DialogTitle>
            <DialogDescription>
              Relisez l'intervention du technicien, puis signez pour la valider. L'intervention et la fiche sont enregistrées à votre validation.
            </DialogDescription>
          </DialogHeader>

          {loading || !row ? (
            <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : (
            <div className="space-y-4" data-validation-dialog={row.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-foreground" translate="no">
                  {[isMobi ? row.code_point_vente : row.terminal_reference, row.agence_nom].filter(Boolean).join(' · ')}
                </p>
                <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Info label="Technicien"><span translate="no">{row.technicien_nom || '—'}</span></Info>
                <Info label="Date de l'intervention">{formatDateTime(row.date_intervention)}</Info>
                <Info label={isMobi ? 'Terminal MOBI' : 'Terminal'}><span translate="no">{row.terminal_reference || '—'}</span></Info>
                <Info label="Type">{details.typeLabel}</Info>
                <Info label="Remplacement">{details.remplacementValue}</Info>
                <Info label="Signataire attendu"><span>{DESTINATAIRE_LABELS[row.destinataire_role]}</span> · <span translate="no">{row.destinataire_nom}</span></Info>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-semibold text-foreground">{isMobi ? 'Intervention' : `Sous-ensembles (${items.length})`}</p>
                <ul className="divide-y divide-border rounded-xl border border-border text-sm">
                  {items.map((item, index) => (
                    <li key={`${item.sousEnsemble}-${index}`} className="space-y-0.5 px-3 py-2">
                      <p className="font-medium text-foreground"><span translate="no">{item.sousEnsemble}</span> · <span>{item.typeLabel}</span></p>
                      <p className="text-muted-foreground">{[item.codeLabel, item.detailValue].filter(Boolean).join(' · ')}</p>
                      {item.remplacementValue && item.remplacementValue !== 'Aucun remplacement' ? <p className="text-muted-foreground"><span>Remplacement :</span> <span translate="no">{item.remplacementValue}</span></p> : null}
                    </li>
                  ))}
                </ul>
                {details.commentValue && details.commentValue !== 'Aucun commentaire' ? (
                  <p className="whitespace-pre-line rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">{details.commentValue}</p>
                ) : null}
              </div>

              <PhotoGallery photos={row.fiche?.photos || []} title="Photos de l'intervention" />

              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">Signature du technicien</p>
                {/* eslint-disable-next-line no-restricted-syntax -- la signature reste sur fond blanc */}
                <img src={row.signature_technicien} alt="Signature du technicien" className="h-24 w-full rounded-lg border border-border bg-white object-contain" />
              </div>

              {pending ? (
                <div className="space-y-3 rounded-2xl border border-border p-4">
                  <div className="space-y-1">
                    <Label htmlFor="validation-signataire">Nom du signataire</Label>
                    <Input id="validation-signataire" value={nom} onChange={(event) => setNom(event.target.value)} disabled={saving} />
                  </div>
                  <SignaturePad value={signature} onChange={setSignature} label={`Signature : ${DESTINATAIRE_LABELS[row.destinataire_role]}`} disabled={saving} bottomActions />
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" variant="outline" onClick={refuse} disabled={saving}>
                      <XCircle className="mr-1.5 h-4 w-4" /> Refuser
                    </Button>
                    <Button type="button" onClick={validate} disabled={saving || !signature || !nom.trim()} className="bg-success text-success-foreground hover:bg-success/90">
                      {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-4 w-4" />}
                      Valider et signer
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 rounded-2xl border border-border p-4 text-sm">
                  {row.statut === VALIDATION_STATUTS.REFUSEE ? (
                    <p className="text-destructive-muted-foreground"><span>Motif :</span> {row.motif_refus}</p>
                  ) : (
                    <p className="text-muted-foreground"><span>Validée par</span> <span translate="no">{row.traitee_par_nom}</span> · {formatDateTime(row.traitee_le)}</p>
                  )}
                  {row.statut === VALIDATION_STATUTS.VALIDEE ? (
                    <div className="flex justify-end">
                      {row.fiche_url ? (
                        <Button type="button" variant="outline" size="sm" onClick={() => setFicheUrl(row.fiche_url)}>
                          <FileText className="mr-1.5 h-4 w-4" /> Voir la fiche
                        </Button>
                      ) : (
                        <Button type="button" variant="outline" size="sm" onClick={regenerate} disabled={saving}>
                          <FileText className="mr-1.5 h-4 w-4" /> Générer la fiche
                        </Button>
                      )}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <FicheInterventionDialog url={ficheUrl} onClose={() => setFicheUrl(null)} />
    </>
  );
};

export default ValidationInterventionDialog;
