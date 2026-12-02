import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, ClipboardCheck, Coins, Inbox, Loader2, RefreshCw, Repeat, TrendingDown, UserX } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/ui/empty-state';
import FeedbackPanel from '@/components/ui/feedback-panel';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { useToast } from '@/components/ui/use-toast';
import { describeError } from '@/lib/errors';
import { rowEntrance } from '@/lib/rowEntrance';
import { useClotureCaisse } from '@/hooks/useClotureCaisse';
import {
  CLOTURE_ETATS, CLOTURE_ETAT_LABELS, DECLARANTS, ETATS_A_TRAITER, addDays, canDecide, historyByGuichetiere, localDay, motifLabel,
  summarizeClotures,
} from '@/features/caisse/clotureCaisseModel';
import { ClotureEtatBadge, DecideDialog, ReceiveDialog } from './ClotureDialogs';
import { ecartClass, formatDay, money, signedMoney } from './caisseFormat';

const ALL = '__all__';
const PRESETS = [
  { value: 'jour', label: "Aujourd'hui", days: 1, offset: 0 },
  { value: 'hier', label: 'Hier', days: 1, offset: 1 },
  { value: '7j', label: '7 derniers jours', days: 7, offset: 0 },
  { value: '30j', label: '30 derniers jours', days: 30, offset: 0 },
];
const periodOf = (preset, today) => {
  const { days, offset } = PRESETS.find((item) => item.value === preset) || PRESETS[2];
  const to = addDays(today, -offset);
  return { from: addDays(to, -(days - 1)), to };
};
const ETAT_FILTERS = [
  { value: ALL, label: 'Tous les états' },
  { value: 'a_traiter', label: 'À traiter' },
  ...Object.entries(CLOTURE_ETAT_LABELS).map(([value, label]) => ({ value, label })),
];

/**
 * Suivi des clôtures d'un périmètre.
 * @param scope   { kind: 'agence' | 'secteur' | 'national', agences?, secteur? }
 * @param canAct  réception, saisie et décision (chef d'agence ; Exploitation en écriture)
 * @param actor   { nom, role: DECLARANTS.CHEF_AGENCE | DECLARANTS.EXPLOITATION }
 */
