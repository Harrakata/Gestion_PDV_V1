import { useCallback, useEffect, useMemo, useState } from 'react';
import { describeError } from '@/lib/errors';
import { supabase } from '@/lib/supabaseClient';
import { Badge } from '@/components/ui/badge';
import StatusBadge from '@/components/ui/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import FormField from '@/components/ui/form-field';
import { Combobox } from '@/components/ui/Combobox';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';
import { usePagination } from '@/hooks/usePagination';
import { useToast } from '@/components/ui/use-toast';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { getStockDefectueuxRecordIds, regrouperStockDefectueuxActif } from '@/lib/stockDefectueux';
import { AlertTriangle, Package, UserCheck, Wrench, CheckCircle2, Search } from 'lucide-react';
import { appLocale } from '@/i18n/language';
import { useModelesTerminal } from '@/features/sousEnsembles/useTypesTerminal';
import { typesTerminalConfigures } from '@/features/sousEnsembles/sousEnsemblesModel';

const ALL = '__all__';

const SOUS_ENSEMBLE_LABELS = {
  imprimante: 'Imprimante',
  lecteur: 'Lecteur',
  ecran: 'Écran',
  afficheur: 'Afficheur client',
  buc: 'BUC',
  carrosserie: 'Carrosserie',
  alimentation: 'Alimentation',
  bouton_marche_arret: 'Bouton marche/arrêt',
  afficheur_terminal: 'Afficheur',
  circuit_afficheur_client: 'Circuit afficheur client',
  circuit_bac_uc: 'Circuit BAC UC',
  carte_mere_bac_uc: 'Carte mère BAC UC',
  ssd: 'SSD',
};

const STATUT_CONFIG = {
  defectueux: { label: 'Défectueux', tone: 'danger' },
  assigne: { label: 'Assigné', tone: 'info' },
  a_tester: { label: 'À tester', tone: 'warning' },
  repare: { label: 'Réparé', tone: 'success' },
};

const StatutBadge = ({ statut }) => {
  const cfg = STATUT_CONFIG[statut] || { label: statut, tone: 'neutral' };
  return <StatusBadge tone={cfg.tone}>{cfg.label}</StatusBadge>;
};

