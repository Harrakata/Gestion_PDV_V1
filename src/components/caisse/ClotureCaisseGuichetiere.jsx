import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Coins, Loader2, Send, TrendingDown } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/ui/empty-state';
import FeedbackPanel from '@/components/ui/feedback-panel';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { useToast } from '@/components/ui/use-toast';
import { describeError } from '@/lib/errors';
import { rowEntrance } from '@/lib/rowEntrance';
import { useClotureCaisse } from '@/hooks/useClotureCaisse';
import {
  CLOTURE_ETATS, CLOTURE_STATUTS, DECLARANTS, addDays, canJustify, declarationError, localDay, motifLabel, parseAmount,
} from '@/features/caisse/clotureCaisseModel';
import { ClotureEtatBadge, JustifyDialog } from './ClotureDialogs';
import { ecartClass, formatDay, money, signedMoney } from './caisseFormat';

const HISTORY_DAYS = 45;
const JUSTIFIABLE = [CLOTURE_ETATS.A_JUSTIFIER, CLOTURE_ETATS.A_VALIDER];

/** Espace guichetière : déclarer sa caisse du soir, suivre ses écarts, les justifier. */
export default function ClotureCaisseGuichetiere({ person, agence }) {
  const { toast } = useToast();
  const today = localDay();
  const period = useMemo(() => ({ from: addDays(today, -(HISTORY_DAYS - 1)), to: today }), [today]);
  const code = person?.codePrepose || '';
  const scope = useMemo(() => ({ kind: 'guichetiere', person, agences: [agence] }), [code, agence]); // eslint-disable-line react-hooks/exhaustive-deps
  const { repository, rows, settings, loading, error, reload, lastSystemDay } = useClotureCaisse({ scope, period, enabled: Boolean(code && agence) });

  const [day, setDay] = useState(today);
  const [amount, setAmount] = useState('');
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [justifying, setJustifying] = useState(null);

  const fullName = [person?.prenom, person?.nom].filter(Boolean).join(' ').trim() || code;
  const current = rows.find((row) => row.cloture && row.day === day) || null;
  const locked = current && current.cloture.statut !== CLOTURE_STATUTS.DECLAREE;

  // La saisie reprend la déclaration du jour choisi, s'il y en a une.
  useEffect(() => {
    setAmount(current ? String(Number(current.cloture.montant_declare) || 0) : '');
    setComment(current?.cloture.commentaire || '');
  }, [day, current?.cloture?.id, current?.cloture?.montant_declare]); // eslint-disable-line react-hooks/exhaustive-deps

  const kpis = useMemo(() => {
    const recent = rows.filter((row) => row.day >= addDays(today, -(settings.recidiveJours - 1)));
    return {
      aJustifier: rows.filter((row) => row.etat === CLOTURE_ETATS.A_JUSTIFIER).length,
      manquant: recent.reduce((sum, row) => sum + (row.ecart !== null && row.ecart < 0 ? -row.ecart : 0), 0),
      conformes: recent.filter((row) => row.etat === CLOTURE_ETATS.CONFORME).length,
      nonDeclarees: rows.filter((row) => row.etat === CLOTURE_ETATS.NON_DECLAREE).length,
    };
  }, [rows, settings.recidiveJours, today]);

  const submit = async (event) => {
    event.preventDefault();
    const montant = parseAmount(amount);
    const problem = declarationError({ day, amount: montant }, today);
    if (problem) {
      toast({ title: 'Déclaration incomplète', description: problem, variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const where = await repository.scopeOf(agence);
      const result = await repository.declare({
        guichetiere: { codePrepose: code, id: person.id, nom: fullName },
        scope: where, day, montant, commentaire: comment.trim(), role: DECLARANTS.GUICHETIERE, by: fullName,
      });
      toast({ title: result.updated ? 'Déclaration corrigée' : 'Caisse déclarée', description: `${money(montant)} · ${formatDay(day)}`, className: 'bg-success text-success-foreground' });
      await reload();
    } catch (cause) {
      toast({ title: 'Déclaration impossible', description: describeError(cause, 'ClotureCaisseGuichetiere'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const justify = async ({ motif, justification }) => {
    try {
      await repository.justify(justifying.cloture, { motif, justification });
      toast({ title: 'Justification envoyée', description: "Votre chef d'agence va la traiter.", className: 'bg-success text-success-foreground' });
      await reload();
      return true;
    } catch (cause) {
      toast({ title: 'Envoi impossible', description: describeError(cause, 'ClotureCaisseGuichetiere'), variant: 'destructive' });
      return false;
    }
  };

  if (!code) {
    return <Card className="p-6 text-center text-sm text-muted-foreground">Code préposé introuvable pour ce compte. Contactez l'administrateur.</Card>;
  }

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="space-y-4">
      <Card variant="accent">
        <CardHeader>
          <PageHeader
            icon={<Coins />}
            title="Clôture de caisse"
            description="Chaque soir, déclarez le montant que vous remettez à votre chef d'agence."
            meta={<span>Code préposé : <span className="font-mono font-semibold text-primary">{code}</span></span>}
          />
        </CardHeader>
      </Card>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <KpiStatCard icon={AlertTriangle} label="À justifier" value={kpis.aJustifier} tone={kpis.aJustifier ? 'red' : 'primary'} />
        <KpiStatCard icon={TrendingDown} label="Manquant" value={money(kpis.manquant)} helper={`${settings.recidiveJours} derniers jours`} tone="amber" />
        <KpiStatCard icon={CheckCircle2} label="Conformes" value={kpis.conformes} helper={`${settings.recidiveJours} derniers jours`} tone="emerald" />
        <KpiStatCard icon={Coins} label="Non déclarées" value={kpis.nonDeclarees} helper={`${HISTORY_DAYS} derniers jours`} tone={kpis.nonDeclarees ? 'red' : 'primary'} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Déclarer ma caisse</CardTitle>
          <CardDescription>Vous pouvez corriger votre déclaration tant que votre chef ne l'a pas reçue.</CardDescription>
        </CardHeader>
        <CardContent>
          {/* Compact sur téléphone : date et montant côte à côte, puis commentaire et bouton sur une ligne. */}
          <form onSubmit={submit} className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,10rem)_minmax(0,12rem)_minmax(0,1fr)_auto] sm:items-end sm:gap-3">
            <div className="min-w-0 space-y-1.5">
              <Label>Date de la caisse</Label>
              <Input type="date" value={day} max={today} onChange={(event) => setDay(event.target.value)} />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label>Montant remis</Label>
              <Input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Exemple : 125000" disabled={locked} />
            </div>
            <div className="col-span-2 flex items-end gap-2 sm:contents">
              <div className="min-w-0 flex-1 space-y-1.5">
                <Label>Commentaire</Label>
                <Input value={comment} onChange={(event) => setComment(event.target.value)} maxLength={500} placeholder="Facultatif" disabled={locked} />
              </div>
              <Button type="submit" className="h-9 shrink-0 px-3 sm:h-10 sm:px-4" disabled={saving || locked}>
                {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
                {current && !locked ? 'Corriger' : 'Déclarer'}
              </Button>
            </div>
          </form>
          {locked && (
            <FeedbackPanel
              className="mt-3"
              tone="info"
              title="Caisse reçue par votre chef d'agence"
              description={`Montant reçu : ${money(current.cloture.montant_recu)}. La déclaration ne peut plus changer.`}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Mes clôtures</CardTitle>
          <CardDescription>
            {lastSystemDay
              ? `État du système importé jusqu'au ${formatDay(lastSystemDay)}. Les écarts des jours suivants apparaîtront après l'import.`
              : "L'état du système n'est pas encore disponible : les écarts apparaîtront après l'import."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <FeedbackPanel tone="danger" title="Chargement impossible" description={describeError(error, 'ClotureCaisseGuichetiere')} actions={<Button size="sm" variant="outline" onClick={reload}>Réessayer</Button>} />
          ) : loading ? (
            <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : rows.length === 0 ? (
            <EmptyState compact title="Aucune clôture" description={`Vos déclarations des ${HISTORY_DAYS} derniers jours s'afficheront ici.`} />
          ) : (
            <Table className="responsive-cards">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Remis</TableHead>
                  <TableHead>Dû</TableHead>
                  <TableHead>Écart</TableHead>
                  <TableHead>État</TableHead>
                  <TableHead><span className="sr-only">Action</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, index) => (
                  <motion.tr key={row.key} {...rowEntrance(index, { y: 12 })} className="border-b border-border">
                    <TableCell data-label="Date" className="font-medium">{formatDay(row.day)}</TableCell>
                    <TableCell data-label="Remis">{money(row.remis)}</TableCell>
                    <TableCell data-label="Dû">{money(row.du)}</TableCell>
                    <TableCell data-label="Écart" className={ecartClass(row.ecart)}>{signedMoney(row.ecart)}</TableCell>
                    <TableCell data-label="État">
                      <ClotureEtatBadge etat={row.etat} />
                      {row.cloture?.motif_ecart && <p className="mt-1 text-xs text-muted-foreground">{motifLabel(row.cloture.motif_ecart)}</p>}
                      {row.cloture?.decision_commentaire && <p className="mt-1 text-xs text-muted-foreground">« {row.cloture.decision_commentaire} »</p>}
                    </TableCell>
                    <TableCell data-label="Action">
                      {row.etat === CLOTURE_ETATS.NON_DECLAREE && (
                        <Button size="sm" variant="outline" onClick={() => setDay(row.day)}>Déclarer ce jour</Button>
                      )}
                      {row.cloture && JUSTIFIABLE.includes(row.etat) && canJustify(row.cloture) && (
                        <Button size="sm" variant={row.etat === CLOTURE_ETATS.A_JUSTIFIER ? 'default' : 'outline'} onClick={() => setJustifying(row)}>
                          {row.etat === CLOTURE_ETATS.A_JUSTIFIER ? 'Justifier' : 'Modifier la justification'}
                        </Button>
                      )}
                    </TableCell>
                  </motion.tr>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <JustifyDialog row={justifying} open={Boolean(justifying)} onOpenChange={(open) => { if (!open) setJustifying(null); }} onSubmit={justify} />
    </motion.div>
  );
}
