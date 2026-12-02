import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, ClipboardCheck, Loader2, MapPin, PlayCircle, Repeat, Smartphone, Wrench } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import { usePageState } from '@/hooks/usePageState';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import PlanificationMobi from '@/components/mobi/PlanificationMobi';
import { useSpaceTabEnabled } from '@/hooks/useSpaceTabEnabled';
import { Button } from '@/components/ui/button';
import ChoiceButtons from '@/components/ui/choice-buttons';
import FormField from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import { Combobox } from '@/components/ui/Combobox';
import { useToast } from '@/components/ui/use-toast';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import SignaturePad from '@/components/mobi/SignaturePad';
import { supabase } from '@/lib/supabaseClient';
import { describeError, reportError } from '@/lib/errors';
import { appLocale } from '@/i18n/language';
import { availableMobiTerminals } from '@/lib/mobiParc';
import {
  CODE_TYPES, INTERVENTION_TYPES, INTERVENTION_TYPE_LABELS, SIGNATAIRES, SIGNATAIRE_LABELS,
  activeCodes, activePoints, interventionError, interventionPayload,
} from '@/features/mobi/mobiMaintenanceModel';
import { createMobiMaintenanceRepository, isMobiMaintenanceNotInstalledError } from '@/features/mobi/mobiMaintenanceRepository';
import { CRENEAU_LABELS, PLANNING_ETATS, PLANNING_ETAT_META, PLANNING_STATUTS, addDays, localDate, planningEtat, technicianTodo } from '@/features/mobi/mobiPlanningModel';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { useFeature } from '@/hooks/useFeatureFlags';
import { STORAGE_BUCKET } from '@/lib/clientConfig';
import MesDemandesValidation from '@/components/validationIntervention/MesDemandesValidation';
import { VALIDATION_FEATURES, pendingPlanningIds, requestMobi, reservedReplacements } from '@/features/validationIntervention/validationInterventionModel';
import { createValidationInterventionRepository } from '@/features/validationIntervention/validationInterventionRepository';
import { notifyValidation } from '@/features/validationIntervention/validationInterventionActions';

const HISTORY_DAYS = 60;
const TODO_DAYS = 14;
const EMPTY_DRAFT = {
  planningId: null, pointUid: '', type: INTERVENTION_TYPES.PREVENTIVE, codePanne: '', commentaire: '',
  remplacer: false, nouveauTerminal: '', signataireRole: SIGNATAIRES.GUICHETIERE, signataireNom: '', signature: null, signatureTechnicien: null,
};

const formatDateTime = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString(appLocale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';
};