const StockDefectueuxTab = ({ canManage = true, technicienId = null }) => {
  const { toast } = useToast();
  const [stock, setStock] = useState([]);
  const [agences, setAgences] = useState([]);
  const [techniciens, setTechniciens] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  // Filtres multi-select : tableaux de valeurs. Tableau vide = pas de filtre (tout afficher).
  const [filters, setFilters] = useState({ type_sous_ensemble: [], type_terminal: [], statut: [] });
  // Types de terminal : ceux des modèles configurés et ceux présents dans le stock.
  const modelesTerminal = useModelesTerminal();
  const typesTerminal = useMemo(() => typesTerminalConfigures(modelesTerminal, ...stock.map((item) => item.type_terminal)), [modelesTerminal, stock]);
  const [search, setSearch] = useState('');

  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [assignForm, setAssignForm] = useState({ technicien_id: '', technicien_nom: '' });

  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [detailItem, setDetailItem] = useState(null);
  const [detailMouvements, setDetailMouvements] = useState([]);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    let stockQuery = supabase
      .from('stock_defectueux')
      .select('*, agence:agences(nom, codePDV)')
      .order('date_entree', { ascending: false });

    if (technicienId) {
      stockQuery = stockQuery.eq('technicien_id', String(technicienId));
    }

    const [sRes, aRes, tRes] = await Promise.all([
      stockQuery,
      supabase.from('agences').select('id, nom, codePDV').eq('is_current', true).order('nom'),
      supabase.from('techniciens').select('id, nom, prenom, matricule').order('nom').limit(200),
    ]);
    if (!sRes.error) setStock(regrouperStockDefectueuxActif(sRes.data || []));
    if (!aRes.error) setAgences(aRes.data || []);
    if (!tRes.error) setTechniciens(tRes.data || []);
    setIsLoading(false);
  }, [technicienId]);

  useEffect(() => { load(); }, [load]);

  const kpis = useMemo(() => ({
    total: stock.length,
    defectueux: stock.filter(s => s.statut === 'defectueux').length,
    assigne: stock.filter(s => s.statut === 'assigne').length,
    a_tester: stock.filter(s => s.statut === 'a_tester').length,
    repare: stock.filter(s => s.statut === 'repare').length,
  }), [stock]);

  const filtered = useMemo(() => {
    const term = search.toLowerCase();
    return stock
      .filter(s => filters.type_sous_ensemble.length === 0 || filters.type_sous_ensemble.includes(s.type_sous_ensemble))
      .filter(s => filters.type_terminal.length === 0 || filters.type_terminal.includes(s.type_terminal))
      .filter(s => filters.statut.length === 0 || filters.statut.includes(s.statut))
      .filter(s => !term || [s.reference_sous_ensemble, s.type_sous_ensemble, s.technicien_nom, s.agence?.nom, s.commentaire]
        .some(v => String(v || '').toLowerCase().includes(term)));
  }, [stock, filters, search]);

  // Tableau paginé — pied standard (retour page 1 à chaque filtre / recherche).
  const pager = usePagination(filtered, { pageSize: 25, resetKey: `${search}|${JSON.stringify(filters)}` });

  const technicienOptions = useMemo(() => techniciens.map((technicien) => {
    const fullName = [technicien.prenom, technicien.nom].filter(Boolean).join(' ').trim();
    const matricule = String(technicien.matricule || '').trim();

    return {
      value: String(technicien.id),
      label: matricule ? `${fullName} · ${matricule}` : fullName,
      searchValue: `${fullName} ${matricule}`.trim(),
    };
  }), [techniciens]);

  const showOk = (msg) => toast({ title: msg, className: 'bg-success text-success-foreground' });
  const showErr = (msg) => toast({ title: 'Erreur', description: msg, variant: 'destructive' });

  const openAssignDialog = useCallback((item) => {
    const technicianId = item?.technicien_id ? String(item.technicien_id) : '';
    const technician = techniciens.find(t => String(t.id) === technicianId);
    const technicianName = [technician?.prenom, technician?.nom].filter(Boolean).join(' ').trim();

    setSelectedItem(item);
    setAssignForm({
      technicien_id: technicianId,
      technicien_nom: technicianName || item?.technicien_nom || '',
    });
    setIsAssignOpen(true);
  }, [techniciens]);

  const isReassignment = selectedItem?.statut === 'assigne';

  const assignTechnicien = async () => {
    if (!selectedItem || !assignForm.technicien_id) { showErr('Sélectionnez un technicien.'); return; }
    setIsLoading(true);
    const tech = techniciens.find(t => String(t.id) === String(assignForm.technicien_id));
    const technicianName = [tech?.prenom, tech?.nom].filter(Boolean).join(' ').trim() || assignForm.technicien_nom;
    const itemIds = getStockDefectueuxRecordIds(selectedItem);
    const { error } = await supabase.from('stock_defectueux')
      .update({ statut: 'assigne', technicien_id: String(assignForm.technicien_id), technicien_nom: technicianName })
      .in('id', itemIds);
    if (error) { showErr(describeError(error, 'StockDefectueuxTab')); } else { showOk(isReassignment ? 'Assignation mise à jour.' : 'Sous-ensemble assigné.'); setIsAssignOpen(false); load(); }
    setIsLoading(false);
  };

  const EQUIP_TABLE_MAP = {
    imprimante: 'equipments_imprimantes',
    lecteur: 'equipments_lecteurs',
    ecran: 'equipments_ecrans',
    afficheur: 'equipments_afficheurs',
    buc: 'equipments_bucs',
    carrosserie: 'equipments_carrosseries',
    alimentation: 'equipments_alimentations',
    bouton_marche_arret: 'equipments_boutons_marche_arret',
    afficheur_terminal: 'equipments_afficheurs_terminal',
    circuit_afficheur_client: 'equipments_circuits_afficheur_client',
    circuit_bac_uc: 'equipments_circuits_bac_uc',
    carte_mere_bac_uc: 'equipments_cartes_meres_bac_uc',
    ssd: 'equipments_ssd',
  };

  const updateStatut = async (item, statut) => {
    const updates = { statut };
    if (statut === 'repare') updates.date_sortie = new Date().toISOString();
    const itemIds = getStockDefectueuxRecordIds(item);
    const { error } = await supabase.from('stock_defectueux').update(updates).in('id', itemIds);
    if (error) { showErr(describeError(error, 'StockDefectueuxTab')); return; }

    // Quand réparé → remettre le sous-ensemble à Disponible dans sa table équipement
    if (statut === 'repare') {
      const table = item?.type_sous_ensemble ? EQUIP_TABLE_MAP[item.type_sous_ensemble] : null;
      if (table && item?.reference_sous_ensemble) {
        const { error: eqErr } = await supabase
          .from(table)
          .update({ statut: 'Disponible' })
          .eq('reference', item.reference_sous_ensemble);
        if (eqErr) console.error('Erreur remise Disponible du sous-ensemble:', eqErr);
      }
    }

    showOk(`Statut mis à jour : ${STATUT_CONFIG[statut]?.label || statut}.`);
    load();
  };

  const openDetail = async (item) => {
    setDetailItem(item);
    setDetailMouvements([]);
    setIsDetailOpen(true);
    setIsLoadingDetail(true);
    const { data } = await supabase
      .from('stock_pieces_mouvements')
      .select('*, piece:pieces_sous_ensembles(nom, reference)')
      .in('stock_defectueux_id', getStockDefectueuxRecordIds(item))
      .order('created_at', { ascending: true });
    setDetailMouvements(data || []);
    setIsLoadingDetail(false);
  };

  const formatDate = (d) => d ? new Date(d).toLocaleDateString(appLocale()) : '—';

  return (
    <div className="space-y-6">
      <Card variant="accent">
        <CardHeader className="relative">
          <CardTitle className="flex items-center gap-2 text-2xl font-bold text-primary">
            <Package className="h-6 w-6" /> Stock de Sous-ensembles Défectueux
          </CardTitle>
          <CardDescription>Suivi des sous-ensembles défectueux, assignation aux techniciens et état de réparation.</CardDescription>
          {/* KPIs */}
          <div className="grid gap-4 grid-cols-2 md:grid-cols-5 pt-2 kpi-grid-dense">
            <KpiStatCard icon={<Package />} label="Total" value={kpis.total} tone="primary" helper="Tous les sous-ensembles défectueux." />
            <KpiStatCard icon={<AlertTriangle />} label="Non assignés" value={kpis.defectueux} tone="red" helper="À prendre en charge." />
            <KpiStatCard icon={<UserCheck />} label="Assignés" value={kpis.assigne} tone="primary" helper="En cours de réparation." />
            <KpiStatCard icon={<Wrench />} label="À tester" value={kpis.a_tester} tone="primary" helper="Réparation effectuée, test requis." />
            <KpiStatCard icon={<CheckCircle2 />} label="Réparés" value={kpis.repare} tone="emerald" helper="Disponibles pour réaffectation." />
          </div>
          {/* Filtres multi-sélection — libellé intégré, indication active (bordure).
              Téléphone : les trois listes sur une ligne, recherche dessous ; sinon largeurs réduites. */}
          <div className="grid grid-cols-3 gap-2 pt-2 sm:flex sm:flex-wrap sm:items-end">
            <div className="min-w-0 sm:w-32">
              <Combobox
                multi
                options={[{ value: ALL, label: 'Type' }, ...Object.entries(SOUS_ENSEMBLE_LABELS).map(([k, v]) => ({ value: k, label: v }))]}
                value={filters.type_sous_ensemble}
                onSelect={arr => setFilters(f => ({ ...f, type_sous_ensemble: arr }))}
                searchPlaceholder="Rechercher…"
                emptyText="Aucun type."
              />
            </div>
            <div className="min-w-0 sm:w-28">
              <Combobox
                multi
                options={[{ value: ALL, label: 'Terminal' }, ...typesTerminal.map((type) => ({ value: type, label: type }))]}
                value={filters.type_terminal}
                onSelect={arr => setFilters(f => ({ ...f, type_terminal: arr }))}
                searchPlaceholder="Rechercher…"
                emptyText="Aucun."
              />
            </div>
            <div className="min-w-0 sm:w-32">
              <Combobox
                multi
                options={[{ value: ALL, label: 'Statut' }, ...Object.entries(STATUT_CONFIG).map(([k, v]) => ({ value: k, label: v.label }))]}
                value={filters.statut}
                onSelect={arr => setFilters(f => ({ ...f, statut: arr }))}
                searchPlaceholder="Rechercher…"
                emptyText="Aucun statut."
              />
            </div>
            <div className="relative col-span-3 sm:min-w-[180px] sm:flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-10" placeholder="Rechercher : référence, agence, technicien..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Table containerClassName="max-h-[520px]" aria-label="Stock de sous-ensembles défectueux">
            {filtered.length === 0 && <TableCaption>Aucun sous-ensemble défectueux.</TableCaption>}
            <TableHeader className="sticky top-0 z-10 bg-surface-subtle">
              <TableRow>
                <TableHead>Référence</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Terminal</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead>Agence provenance</TableHead>
                <TableHead>Date entrée</TableHead>
                <TableHead>Technicien</TableHead>
                <TableHead>Date sortie</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pager.pageItems.map(item => (
                <TableRow key={item.id} className="cursor-pointer hover:bg-muted/40" onClick={() => openDetail(item)}>
                  <TableCell className="font-medium font-mono">{item.reference_sous_ensemble}</TableCell>
                  <TableCell><Badge variant="outline">{SOUS_ENSEMBLE_LABELS[item.type_sous_ensemble] || item.type_sous_ensemble}</Badge></TableCell>
                  <TableCell>{item.type_terminal || '—'}</TableCell>
                  <TableCell><StatutBadge statut={item.statut} /></TableCell>
                  <TableCell>{item.agence?.nom || '—'}</TableCell>
                  <TableCell>{formatDate(item.date_entree)}</TableCell>
                  <TableCell>{item.technicien_nom || <span className="text-muted-foreground text-xs">Non assigné</span>}</TableCell>
                  <TableCell>{formatDate(item.date_sortie)}</TableCell>
                  <TableCell className="text-right" onClick={e => e.stopPropagation()}>
                    <div className="flex flex-nowrap justify-end gap-1">
                      {canManage && item.statut === 'defectueux' && (
                        <Button size="icon" variant="outline" className="h-8 w-8" aria-label={`Assigner ${item.reference_sous_ensemble}`} title="Assigner" onClick={() => openAssignDialog(item)}>
                          <UserCheck className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      )}
                      {canManage && item.statut === 'assigne' && (
                        <>
                          <Button size="icon" variant="outline" className="h-8 w-8" aria-label={`Changer le technicien de ${item.reference_sous_ensemble}`} title="Changer de technicien" onClick={() => openAssignDialog(item)}>
                            <UserCheck className="h-4 w-4" aria-hidden="true" />
                          </Button>
                          <Button size="icon" variant="outline" className="h-8 w-8" aria-label={`Marquer ${item.reference_sous_ensemble} à tester`} title="Marquer à tester" onClick={() => updateStatut(item, 'a_tester')}>
                            <Wrench className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </>
                      )}
                      {canManage && item.statut === 'a_tester' && (
                        <Button size="icon" variant="outline" className="h-8 w-8 text-success" aria-label={`Marquer ${item.reference_sous_ensemble} réparé`} title="Marquer réparé" onClick={() => updateStatut(item, 'repare')}>
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePagination {...pager} label={filtered.length < stock.length ? `entrée(s) sur ${stock.length}` : 'entrée(s)'} />
        </CardContent>
      </Card>

      {/* Dialog Assigner technicien */}
      <Dialog open={isAssignOpen} onOpenChange={setIsAssignOpen}>
        <DialogContent className="sm:max-w-md relative overflow-hidden p-0">
          <div className="relative px-6 pb-6 pt-6 space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-primary">
                <UserCheck className="h-5 w-5" />
                {isReassignment ? 'Changer de technicien' : 'Assigner à un technicien'}
              </DialogTitle>
            </DialogHeader>

            <div className="rounded-xl border border-primary/20 bg-card px-4 py-3 text-sm">
              <p className="text-xs uppercase tracking-wide text-muted-foreground mb-1">Sous-ensemble concerné</p>
              <p className="font-semibold text-foreground">
                {selectedItem?.reference_sous_ensemble}
                {selectedItem?.type_sous_ensemble && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    — {SOUS_ENSEMBLE_LABELS[selectedItem.type_sous_ensemble] || selectedItem.type_sous_ensemble}
                  </span>
                )}
              </p>
            </div>

            <FormField label="Technicien" required>
              {techniciens.length > 0 ? (
                <Combobox
                  options={technicienOptions}
                  value={assignForm.technicien_id}
                  onSelect={(value) => {
                    const tech = techniciens.find((technicien) => String(technicien.id) === String(value));
                    setAssignForm({
                      technicien_id: value,
                      technicien_nom: [tech?.prenom, tech?.nom].filter(Boolean).join(' ').trim(),
                    });
                  }}
                  placeholder="Choisir un technicien..."
                  searchPlaceholder="Rechercher par nom ou matricule..."
                  emptyText="Aucun technicien trouvé."
                  disabled={isLoading}
                  modal
                />
              ) : (
                <Input
                  id="assign-technicien"
                  placeholder="Nom du technicien..."
                  value={assignForm.technicien_nom}
                  onChange={e => setAssignForm(f => ({ ...f, technicien_nom: e.target.value, technicien_id: e.target.value }))}
                />
              )}
            </FormField>

            <DialogFooter className="pt-2">
              <DialogClose asChild>
                <Button variant="outline" disabled={isLoading}>Annuler</Button>
              </DialogClose>
              <Button
                onClick={assignTechnicien}
                disabled={isLoading || !assignForm.technicien_id}
                className="bg-primary hover:bg-primary/90"
              >
                {isLoading
                  ? (isReassignment ? 'Mise à jour...' : 'Assignation...')
                  : (isReassignment ? 'Mettre à jour' : 'Assigner')}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog Détail */}
      <Dialog open={isDetailOpen} onOpenChange={setIsDetailOpen}>
        <DialogContent className="sm:max-w-lg relative overflow-hidden p-0">
          <div className="relative px-6 pb-6 pt-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-primary">
              <Wrench className="h-5 w-5" />
              Détail — {detailItem?.reference_sous_ensemble}
            </DialogTitle>
          </DialogHeader>
          {detailItem && (
            <div className="mt-4 space-y-4 rounded-lg border border-primary/15 bg-card p-4 text-sm shadow-sm">
              <div className="grid grid-cols-2 gap-3">
                {[
                  ['Type', SOUS_ENSEMBLE_LABELS[detailItem.type_sous_ensemble] || detailItem.type_sous_ensemble],
                  ['Type terminal', detailItem.type_terminal || '—'],
                  ['Statut', <StatutBadge key="s" statut={detailItem.statut} />],
                  ['Agence provenance', detailItem.agence?.nom || '—'],
                  ['Date entrée', formatDate(detailItem.date_entree)],
                  ['Date sortie', formatDate(detailItem.date_sortie)],
                  ['Technicien', detailItem.technicien_nom || 'Non assigné'],
                ].map(([k, v]) => (
                  <div key={k}>
                    <p className="text-muted-foreground">{k}</p>
                    <p className="font-medium">{v}</p>
                  </div>
                ))}
              </div>
              {detailItem.commentaire && (
                <div>
                  <p className="text-muted-foreground">Commentaire (remplacement)</p>
                  <p className="rounded-md border bg-muted/40 px-3 py-2">{detailItem.commentaire}</p>
                </div>
              )}
              <div>
                <p className="text-muted-foreground font-medium mb-2">Pièces détachées traitées</p>
                {isLoadingDetail ? (
                  <p className="text-xs text-muted-foreground">Chargement...</p>
                ) : detailMouvements.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">Aucune pièce traitée enregistrée.</p>
                ) : (
                  <div className="space-y-1.5">
                    {detailMouvements.map(m => (
                      <div key={m.id} className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-1.5 text-xs">
                        <span className="flex-1 font-medium">{m.piece?.nom || '—'}</span>
                        <span className="font-mono text-muted-foreground">{m.piece?.reference}</span>
                        <StatusBadge tone={m.type === 'nettoyage' ? 'success' : 'info'}>
                          {m.type === 'nettoyage' ? 'Nettoyée' : 'Remplacée'}
                        </StatusBadge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {canManage && (
                <div className="flex gap-2 pt-2">
                  {detailItem.statut === 'defectueux' && (
                    <Button size="sm" variant="outline" onClick={() => { setIsDetailOpen(false); openAssignDialog(detailItem); }}>
                      Assigner technicien
                    </Button>
                  )}
                  {detailItem.statut === 'assigne' && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => { setIsDetailOpen(false); openAssignDialog(detailItem); }}>
                        Changer de technicien
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => { updateStatut(detailItem, 'a_tester'); setIsDetailOpen(false); }}>
                        Marquer À tester
                      </Button>
                    </>
                  )}
                  {detailItem.statut === 'a_tester' && (
                    <Button size="sm" className="bg-success text-success-foreground hover:bg-success/90" onClick={() => { updateStatut(detailItem, 'repare'); setIsDetailOpen(false); }}>
                      Marquer Réparé
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default StockDefectueuxTab;
