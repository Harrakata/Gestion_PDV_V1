import { useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import StatusBadge from '@/components/ui/status-badge';
import FeedbackPanel from '@/components/ui/feedback-panel';
import { CLOTURE_ETAT_LABELS, CLOTURE_ETAT_TONES, MOTIFS_ECART, motifLabel, parseAmount } from '@/features/caisse/clotureCaisseModel';
import { ecartClass, formatDay, money, signedMoney } from './caisseFormat';

/** Badge de l'état d'une clôture. */
export const ClotureEtatBadge = ({ etat }) => (
  <StatusBadge tone={CLOTURE_ETAT_TONES[etat]}>{CLOTURE_ETAT_LABELS[etat]}</StatusBadge>
);

/** Récapitulatif chiffré d'une ligne : remis, dû, écart. */
export const ClotureFigures = ({ row }) => (
  <dl className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
    <div><dt className="text-xs text-muted-foreground">Remis</dt><dd className="font-semibold text-foreground">{money(row.remis)}</dd></div>
    <div><dt className="text-xs text-muted-foreground">Dû (système)</dt><dd className="font-semibold text-foreground">{money(row.du)}</dd></div>
    <div><dt className="text-xs text-muted-foreground">Écart</dt><dd className={ecartClass(row.ecart)}>{signedMoney(row.ecart)}</dd></div>
  </dl>
);

const useSubmit = (onSubmit, onOpenChange) => {
  const [saving, setSaving] = useState(false);
  const run = async (...args) => {
    setSaving(true);
    try {
      const done = await onSubmit(...args);
      if (done !== false) onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };
  return [saving, run];
};

/** Guichetière : justifier un écart (motif + explication). */
export function JustifyDialog({ row, open, onOpenChange, onSubmit }) {
  const [motif, setMotif] = useState(MOTIFS_ECART[0].value);
  const [text, setText] = useState('');
  const [saving, submit] = useSubmit(onSubmit, onOpenChange);
  useEffect(() => {
    if (!open || !row) return;
    setMotif(row.cloture?.motif_ecart || MOTIFS_ECART[0].value);
    setText(row.cloture?.justification || '');
  }, [open, row]);
  if (!row) return null;
  const tooShort = text.trim().length < 5;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Justifier l'écart du {formatDay(row.day)}</DialogTitle>
          <DialogDescription>Votre chef d'agence validera ou refusera cette justification.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ClotureFigures row={row} />
          <div className="space-y-1.5">
            <Label>Motif</Label>
            <Select value={motif} onValueChange={setMotif}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {MOTIFS_ECART.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Explication</Label>
            <Textarea value={text} onChange={(event) => setText(event.target.value)} rows={4} maxLength={1000} placeholder="Ce qui s'est passé, et ce que vous avez vérifié" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Annuler</Button>
          <Button onClick={() => submit({ motif, justification: text })} disabled={saving || tooShort}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Envoyer la justification
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Chef d'agence : confirmer le montant reçu. Sans clôture (`row.cloture` vide), la clôture est
 * saisie à la place de la guichetière.
 */
export function ReceiveDialog({ row, open, onOpenChange, onSubmit }) {
  const [amount, setAmount] = useState('');
  const [comment, setComment] = useState('');
  const [saving, submit] = useSubmit(onSubmit, onOpenChange);
  useEffect(() => {
    if (!open || !row) return;
    setAmount(row.cloture ? String(Number(row.cloture.montant_declare) || 0) : '');
    setComment('');
  }, [open, row]);
  if (!row) return null;
  const value = parseAmount(amount);
  const missing = !row.cloture;
  const declared = Number(row.cloture?.montant_declare) || 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{missing ? 'Saisir la clôture' : 'Confirmer la réception'}</DialogTitle>
          <DialogDescription>{row.nom} · {formatDay(row.day)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {missing
            ? <FeedbackPanel tone="warning" title="Aucune déclaration pour ce jour" description={`Montant dû d'après l'état du système : ${money(row.du)}.`} />
            : <p className="text-sm text-muted-foreground">Montant déclaré par la guichetière : <span className="font-semibold text-foreground">{money(declared)}</span></p>}
          <div className="space-y-1.5">
            <Label>Montant reçu</Label>
            <Input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Exemple : 125000" autoFocus />
          </div>
          {missing && (
            <div className="space-y-1.5">
              <Label>Commentaire</Label>
              <Textarea value={comment} onChange={(event) => setComment(event.target.value)} rows={2} maxLength={500} placeholder="Pourquoi la guichetière n'a pas déclaré" />
            </div>
          )}
          {value !== null && !missing && value !== declared && (
            <FeedbackPanel tone="warning" title="Montant différent de la déclaration" description={`Écart avec la déclaration : ${signedMoney(value - declared)}.`} />
          )}
          <p className="text-xs text-muted-foreground">Le montant reçu devient le versement du jour : il remplace celui déjà saisi pour ce jour.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Annuler</Button>
          <Button onClick={() => submit({ montant: value, commentaire: comment })} disabled={saving || value === null}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Confirmer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Chef d'agence : valider ou refuser un écart justifié. Définitif. */
export function DecideDialog({ row, open, onOpenChange, onSubmit }) {
  const [comment, setComment] = useState('');
  const [saving, submit] = useSubmit(onSubmit, onOpenChange);
  useEffect(() => { if (open) setComment(''); }, [open]);
  if (!row) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Trancher l'écart</DialogTitle>
          <DialogDescription>{row.nom} · {formatDay(row.day)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ClotureEtatBadge etat={row.etat} />
          <ClotureFigures row={row} />
          <div className="rounded-lg border border-border p-3 text-sm">
            <p className="font-semibold text-foreground">{motifLabel(row.cloture?.motif_ecart)}</p>
            <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{row.cloture?.justification}</p>
          </div>
          <div className="space-y-1.5">
            <Label>Commentaire</Label>
            <Textarea value={comment} onChange={(event) => setComment(event.target.value)} rows={2} maxLength={500} placeholder="Visible par la guichetière" />
          </div>
          <p className="text-xs text-muted-foreground">La décision est définitive. Un écart validé reste compté dans le suivi des écarts répétés.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Annuler</Button>
          <Button variant="destructive" onClick={() => submit({ decision: 'refusee', commentaire: comment })} disabled={saving}>
            <X className="mr-1 h-4 w-4" /> Refuser
          </Button>
          <Button onClick={() => submit({ decision: 'validee', commentaire: comment })} disabled={saving}>
            {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />} Valider
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