// Jour prévu (AAAA-MM-JJ, date locale) affiché avec le jour de la semaine.
const formatDay = (value) => {
  const [y, m, d] = String(value || '').slice(0, 10).split('-').map(Number);
  return y ? new Date(y, m - 1, d).toLocaleDateString(appLocale(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
};

// En-tête d'une signature, comme la fiche 20XX : titre et signataire, statut à droite (même ligne).
const SignatureHeader = ({ title, name, signed }) => (
  <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
    <div className="min-w-0">
      <h4 className="font-medium text-primary">{title}</h4>
      <p className="truncate text-sm text-muted-foreground" translate="no">{name}</p>
    </div>
    <span className={`inline-flex w-fit shrink-0 rounded-pill px-2.5 py-0.5 text-xs font-medium ${signed ? 'bg-success-muted text-success-muted-foreground' : 'bg-warning-muted text-warning-muted-foreground'}`}>
      {signed ? 'Signée' : 'En attente'}
    </span>
  </div>
);

// Choix exclusif sous forme de boutons (type d'intervention, signataire) : composant partagé.
const Choice = ChoiceButtons;

/**
 * Espace Technicien → Terminaux MOBI : intervention préventive ou curative sur un point de vente
 * Mobi, avec remplacement éventuel du terminal (pris dans le stock disponible ; l'ancien part au
 * stock défectueux), signée par le chef d'agence ou la guichetière.
 * Avec la validation des interventions MOBI : le technicien signe seul et envoie l'intervention au
 * chef d'agence ou à la guichetière, qui la valide depuis son espace (tout est enregistré alors).
 */
const InterventionMobiPanel = ({ technicien }) => {
  // Sous-onglet « Mon planning Terminaux MOBI » (calendrier, liste, carte de ses interventions MOBI), activable.
  const tabEnabled = useSpaceTabEnabled('espace-technicien', technicien?.appSpaceProfile);
  const showPlanning = tabEnabled('mobi.planning');
  const [tab, setTab] = usePageState('technicien-mobi', 'onglet', 'intervention');
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const repository = useMemo(() => createMobiMaintenanceRepository(supabase), []);
  const remoteValidation = useFeature(VALIDATION_FEATURES.mobi);
  const validationRepository = useMemo(() => createValidationInterventionRepository(supabase, { bucket: STORAGE_BUCKET }), []);
  // Demandes en attente : terminaux de remplacement réservés, plannings déjà réalisés en attente.
  const [pendingRequests, setPendingRequests] = useState([]);
  const [data, setData] = useState({ points: [], terminals: [], codes: [], history: [] });
  const [loading, setLoading] = useState(true);
  const [notInstalled, setNotInstalled] = useState(false);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [padKey, setPadKey] = useState(0);
  const [planning, setPlanning] = useState([]);
  // Filtres de la sélection du point de vente (comme la sélection du terminal 20XX).
  const [regionFilter, setRegionFilter] = useState('');
  const [agenceFilter, setAgenceFilter] = useState('');
  const set = (patch) => setDraft((current) => ({ ...current, ...patch }));
  const myName = [technicien?.prenom, technicien?.nom].filter(Boolean).join(' ') || technicien?.matricule || 'Technicien';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const since = new Date(Date.now() - HISTORY_DAYS * 24 * 3600 * 1000).toISOString();
      const [points, terminals, codes, history] = await Promise.all([
        repository.listActivePoints(),
        repository.listTerminals(),
        repository.listCodes(),
        technicien?.id != null ? repository.listInterventions({ technicienId: technicien.id, since, limit: 30 }) : [],
      ]);
      setData({ points: points || [], terminals: terminals || [], codes: codes || [], history: history || [] });
      setNotInstalled(false);
      if (remoteValidation) {
        setPendingRequests(await validationRepository.listReserved('mobi').catch((reserveError) => {
          reportError(reserveError, { where: 'InterventionMobiPanel.validations' });
          return [];
        }));
      }
    } catch (error) {
      if (isMobiMaintenanceNotInstalledError(error)) setNotInstalled(true);
      else toast({ title: 'Chargement impossible', description: describeError(error, 'InterventionMobiPanel'), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [repository, technicien?.id, toast, remoteValidation, validationRepository]);

  useEffect(() => { load(); }, [load]);

  // Interventions planifiées par l'Exploitation (temps réel).
  useLiveRefresh('ma-planification-mobi', [{
    key: 'planning',
    tables: ['mobi_planning'],
    load: async () => {
      try {
        setPlanning(await repository.listPlanning({ technicienId: technicien.id, statuts: [PLANNING_STATUTS.PLANIFIEE], to: addDays(localDate(), TODO_DAYS) }) || []);
      } catch (error) {
        if (!isMobiMaintenanceNotInstalledError(error)) reportError(error, { where: 'InterventionMobiPanel' });
      }
    },
  }], { enabled: technicien?.id != null && !notInstalled });
  const todo = useMemo(() => technicianTodo(planning, technicien?.id, { horizonDays: TODO_DAYS }), [planning, technicien?.id]);
  const startPlanned = (row) => {
    setDraft({ ...EMPTY_DRAFT, planningId: row.id, pointUid: row.point_vente_uid, type: row.type });
    setPadKey((value) => value + 1);
    window.requestAnimationFrame(() => document.getElementById('mobi-intervention-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const points = useMemo(() => activePoints(data.points), [data.points]);
  const point = points.find((row) => row.pointVenteUid === draft.pointUid) || null;
  const pannes = useMemo(() => activeCodes(data.codes, CODE_TYPES.PANNE), [data.codes]);
  const reserved = useMemo(() => reservedReplacements(pendingRequests, 'mobi'), [pendingRequests]);
  const awaiting = useMemo(() => pendingPlanningIds(pendingRequests), [pendingRequests]);
  const stock = useMemo(() => availableMobiTerminals(data.terminals, data.points)
    .filter((terminal) => !reserved.has(String(terminal.reference || '').trim().toLowerCase())), [data.terminals, data.points, reserved]);

  // Signataire prérempli automatiquement d'après le point de vente : sa guichetière (nom de la fiche, sinon
  // d'après son matricule) ou le chef de son agence (par nom d'agence, sinon par code PDV). Reste modifiable.
  const [signataireLookup, setSignataireLookup] = useState('idle'); // idle | loading | found | missing
  useEffect(() => {
    if (!point) { setSignataireLookup('idle'); return undefined; }
    let active = true;
    const apply = (nom) => {
      if (!active) return;
      set({ signataireNom: nom || '' });
      setSignataireLookup(nom ? 'found' : 'missing');
    };
    if (draft.signataireRole === SIGNATAIRES.GUICHETIERE && point.guichetiereNom) {
      apply(point.guichetiereNom);
      return () => { active = false; };
    }
    set({ signataireNom: '' });
    setSignataireLookup('loading');
    const lookup = draft.signataireRole === SIGNATAIRES.GUICHETIERE
      ? repository.guichetiereByMatricule(point.guichetiereMatricule)
      : repository.chefOfAgence(point.agenceNom, point.agenceCodePDV);
    lookup.then(apply).catch((lookupError) => { reportError(lookupError, { where: 'InterventionMobiPanel.signataire' }); apply(null); });
    return () => { active = false; };
  }, [point?.pointVenteUid, draft.signataireRole]); // eslint-disable-line react-hooks/exhaustive-deps

  const planned = draft.planningId ? planning.find((row) => row.id === draft.planningId) : null;
  const uniqueSorted = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const regionOptions = uniqueSorted(points.map((row) => row.region)).map((value) => ({ value, label: value }));
  const agenceOptions = uniqueSorted(points.filter((row) => !regionFilter || row.region === regionFilter).map((row) => row.agenceNom))
    .map((value) => ({ value, label: value }));
  const pointOptions = points
    .filter((row) => (!regionFilter || row.region === regionFilter) && (!agenceFilter || row.agenceNom === agenceFilter))
    .map((row) => ({
      value: row.pointVenteUid,
      label: `${row.codePointVente} · ${row.agenceNom} · ${row.terminalReference}${row.guichetiereNom ? ` · ${row.guichetiereNom}` : ''}`,
    }));
  const pointDraft = { ...draft, point };
  const error = interventionError(pointDraft, { availableReferences: stock.map((terminal) => terminal.reference), remote: remoteValidation });

  const submit = async () => {
    if (error) {
      toast({ title: 'Intervention incomplète', description: error, variant: 'destructive' });
      return;
    }
    if (draft.remplacer) {
      const ok = await confirm({
        title: 'Remplacer le terminal ?',
        description: remoteValidation
          ? `À la validation, le point de vente ${point.codePointVente} recevra ${draft.nouveauTerminal} ; ${point.terminalReference} partira au stock défectueux.`
          : `Le point de vente ${point.codePointVente} reçoit ${draft.nouveauTerminal} ; ${point.terminalReference} part au stock défectueux.`,
        confirmLabel: 'Remplacer',
      });
      if (!ok) return;
    }
    if (remoteValidation) {
      await sendForValidation();
      return;
    }
    setSaving(true);
    try {
      await repository.enregistrerIntervention(interventionPayload(pointDraft, technicien));
      toast({
        title: 'Intervention enregistrée',
        description: draft.remplacer ? `${point.codePointVente} : ${point.terminalReference} remplacé par ${draft.nouveauTerminal}.` : point.codePointVente,
        className: 'bg-success text-success-foreground',
      });
      setDraft(EMPTY_DRAFT);
      setPadKey((value) => value + 1);
      setPlanning((rows) => rows.filter((row) => row.id !== draft.planningId));
      load();
    } catch (failure) {
      toast({ title: 'Échec', description: describeError(failure, 'InterventionMobiPanel'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  // Validation à distance : la demande part au chef d'agence ou à la guichetière ; rien n'est
  // enregistré (intervention, remplacement, planning) avant sa validation.
  const sendForValidation = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast({ title: 'Connexion requise', description: 'La demande de validation part au signataire : reconnectez-vous puis réessayez.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const person = draft.signataireRole === SIGNATAIRES.GUICHETIERE
        ? await validationRepository.guichetiere(point.guichetiereMatricule).catch(() => null)
        : await validationRepository.chefAgence(point.agenceNom, point.agenceCodePDV).catch(() => null);
      const panne = pannes.find((code) => code.code === draft.codePanne);
      const request = requestMobi({
        point,
        payload: interventionPayload(pointDraft, technicien),
        planningId: draft.planningId || null,
        codeLabel: panne ? `${panne.code} · ${panne.libelle}` : '',
        destinataire: {
          role: draft.signataireRole,
          nom: draft.signataireNom,
          id: person?.id ?? null,
          matricule: draft.signataireRole === SIGNATAIRES.GUICHETIERE ? point.guichetiereMatricule : (person?.matricule || null),
        },
      });
      request.fiche = { codeLabel: panne ? `${panne.code} - ${panne.libelle}` : '', techMatricule: technicien?.matricule || '' };
      const { id } = await validationRepository.demander(request);
      notifyValidation('demande', { ...request, id });
      toast({
        title: 'Intervention envoyée pour validation',
        description: `${draft.signataireNom} doit la signer et la valider. L'intervention et la fiche seront enregistrées à sa validation.`,
        className: 'bg-success text-success-foreground',
      });
      setDraft(EMPTY_DRAFT);
      setPadKey((value) => value + 1);
      load();
    } catch (failure) {
      toast({ title: 'Envoi impossible', description: describeError(failure, 'InterventionMobiPanel'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const header = (
    <Card variant="accent">
      <CardHeader>
        <PageHeader icon={<Smartphone />} title="Terminaux MOBI" description="Intervention préventive ou curative sur un point de vente Mobi, avec remplacement du terminal si besoin." />
      </CardHeader>
    </Card>
  );

  if (notInstalled) {
    return <div className="space-y-4">{header}<Card><CardContent className="p-6"><EmptyState compact title="Maintenance MOBI non installée" description="Contactez l'exploitation." /></CardContent></Card></div>;
  }

  return (
    <Tabs value={showPlanning ? tab : 'intervention'} onValueChange={setTab}>
    <div className="space-y-4">
      {header}

      {showPlanning ? (
        <TabsList className="grid h-auto w-full grid-cols-2">
          <TabsTrigger value="intervention">Interventions</TabsTrigger>
          <TabsTrigger value="planning">Mon planning Terminaux MOBI</TabsTrigger>
        </TabsList>
      ) : null}

      {showPlanning && tab === 'planning' ? (
        <PlanificationMobi technicienId={technicien?.id} onItemOpen={(row) => { setTab('intervention'); startPlanned(row); }} />
      ) : (
      <>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5 text-primary" /> {`Mes interventions planifiées (${todo.length})`}</CardTitle>
          <CardDescription>{`En retard et sur les ${TODO_DAYS} prochains jours.`}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {todo.length === 0 ? <EmptyState compact plain title="Aucune intervention planifiée" /> : todo.map((row) => {
            const etat = planningEtat(row);
            return (
              <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm" data-planning={row.code_point_vente}>
                <div className="min-w-0">
                  <p className="font-medium text-foreground"><span translate="no">{row.code_point_vente}</span> · <span translate="no">{row.agence_nom}</span></p>
                  <p className="text-muted-foreground">
                    <span>{formatDay(row.date_prevue)}</span> · <span>{CRENEAU_LABELS[row.creneau]}</span> · <span>{INTERVENTION_TYPE_LABELS[row.type]}</span>
                  </p>
                  {row.notes ? <p className="text-xs text-muted-foreground">{row.notes}</p> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {awaiting.has(String(row.id)) ? (
                    <StatusBadge tone="warning">En attente de validation</StatusBadge>
                  ) : (
                    <>
                      <StatusBadge tone={PLANNING_ETAT_META[etat].tone}>
                        {etat === PLANNING_ETATS.EN_RETARD ? <AlertTriangle className="mr-1 inline h-3 w-3" /> : null}{PLANNING_ETAT_META[etat].label}
                      </StatusBadge>
                      <Button type="button" size="sm" onClick={() => startPlanned(row)} disabled={saving || draft.planningId === row.id}>
                        <PlayCircle className="mr-1.5 h-4 w-4" /> Réaliser
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {remoteValidation ? <MesDemandesValidation cible="mobi" technicien={technicien} /> : null}

      <Card id="mobi-intervention-form">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2"><Wrench className="h-5 w-5 text-primary" /> Fiche d'intervention</CardTitle>
          <CardDescription>
            {remoteValidation
              ? "Choisissez le point de vente, décrivez l'intervention, signez puis envoyez-la pour validation."
              : "Choisissez le point de vente, décrivez l'intervention puis faites signer."}
          </CardDescription>
          {planned ? (
            <p className="mt-2 rounded-lg border border-info/30 bg-info-muted px-3 py-2 text-sm text-info-muted-foreground">
              <span>Intervention planifiée</span> : <span translate="no">{planned.code_point_vente}</span> · <span>{CRENEAU_LABELS[planned.creneau]}</span>
            </p>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-5">
          {loading && !points.length ? (
            <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : (
            <>
              {/* Même présentation que « Sélection du Terminal » (onglet 20XX) : panneau avec titre et aide. */}
              <section className="space-y-3 rounded-xl border border-border bg-muted/20 p-3 sm:p-4" aria-labelledby="mobi-selection-point">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><MapPin className="h-4 w-4" aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <h3 id="mobi-selection-point" className="text-base font-semibold text-primary">Sélection du point de vente</h3>
                    <p className="text-xs text-muted-foreground">Choisissez le point de vente concerné par l'intervention.</p>
                  </div>
                </div>
                {/* Filtres : région et agence côte à côte, puis le point de vente (liste filtrée, avec recherche). */}
                {/* Une valeur choisie s'affiche seule : le nom du champ n'apparaît qu'à vide. */}
                <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)] [&_.combobox-value-prefix]:hidden">
                  <FormField inline label="Région" id="mobi-region">
                    <Combobox
                      options={[{ value: '', label: 'Toutes' }, ...regionOptions]}
                      value={regionFilter}
                      onSelect={(value) => { setRegionFilter(value); setAgenceFilter(''); }}
                      searchPlaceholder="Rechercher une région..."
                      emptyText="Aucune région."
                      disabled={saving}
                    />
                  </FormField>
                  <FormField inline label="Agence" id="mobi-agence">
                    <Combobox
                      options={[{ value: '', label: 'Toutes' }, ...agenceOptions]}
                      value={agenceFilter}
                      onSelect={setAgenceFilter}
                      searchPlaceholder="Rechercher une agence..."
                      emptyText="Aucune agence."
                      disabled={saving}
                    />
                  </FormField>
                <div className="col-span-2 min-w-0 lg:col-span-1">
                  <FormField inline label="Point de vente" id="mobi-point">
                    <Combobox
                      options={pointOptions}
                      value={draft.pointUid}
                      onSelect={(value) => set({ pointUid: value, planningId: null, remplacer: false, nouveauTerminal: '' })}
                      searchPlaceholder="Code, agence, terminal ou guichetière..."
                      emptyText="Aucun point de vente actif."
                      disabled={saving}
                    />
                  </FormField>
                </div>
                </div>
                {point ? (
                  <div className="grid grid-cols-3 gap-2 text-xs sm:text-sm">
                    <p className="min-w-0"><span className="text-muted-foreground">Agence</span><br /><span className="block truncate font-medium" translate="no">{point.agenceNom}</span></p>
                    <p className="min-w-0"><span className="text-muted-foreground">Terminal en place</span><br /><span className="block truncate font-medium" translate="no">{point.terminalReference}</span></p>
                    <p className="min-w-0"><span className="text-muted-foreground">Guichetière</span><br /><span className="block truncate font-medium" translate="no">{point.guichetiereNom || point.guichetiereMatricule}</span></p>
                  </div>
                ) : null}
              </section>

              <div className="space-y-1.5">
                <p className="text-sm font-medium text-foreground">Type d'intervention</p>
                <Choice
                  label="Type d'intervention"
                  value={draft.type}
                  onChange={(type) => set({ type, codePanne: type === INTERVENTION_TYPES.PREVENTIVE ? '' : draft.codePanne })}
                  options={Object.values(INTERVENTION_TYPES).map((value) => ({ value, label: INTERVENTION_TYPE_LABELS[value] }))}
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mobi-panne">Code panne{draft.type === INTERVENTION_TYPES.CURATIVE ? ' *' : ''}</Label>
                <Combobox
                  id="mobi-panne"
                  options={pannes.map((code) => ({ value: code.code, label: `${code.code} · ${code.libelle}` }))}
                  value={draft.codePanne}
                  onSelect={(value) => set({ codePanne: value })}
                  placeholder={draft.type === INTERVENTION_TYPES.CURATIVE ? 'Choisir la panne constatée' : 'Facultatif'}
                  searchPlaceholder="Rechercher un code..."
                  emptyText="Aucun code panne."
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mobi-commentaire">Commentaire</Label>
                <Textarea id="mobi-commentaire" rows={2} value={draft.commentaire} onChange={(event) => set({ commentaire: event.target.value })} placeholder="Constat, opérations réalisées…" disabled={saving} />
              </div>

              <div className="space-y-3 rounded-xl border border-border p-3">
                <label className="flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 rounded border-input"
                    checked={draft.remplacer}
                    onChange={(event) => set({ remplacer: event.target.checked, nouveauTerminal: '' })}
                    disabled={saving || !point}
                  />
                  <span>
                    <span className="flex items-center gap-1.5 font-medium text-foreground"><Repeat className="h-4 w-4 text-primary" /> Remplacer le terminal</span>
                    <span className="text-muted-foreground">Le point de vente reçoit un terminal du stock disponible ; le terminal en place part au stock défectueux.</span>
                  </span>
                </label>
                {draft.remplacer ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="mobi-nouveau">Nouveau terminal *</Label>
                    <Combobox
                      id="mobi-nouveau"
                      options={stock.map((terminal) => ({ value: terminal.reference, label: `${terminal.reference} · ${terminal.modele || 'Sans modèle'}` }))}
                      value={draft.nouveauTerminal}
                      onSelect={(value) => set({ nouveauTerminal: value })}
                      placeholder={stock.length ? 'Choisir dans le stock disponible' : 'Aucun terminal disponible'}
                      searchPlaceholder="Référence ou modèle..."
                      emptyText="Aucun terminal disponible."
                      disabled={saving || !stock.length}
                    />
                    <p className="text-xs text-muted-foreground">{`${stock.length} terminal(aux) disponible(s).`}</p>
                  </div>
                ) : null}
              </div>

              {/* Même présentation que la fiche 20XX : titre et signataire, statut à droite, zone puis aide et « Effacer ». */}
              <div className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm sm:p-5" data-signature="technicien">
                <SignatureHeader title="Signature du technicien" name={myName} signed={Boolean(draft.signatureTechnicien)} />
                <SignaturePad key={`tech-${padKey}`} value={draft.signatureTechnicien} onChange={(signatureTechnicien) => set({ signatureTechnicien })} label="Signature : technicien" disabled={saving} bottomActions />
              </div>

              <div className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm sm:p-5" data-signature="agence">
                {remoteValidation ? (
                  <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                    <div className="min-w-0">
                      <h4 className="font-medium text-primary">Validation par l'agence</h4>
                      <p className="truncate text-sm text-muted-foreground" translate="no">{draft.signataireNom || SIGNATAIRE_LABELS[draft.signataireRole]}</p>
                    </div>
                    <StatusBadge tone="info">À distance</StatusBadge>
                  </div>
                ) : (
                  <SignatureHeader title="Signature de l'agence" name={draft.signataireNom || SIGNATAIRE_LABELS[draft.signataireRole]} signed={Boolean(draft.signature)} />
                )}
                <Choice
                  label="Signataire"
                  value={draft.signataireRole}
                  onChange={(signataireRole) => set({ signataireRole })}
                  options={Object.values(SIGNATAIRES).map((value) => ({ value, label: SIGNATAIRE_LABELS[value] }))}
                  disabled={saving}
                />
                <div className="space-y-1">
                  <Label htmlFor="mobi-signataire">Nom du signataire</Label>
                  {/* Non modifiable : le signataire est celui du point de vente (guichetière) ou de son agence (chef). */}
                  <Input id="mobi-signataire" value={draft.signataireNom} readOnly aria-readonly="true" tabIndex={-1} className="cursor-default bg-muted/40" disabled={!point} />
                  <p className="px-1 text-xs text-muted-foreground" data-signataire-aide>
                    {!point
                      ? 'Choisissez d’abord le point de vente : le nom se remplit automatiquement.'
                      : signataireLookup === 'loading'
                        ? 'Recherche du signataire…'
                        : signataireLookup === 'missing'
                          ? (draft.signataireRole === SIGNATAIRES.GUICHETIERE ? 'Aucune guichetière rattachée à ce point de vente : faites compléter sa fiche.' : 'Aucun chef d’agence rattaché à cette agence : faites compléter sa fiche.')
                          : 'Rempli d’après le point de vente.'}
                  </p>
                </div>
                {remoteValidation ? (
                  <p className="rounded-lg border border-info/30 bg-info-muted px-3 py-2 text-sm text-info-muted-foreground" data-validation-distance>
                    {draft.signataireRole === SIGNATAIRES.GUICHETIERE
                      ? "La guichetière reçoit l'intervention dans son espace (Mes points de vente Mobi), la signe et la valide. L'intervention, le remplacement éventuel et la fiche sont enregistrés à sa validation."
                      : "Le chef d'agence reçoit l'intervention dans son espace (Planning Maintenance), la signe et la valide. L'intervention, le remplacement éventuel et la fiche sont enregistrés à sa validation."}
                  </p>
                ) : (
                  <SignaturePad key={padKey} value={draft.signature} onChange={(signature) => set({ signature })} label={`Signature : ${SIGNATAIRE_LABELS[draft.signataireRole]}`} disabled={saving} bottomActions />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3">
                {error && point ? <p className="text-sm text-muted-foreground">{error}</p> : null}
                <Button type="button" onClick={submit} disabled={saving || Boolean(error)}>
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ClipboardCheck className="mr-2 h-4 w-4" />}
                  {remoteValidation ? 'Envoyer pour validation' : "Enregistrer l'intervention"}
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" /> {`Mes interventions MOBI (${data.history.length})`}</CardTitle>
          <CardDescription>{`Sur les ${HISTORY_DAYS} derniers jours.`}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.history.length === 0 ? <EmptyState compact plain title="Aucune intervention MOBI récente" /> : data.history.map((row) => (
            <div key={row.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-border p-3 text-sm" data-intervention={row.id}>
              <div className="min-w-0">
                <p className="font-medium text-foreground"><span translate="no">{row.code_point_vente}</span> · <span translate="no">{row.agence_nom}</span></p>
                <p className="text-muted-foreground">
                  {row.remplacement
                    ? <><span>Remplacement</span> : <span translate="no">{row.terminal_reference}</span> → <span translate="no">{row.nouveau_terminal_reference}</span></>
                    : <><span>Terminal</span> <span translate="no">{row.terminal_reference}</span></>}
                  {row.panne_libelle ? <> · {row.panne_libelle}</> : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  <span>{formatDateTime(row.date_intervention)}</span> · <span>Signé par</span> <span translate="no">{row.signataire_nom}</span> · <span>{SIGNATAIRE_LABELS[row.signataire_role]}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <StatusBadge tone={row.type === INTERVENTION_TYPES.CURATIVE ? 'warning' : 'info'}>{INTERVENTION_TYPE_LABELS[row.type]}</StatusBadge>
                {row.remplacement ? <StatusBadge tone="primary">Remplacement</StatusBadge> : null}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
      </>
      )}
    </div>
    </Tabs>
  );
};

export default InterventionMobiPanel;