export default function ClotureCaisseSupervision({ scope, canAct = false, actor = {}, title = 'Clôtures de caisse', description, defaultPreset = '7j', showHeader = true }) {
  const { toast } = useToast();
  const today = localDay();
  const [preset, setPreset] = useState(defaultPreset);
  const [etatFilter, setEtatFilter] = useState('a_traiter');
  const [agenceFilter, setAgenceFilter] = useState(ALL);
  const [receiving, setReceiving] = useState(null);
  const [deciding, setDeciding] = useState(null);
  const [savingSnapshots, setSavingSnapshots] = useState(false);
  const period = useMemo(() => periodOf(preset, today), [preset, today]);
  const data = useClotureCaisse({ scope, period });
  const { repository, rows, recidives, settings, lastSystemDay, pendingSnapshots, people, loading, error, systemError, reload } = data;
  const showAgence = scope.kind !== 'agence';

  const agenceOptions = useMemo(() => [...new Set(rows.map((row) => row.agence).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')), [rows]);
  const scoped = useMemo(() => (agenceFilter === ALL ? rows : rows.filter((row) => row.agence === agenceFilter)), [rows, agenceFilter]);
  const visible = useMemo(() => {
    if (etatFilter === ALL) return scoped;
    if (etatFilter === 'a_traiter') return scoped.filter((row) => ETATS_A_TRAITER.includes(row.etat));
    return scoped.filter((row) => row.etat === etatFilter);
  }, [scoped, etatFilter]);
  const summary = useMemo(() => summarizeClotures(scoped), [scoped]);
  const history = useMemo(() => historyByGuichetiere(scoped), [scoped]);
  const scopedRecidives = useMemo(() => (agenceFilter === ALL ? recidives : recidives.filter((entry) => entry.agence === agenceFilter)), [recidives, agenceFilter]);
  const systemLate = lastSystemDay && lastSystemDay < period.to;

  const fail = (cause, titleText) => {
    toast({ title: titleText, description: describeError(cause, 'ClotureCaisseSupervision'), variant: 'destructive' });
    return false;
  };

  const receive = async ({ montant, commentaire }) => {
    const row = receiving;
    try {
      if (row.cloture) {
        await repository.receive(row.cloture, { montant, by: actor.nom, due: row.due, settings });
      } else {
        const person = people.find((item) => String(item.codePrepose ?? '').trim() === row.code) || { codePrepose: row.code };
        await repository.declareAndReceive({
          guichetiere: { codePrepose: row.code, id: person.id, nom: row.nom },
          scope: await repository.scopeOf(row.agence),
          day: row.day, montant, commentaire: commentaire.trim(), by: actor.nom, due: row.due, settings,
          role: actor.role || DECLARANTS.CHEF_AGENCE,
        });
      }
      toast({ title: 'Réception enregistrée', description: `${row.nom} · ${money(montant)}`, className: 'bg-success text-success-foreground' });
      await reload();
      return true;
    } catch (cause) {
      return fail(cause, 'Réception impossible');
    }
  };

  const decide = async ({ decision, commentaire }) => {
    try {
      await repository.decide(deciding, { decision, commentaire, by: actor.nom });
      toast({ title: decision === 'validee' ? 'Écart validé' : 'Écart refusé', description: deciding.nom });
      await reload();
      return true;
    } catch (cause) {
      return fail(cause, 'Décision impossible');
    }
  };

  const saveSnapshots = async () => {
    setSavingSnapshots(true);
    try {
      const count = await repository.saveSnapshots(rows);
      toast({ title: 'Écarts enregistrés', description: `${count} clôture(s) rapprochée(s) avec l'état du système.`, className: 'bg-success text-success-foreground' });
      await reload();
    } catch (cause) {
      fail(cause, 'Enregistrement impossible');
    } finally {
      setSavingSnapshots(false);
    }
  };

  const actionOf = (row) => {
    if (!canAct) return null;
    if (row.etat === CLOTURE_ETATS.A_RECEVOIR) return <Button size="sm" onClick={() => setReceiving(row)}>Recevoir</Button>;
    if (row.etat === CLOTURE_ETATS.NON_DECLAREE) return <Button size="sm" variant="outline" onClick={() => setReceiving(row)}>Saisir</Button>;
    if (canDecide(row)) return <Button size="sm" onClick={() => setDeciding(row)}>Trancher</Button>;
    return null;
  };

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="space-y-4">
      {showHeader && (
        <Card variant="accent">
          <CardHeader>
            <PageHeader
              icon={<Coins />}
              title={title}
              description={description || "Montants remis par les guichetières, comparés à l'état du système."}
              actions={(
                <Button variant="outline" size="sm" onClick={reload} disabled={loading}>
                  <RefreshCw className="mr-2 h-4 w-4" /> Actualiser
                </Button>
              )}
            />
          </CardHeader>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-5">
        <KpiStatCard icon={Inbox} label="À recevoir" value={summary.a_recevoir || 0} tone="amber" />
        <KpiStatCard icon={UserX} label="Non déclarées" value={summary.non_declaree || 0} tone={summary.non_declaree ? 'red' : 'primary'} />
        <KpiStatCard icon={AlertTriangle} label="À justifier" value={summary.a_justifier || 0} tone={summary.a_justifier ? 'red' : 'primary'} />
        <KpiStatCard icon={ClipboardCheck} label="À trancher" value={summary.a_valider || 0} tone="amber" />
        <KpiStatCard icon={TrendingDown} label="Manquant" value={money(summary.manquant)} helper={summary.excedent ? `Excédent : ${money(summary.excedent)}` : ''} tone="red" />
      </div>

      <Card>
        <CardHeader className="gap-3">
          {/* Compact : deux filtres par ligne sur téléphone, quatre dès 1024 px. */}
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            <div className="min-w-0 space-y-1.5">
              <Label>Période</Label>
              <Select value={preset} onValueChange={setPreset}>
                <SelectTrigger className="min-w-0 whitespace-nowrap [&>span]:truncate"><SelectValue /></SelectTrigger>
                <SelectContent>{PRESETS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label>État</Label>
              <Select value={etatFilter} onValueChange={setEtatFilter}>
                <SelectTrigger className="min-w-0 whitespace-nowrap [&>span]:truncate"><SelectValue /></SelectTrigger>
                <SelectContent>{ETAT_FILTERS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {showAgence && (
              <div className="min-w-0 space-y-1.5">
                <Label>Agence</Label>
                <Select value={agenceFilter} onValueChange={setAgenceFilter}>
                  <SelectTrigger className="min-w-0 whitespace-nowrap [&>span]:truncate"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Toutes les agences</SelectItem>
                    {agenceOptions.map((nom) => <SelectItem key={nom} value={nom}>{nom}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            {canAct && pendingSnapshots > 0 && (
              <div className="col-span-2 flex items-end sm:col-span-1">
                <Button variant="outline" onClick={saveSnapshots} disabled={savingSnapshots} title="Enregistre l'écart des clôtures reçues, d'après l'état du système">
                  {savingSnapshots ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Repeat className="mr-2 h-4 w-4" />}
                  {`Enregistrer les écarts (${pendingSnapshots})`}
                </Button>
              </div>
            )}
          </div>
          {systemError ? (
            <FeedbackPanel tone="warning" title="État du système indisponible" description="Les montants dus ne peuvent pas être calculés pour le moment. Les déclarations restent consultables." />
          ) : systemLate ? (
            <FeedbackPanel tone="info" title={`État du système importé jusqu'au ${formatDay(lastSystemDay)}`} description="Les écarts des jours suivants apparaîtront après l'import." />
          ) : !lastSystemDay && !loading ? (
            <FeedbackPanel tone="info" title="État du système pas encore importé" description="Les écarts apparaîtront après l'import." />
          ) : null}
        </CardHeader>
        <CardContent>
          {error ? (
            <FeedbackPanel tone="danger" title="Chargement impossible" description={describeError(error, 'ClotureCaisseSupervision')} actions={<Button size="sm" variant="outline" onClick={reload}>Réessayer</Button>} />
          ) : loading ? (
            <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : (
            <Tabs defaultValue="clotures">
              <TabsList className="mb-4">
                <TabsTrigger value="clotures">Clôtures</TabsTrigger>
                <TabsTrigger value="guichetieres">Par guichetière</TabsTrigger>
                <TabsTrigger value="recidives">{scopedRecidives.length > 0 ? `Écarts répétés (${scopedRecidives.length})` : 'Écarts répétés'}</TabsTrigger>
              </TabsList>

              <TabsContent value="clotures">
                {visible.length === 0 ? (
                  <EmptyState compact title="Aucune clôture" description={etatFilter === 'a_traiter' ? 'Rien à traiter sur cette période.' : 'Aucune clôture ne correspond à ces critères.'} />
                ) : (
                  <Table className="responsive-cards">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Guichetière</TableHead>
                        {showAgence && <TableHead>Agence</TableHead>}
                        <TableHead>Déclaré</TableHead>
                        <TableHead>Reçu</TableHead>
                        <TableHead>Dû</TableHead>
                        <TableHead>Écart</TableHead>
                        <TableHead>État</TableHead>
                        <TableHead><span className="sr-only">Action</span></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visible.map((row, index) => (
                        <motion.tr key={row.key} {...rowEntrance(index, { y: 12 })} className="border-b border-border">
                          <TableCell data-label="Date">{formatDay(row.day)}</TableCell>
                          <TableCell data-label="Guichetière">
                            <div className="font-medium text-foreground">{row.nom}</div>
                            <div className="font-mono text-xs text-muted-foreground">{row.code}</div>
                          </TableCell>
                          {showAgence && <TableCell data-label="Agence">{row.agence || '—'}</TableCell>}
                          <TableCell data-label="Déclaré">{row.cloture ? money(row.cloture.montant_declare) : '—'}</TableCell>
                          <TableCell data-label="Reçu">{row.cloture?.montant_recu != null ? money(row.cloture.montant_recu) : '—'}</TableCell>
                          <TableCell data-label="Dû">{money(row.du)}</TableCell>
                          <TableCell data-label="Écart" className={ecartClass(row.ecart)}>{signedMoney(row.ecart)}</TableCell>
                          <TableCell data-label="État">
                            <ClotureEtatBadge etat={row.etat} />
                            {row.cloture?.motif_ecart && <p className="mt-1 text-xs text-muted-foreground">{motifLabel(row.cloture.motif_ecart)}</p>}
                          </TableCell>
                          <TableCell data-label="Action">{actionOf(row)}</TableCell>
                        </motion.tr>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </TabsContent>

              <TabsContent value="guichetieres">
                {history.length === 0 ? (
                  <EmptyState compact title="Aucune guichetière" description="Aucune clôture ni opération sur cette période." />
                ) : (
                  <Table className="responsive-cards">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Guichetière</TableHead>
                        {showAgence && <TableHead>Agence</TableHead>}
                        <TableHead>Clôtures</TableHead>
                        <TableHead>Non déclarées</TableHead>
                        <TableHead>Écarts négatifs</TableHead>
                        <TableHead>Refusés</TableHead>
                        <TableHead>Manquant</TableHead>
                        <TableHead>Excédent</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {history.map((entry, index) => (
                        <motion.tr key={entry.code} {...rowEntrance(index, { y: 12 })} className="border-b border-border">
                          <TableCell data-label="Guichetière">
                            <div className="font-medium text-foreground">{entry.nom}</div>
                            <div className="font-mono text-xs text-muted-foreground">{entry.code}</div>
                          </TableCell>
                          {showAgence && <TableCell data-label="Agence">{entry.agence || '—'}</TableCell>}
                          <TableCell data-label="Clôtures">{entry.clotures}</TableCell>
                          <TableCell data-label="Non déclarées" className={entry.nonDeclarees ? 'font-semibold text-destructive' : ''}>{entry.nonDeclarees}</TableCell>
                          <TableCell data-label="Écarts négatifs" className={entry.ecartsNegatifs ? 'font-semibold text-destructive' : ''}>{entry.ecartsNegatifs}</TableCell>
                          <TableCell data-label="Refusés">{entry.refusees}</TableCell>
                          <TableCell data-label="Manquant" className={ecartClass(-entry.manquant)}>{money(entry.manquant)}</TableCell>
                          <TableCell data-label="Excédent">{money(entry.excedent)}</TableCell>
                        </motion.tr>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </TabsContent>

              <TabsContent value="recidives">
                <CardTitle className="mb-1">Écarts négatifs répétés</CardTitle>
                <CardDescription className="mb-4">
                  {`Guichetières avec au moins ${settings.recidiveSeuil} écart(s) négatif(s) hors tolérance sur les ${settings.recidiveJours} derniers jours. Réglable dans Paramètres → Clôture de caisse.`}
                </CardDescription>
                {scopedRecidives.length === 0 ? (
                  <EmptyState compact title="Aucun écart répété" />
                ) : (
                  <Table className="responsive-cards">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Guichetière</TableHead>
                        {showAgence && <TableHead>Agence</TableHead>}
                        <TableHead>Écarts négatifs</TableHead>
                        <TableHead>Manquant</TableHead>
                        <TableHead>Dernier écart</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {scopedRecidives.map((entry, index) => (
                        <motion.tr key={entry.code} {...rowEntrance(index, { y: 12 })} className="border-b border-border">
                          <TableCell data-label="Guichetière">
                            <div className="font-medium text-foreground">{entry.nom}</div>
                            <div className="font-mono text-xs text-muted-foreground">{entry.code}</div>
                          </TableCell>
                          {showAgence && <TableCell data-label="Agence">{entry.agence || '—'}</TableCell>}
                          <TableCell data-label="Écarts négatifs" className="font-semibold text-destructive">{entry.count}</TableCell>
                          <TableCell data-label="Manquant" className="font-semibold text-destructive">{money(entry.manquant)}</TableCell>
                          <TableCell data-label="Dernier écart">{formatDay(entry.last)}</TableCell>
                        </motion.tr>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </TabsContent>
            </Tabs>
          )}
        </CardContent>
      </Card>

      <ReceiveDialog row={receiving} open={Boolean(receiving)} onOpenChange={(open) => { if (!open) setReceiving(null); }} onSubmit={receive} />
      <DecideDialog row={deciding} open={Boolean(deciding)} onOpenChange={(open) => { if (!open) setDeciding(null); }} onSubmit={decide} />
    </motion.div>
  );
}
