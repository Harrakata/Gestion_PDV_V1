import { useCallback, useEffect, useMemo, useState } from 'react';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import { describeError } from '@/lib/errors';
import { supabase } from '@/lib/supabaseClient';
import { Badge } from '@/components/ui/badge';
import StatusBadge from '@/components/ui/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Combobox } from '@/components/ui/Combobox';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useToast } from '@/components/ui/use-toast';
import { TablePagination } from '@/components/ui/table-pagination';
import EmptyState from '@/components/ui/empty-state';
import { usePagination } from '@/hooks/usePagination';
import { useIsPhone } from '@/hooks/useIsPhone';
import {
  AlertTriangle, AlertOctagon, BookOpen, Check, CheckCircle2, ChevronDown, ChevronRight, Download, Edit, FileUp, HelpCircle,
  ImagePlus, Layers, ListChecks, Package, Plus, Search, Trash2, ArrowUpCircle, ArrowDownCircle, Wrench, X,
} from 'lucide-react';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { appLocale } from '@/i18n/language';
import { reportError } from '@/lib/errors';
import { createRattachementsRepository } from '@/features/sousEnsembles/rattachementsRepository';
import { TERMINAL_MODELES_UPDATED } from '@/features/sousEnsembles/useTypesTerminal';
import { rattachementError, typeTerminalOf, typesCommuns, typesTerminalConfigures } from '@/features/sousEnsembles/sousEnsemblesModel';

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

const DEFAULT_PIECE = { nom: '', reference: '', prix_unitaire_ht: 0, sous_ensemble: 'imprimante', type_terminal: 'tous', commentaire: '', photo_url: '', description_aide: '' };
const DEFAULT_MODELE = { nom: '', sous_ensemble: 'imprimante', type_terminal: 'tous' };
const SANS_MODELE = '__sans_modele__';

const statusBadge = (qty, seuil) => {
  if (qty === 0) return <StatusBadge tone="danger">Rupture</StatusBadge>;
  if (qty <= seuil) return <StatusBadge tone="warning">Stock faible</StatusBadge>;
  return <StatusBadge tone="success">Disponible</StatusBadge>;
};

const formatPrice = (value) => Number(value || 0).toLocaleString(appLocale(), {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const CompoPiecePhoto = ({ piece }) => (piece?.photo_url ? (
  <img src={piece.photo_url} alt={piece.nom} className="mx-auto max-h-44 max-w-full rounded border bg-card object-contain p-2" />
) : (
  <div className="flex h-24 w-full flex-col items-center justify-center gap-1 rounded border bg-muted/30 text-xs text-muted-foreground md:h-32">
    <Package className="h-8 w-8 text-muted-foreground/40" /> Aucune photo
  </div>
));

/** Modèles de terminal d'une pièce ou d'un modèle de sous-ensemble (cases à cocher). */
const ModelesTerminalPicker = ({ modeles, value = [], onChange, disabled }) => (
  <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto" data-modeles-terminal role="group" aria-label="Modèles de terminal">
    {modeles.length === 0 ? <p className="text-xs text-muted-foreground">Aucun modèle de terminal : créez-en un dans Configuration → Modèles et sous-ensembles.</p> : null}
    {modeles.map((modele) => {
      const checked = value.some((id) => String(id) === String(modele.id));
      return (
        <label key={modele.id} className={`flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1 text-sm ${checked ? 'border-primary/40 bg-primary/5' : 'bg-card hover:bg-muted/50'}`}>
          <input type="checkbox" className="h-4 w-4 rounded border-input" checked={checked} disabled={disabled}
            onChange={() => onChange(checked ? value.filter((id) => String(id) !== String(modele.id)) : [...value, modele.id])} />
          <span translate="no">{modele.nom}</span>
          <span className="text-xs text-muted-foreground">{modele.type_terminal}</span>
        </label>
      );
    })}
  </div>
);

/** Noms des modèles de terminal d'un élément, ou « Sans modèle ». */
const ModelesTerminalCell = ({ ids = [], modeles }) => {
  const noms = ids.map((id) => modeles.find((modele) => String(modele.id) === String(id))?.nom).filter(Boolean);
  if (!noms.length) return <StatusBadge tone="warning">Sans modèle</StatusBadge>;
  return <span className="text-sm" translate="no">{noms.join(', ')}</span>;
};

const PiecesSousEnsemblesTab = ({ canManage = true }) => {
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const [pieces, setPieces] = useState([]);
  const [modeles, setModeles] = useState([]);
  const [stockPieces, setStockPieces] = useState([]);
  const [pannes, setPannes] = useState([]);
  const [codesPannes, setCodesPannes] = useState([]);
  const [procedures, setProcedures] = useState([]);
  const [modelePieces, setModelePieces] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  // Modèles de terminal et rattachements (null : migration 202612121200 absente, ancien écran).
  const rattachementsRepository = useMemo(() => createRattachementsRepository(supabase), []);
  const [terminal, setTerminal] = useState(null);
  // Modèles de terminal configurés : leurs types alimentent les listes « Type terminal ».
  const [modelesTerminal, setModelesTerminal] = useState([]);
  const typesTerminal = useMemo(() => typesTerminalConfigures(modelesTerminal), [modelesTerminal]);
  const typeTerminalOptions = useMemo(() => [{ value: '__all__', label: 'Type terminal' }, ...typesTerminal.map((type) => ({ value: type, label: type }))], [typesTerminal]);
  const [filters, setFilters] = useState({ sous_ensemble: [], type_terminal: [], modele_terminal: [] });
  const [search, setSearch] = useState('');

  // Filtres dédiés au tab Stock Pièces
  const [stockFilters, setStockFilters] = useState({
    sous_ensemble: [],
    type_terminal: [],
    etat:          [], // tableau : rupture | faible | dispo
  });
  const [stockSearch, setStockSearch] = useState('');

  const [isPieceOpen, setIsPieceOpen] = useState(false);
  const [editingPiece, setEditingPiece] = useState(null);
  const [pieceForm, setPieceForm] = useState(DEFAULT_PIECE);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);

  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [helpPiece, setHelpPiece] = useState(null);
  const [newPanne, setNewPanne] = useState('');
  const [newPannePoids, setNewPannePoids] = useState(3);
  const [panneSelectKey, setPanneSelectKey] = useState(0);
  const [newProc, setNewProc] = useState({ description: '', image_url: '' });
  const [editingPanneId, setEditingPanneId] = useState(null);
  const [editingPanneText, setEditingPanneText] = useState('');
  const [editingPannePoids, setEditingPannePoids] = useState(3);
  const [editingProcId, setEditingProcId] = useState(null);
  const [editingProcData, setEditingProcData] = useState({ description: '', image_url: '' });
  const [editingProcFile, setEditingProcFile] = useState(null);
  const [editingProcPreview, setEditingProcPreview] = useState(null);
  const [newProcFile, setNewProcFile] = useState(null);
  const [newProcPreview, setNewProcPreview] = useState(null);

  const [panneChecksMap, setPanneChecksMap] = useState({});
  const [expandedPanneCheckId, setExpandedPanneCheckId] = useState(null);
  const [newCheckForms, setNewCheckForms] = useState({});

  const [isModeleOpen, setIsModeleOpen] = useState(false);
  const [editingModele, setEditingModele] = useState(null);
  const [modeleForm, setModeleForm] = useState(DEFAULT_MODELE);

  const isPhone = useIsPhone();
  const [isCompoOpen, setIsCompoOpen] = useState(false);
  const [selectedModele, setSelectedModele] = useState(null);
  const [addToModele, setAddToModele] = useState({ piece_id: '', quantite: 1 });
  const [selectedCompoPiece, setSelectedCompoPiece] = useState(null);

  const [isStockOpen, setIsStockOpen] = useState(false);
  const [stockForm, setStockForm] = useState({ piece_id: '', type: 'entree', quantite: 1, motif: '' });

  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importRows, setImportRows] = useState([]);
  const [importErrors, setImportErrors] = useState([]);
  const [isImporting, setIsImporting] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    const [pRes, mRes, sRes, cpRes] = await Promise.all([
      supabase.from('pieces_sous_ensembles').select('*').order('nom'),
      supabase.from('modeles_sous_ensembles').select('*').order('nom'),
      supabase.from('stock_pieces').select('*, piece:pieces_sous_ensembles(nom, reference)').order('updated_at', { ascending: false }),
      supabase.from('codes_pannes').select('id, code, libelle').order('code'),
    ]);
    if (!pRes.error) setPieces(pRes.data || []);
    if (!mRes.error) setModeles(mRes.data || []);
    if (!sRes.error) setStockPieces(sRes.data || []);
    if (!cpRes.error) setCodesPannes(cpRes.data || []);
    try {
      const loaded = await rattachementsRepository.load();
      setTerminal(loaded);
      setModelesTerminal(loaded ? loaded.modeles : await rattachementsRepository.loadModelesTerminal());
    } catch (error) {
      reportError(error, { where: 'PiecesSousEnsemblesTab.rattachements' });
      setTerminal(null);
    }
    setIsLoading(false);
  }, [rattachementsRepository]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    window.addEventListener(TERMINAL_MODELES_UPDATED, load);
    return () => window.removeEventListener(TERMINAL_MODELES_UPDATED, load);
  }, [load]);

  const loadHelp = useCallback(async (pieceId) => {
    const [pnRes, prRes] = await Promise.all([
      supabase.from('pieces_pannes').select('*').eq('piece_id', pieceId).order('created_at'),
      supabase.from('pieces_procedures').select('*').eq('piece_id', pieceId).order('ordre'),
    ]);
    if (!pnRes.error) {
      setPannes(pnRes.data || []);
      const panneIds = (pnRes.data || []).map(p => p.id);
      if (panneIds.length > 0) {
        const { data: checks } = await supabase
          .from('pieces_pannes_checks')
          .select('*, piece:pieces_sous_ensembles(id, nom)')
          .in('panne_id', panneIds)
          .order('ordre');
        const map = {};
        for (const c of (checks || [])) {
          if (!map[c.panne_id]) map[c.panne_id] = [];
          map[c.panne_id].push(c);
        }
        setPanneChecksMap(map);
      } else {
        setPanneChecksMap({});
      }
    }
    if (!prRes.error) setProcedures(prRes.data || []);
  }, []);

  const loadCompo = useCallback(async (modeleId) => {
    const { data } = await supabase
      .from('modeles_pieces')
      .select('*, piece:pieces_sous_ensembles(id, nom, reference, photo_url)')
      .eq('modele_id', modeleId);
    setModelePieces(data || []);
  }, []);

  const stockById = useMemo(() => stockPieces.reduce((a, s) => { a[s.piece_id] = s; return a; }, {}), [stockPieces]);

  // Liste fusionnée : TOUTES les pièces du catalogue + leur ligne de stock si elle existe
  // (sinon quantité = 0, seuil = 0). Trié par nom pour cohérence avec le catalogue.
  const stockRows = useMemo(() => {
    return [...pieces]
      .sort((a, b) => String(a.nom ?? '').localeCompare(String(b.nom ?? ''), 'fr', { sensitivity: 'base' }))
      .map((p) => {
        const stock = stockById[p.id];
        return {
          id:             stock?.id ?? `no-stock-${p.id}`,
          piece_id:       p.id,
          piece:          { nom: p.nom, reference: p.reference },
          quantite:       stock?.quantite ?? 0,
          seuil_alerte:   stock?.seuil_alerte ?? 0,
          hasStock:       !!stock,
          // Attributs catalogue conservés pour les filtres
          sous_ensemble:  p.sous_ensemble,
          type_terminal:  p.type_terminal,
        };
      });
  }, [pieces, stockById]);

  // Application des filtres du tab Stock
  const filteredStockRows = useMemo(() => {
    const term = stockSearch.trim().toLowerCase();
    return stockRows
      .filter(s => stockFilters.sous_ensemble.length === 0 || stockFilters.sous_ensemble.includes(s.sous_ensemble))
      .filter(s => stockFilters.type_terminal.length === 0 || s.type_terminal === 'tous' || stockFilters.type_terminal.includes(s.type_terminal))
      .filter(s => {
        if (stockFilters.etat.length === 0) return true;
        return stockFilters.etat.some(e => {
          if (e === 'rupture') return s.quantite === 0;
          if (e === 'faible')  return s.quantite > 0 && s.quantite <= s.seuil_alerte;
          if (e === 'dispo')   return s.quantite > s.seuil_alerte;
          return false;
        });
      })
      .filter(s => !term
        || String(s.piece?.nom ?? '').toLowerCase().includes(term)
        || String(s.piece?.reference ?? '').toLowerCase().includes(term));
  }, [stockRows, stockFilters, stockSearch]);

  // Tableau du stock paginé (retour page 1 à chaque changement de filtre / recherche).
  const stockPager = usePagination(filteredStockRows, {
    pageSize: 25,
    resetKey: `${stockSearch}|${JSON.stringify(stockFilters)}`,
  });

  const hasActiveStockFilter =
    stockFilters.sous_ensemble.length > 0 ||
    stockFilters.type_terminal.length > 0 ||
    stockFilters.etat.length > 0 ||
    stockSearch.trim() !== '';

  const resetStockFilters = () => {
    setStockFilters({ sous_ensemble: [], type_terminal: [], etat: [] });
    setStockSearch('');
  };

  const filteredPieces = useMemo(() =>
    pieces
      .filter(p => filters.sous_ensemble.length === 0 || filters.sous_ensemble.includes(p.sous_ensemble))
      .filter(p => filters.type_terminal.length === 0 || p.type_terminal === 'tous' || filters.type_terminal.includes(p.type_terminal))
      .filter(p => {
        if (!terminal || filters.modele_terminal.length === 0) return true;
        const ids = (terminal.pieces[String(p.id)] || []).map(String);
        return filters.modele_terminal.some((value) => (value === SANS_MODELE ? ids.length === 0 : ids.includes(value)));
      })
      .filter(p => !search || p.nom.toLowerCase().includes(search.toLowerCase()) || p.reference.toLowerCase().includes(search.toLowerCase())),
    [pieces, filters, search, terminal]
  );

  // Modèles de composition : même pied de tableau que les autres listes.
  const modelePager = usePagination(modeles, { pageSize: 25 });

  // Catalogue paginé (retour page 1 à chaque changement de filtre / recherche).
  const catalogPager = usePagination(filteredPieces, {
    pageSize: 25,
    resetKey: `${search}|${JSON.stringify(filters)}`,
  });

  const helpPieceOptions = useMemo(() =>
    pieces.map((p) => {
      const sousEnsembleLabel = SOUS_ENSEMBLE_LABELS[p.sous_ensemble] || p.sous_ensemble;
      const label = `${p.nom} — ${sousEnsembleLabel}`;
      return {
        value: String(p.id),
        label,
        searchValue: `${p.nom ?? ''} ${p.reference ?? ''} ${sousEnsembleLabel ?? ''} ${p.id ?? ''}`,
      };
    }),
    [pieces]
  );

  const selectHelpPiece = useCallback(async (pieceId) => {
    if (!pieceId) return;
    const found = pieces.find((p) => String(p.id) === String(pieceId));
    if (!found) return;
    setHelpPiece(found);
    await loadHelp(found.id);
  }, [pieces, loadHelp]);

  const showOk = (msg) => toast({ title: msg, className: 'bg-success text-success-foreground' });
  const showErr = (msg) => toast({ title: 'Erreur', description: msg, variant: 'destructive' });
  // Libellé d'un sous-ensemble : catalogue (types ajoutés compris), sinon les 13 d'origine.
  const seLabel = (code) => terminal?.types.find((type) => type.code === code)?.libelle || SOUS_ENSEMBLE_LABELS[code] || code;
  // Modèles choisis → sous-ensembles proposés ; un sous-ensemble qui n'est plus porté est vidé.
  const withModeles = (form, modeleIds) => {
    const communs = typesCommuns(modeleIds, terminal.modeles);
    return { ...form, modele_ids: modeleIds, sous_ensemble: communs.includes(form.sous_ensemble) ? form.sous_ensemble : (communs.length === 1 ? communs[0] : '') };
  };
  const newPieceForm = () => (terminal ? { ...DEFAULT_PIECE, sous_ensemble: '', modele_ids: [] } : DEFAULT_PIECE);
  const newModeleForm = () => (terminal ? { ...DEFAULT_MODELE, sous_ensemble: '', modele_ids: [] } : DEFAULT_MODELE);
  /** Modèle(s) de terminal puis sous-ensemble, en tête des formulaires. */
  const renderRattachement = (form, setForm, idPrefix) => {
    const communs = typesCommuns(form.modele_ids || [], terminal.modeles);
    return (
      <div className="space-y-2 rounded-lg border bg-muted/20 p-3" data-rattachement>
        <p className="text-sm font-medium text-foreground">Modèles de terminal *</p>
        <ModelesTerminalPicker modeles={terminal.modeles} value={form.modele_ids || []} onChange={(ids) => setForm((current) => withModeles(current, ids))} />
        <div className="space-y-1 pt-1">
          <Label htmlFor={`${idPrefix}-sous-ensemble`}>Sous-ensemble *</Label>
          <Select value={form.sous_ensemble || undefined} onValueChange={(value) => setForm((current) => ({ ...current, sous_ensemble: value }))} disabled={!communs.length}>
            <SelectTrigger id={`${idPrefix}-sous-ensemble`}><SelectValue placeholder={form.modele_ids?.length ? 'Aucun sous-ensemble commun à ces modèles' : 'Choisissez d’abord le modèle de terminal'} /></SelectTrigger>
            <SelectContent>{communs.map((code) => <SelectItem key={code} value={code}>{seLabel(code)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
    );
  };

  const resetPhotoState = () => {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoFile(null);
    setPhotoPreview(null);
  };

  // --- PIECES CRUD ---
  const uploadPiecePhoto = () => {
    if (!photoFile) return Promise.resolve(pieceForm.photo_url);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = () => reject(new Error('Erreur lors de la lecture du fichier image.'));
      reader.readAsDataURL(photoFile);
    });
  };

  const savePiece = async () => {
    if (!pieceForm.nom.trim() || !pieceForm.reference.trim()) { showErr('Nom et référence requis.'); return; }
    setIsLoading(true);
    try {
      // Modèle(s) de terminal, puis sous-ensemble porté par chacun d'eux (la base le contrôle aussi).
      const rattachement = terminal ? rattachementError({ modeleIds: pieceForm.modele_ids, sousEnsemble: pieceForm.sous_ensemble }, terminal.modeles) : null;
      if (rattachement) { showErr(rattachement); setIsLoading(false); return; }
      const photo_url = await uploadPiecePhoto();
      const { modele_ids: modeleIds = [], ...fields } = pieceForm;
      const dataToSave = {
        ...fields,
        prix_unitaire_ht: Number(pieceForm.prix_unitaire_ht) || 0,
        photo_url,
        ...(terminal ? { type_terminal: typeTerminalOf(modeleIds, terminal.modeles) } : {}),
      };
      let error = null;
      if (terminal) {
        try {
          await rattachementsRepository.save('pieces', { id: editingPiece?.id || null, fields: dataToSave, modeleIds });
        } catch (saveError) {
          error = saveError;
        }
      } else {
        ({ error } = editingPiece
          ? await supabase.from('pieces_sous_ensembles').update(dataToSave).eq('id', editingPiece.id)
          : await supabase.from('pieces_sous_ensembles').insert(dataToSave));
      }
      if (error) { showErr(describeError(error, 'PiecesSousEnsemblesTab')); } else {
        showOk(`Pièce ${editingPiece ? 'modifiée' : 'ajoutée'}.`);
        setIsPieceOpen(false);
        resetPhotoState();
        load();
      }
    } catch (err) {
      showErr(describeError(err, 'PiecesSousEnsemblesTab'));
    }
    setIsLoading(false);
  };

  const deletePiece = async (id) => {
    if (!(await confirm({ title: 'Supprimer cette pièce ?', description: 'Elle sera retirée du catalogue.', destructive: true }))) return;
    const { error } = await supabase.from('pieces_sous_ensembles').delete().eq('id', id);
    if (error) { showErr(describeError(error, 'PiecesSousEnsemblesTab')); return; }
    showOk('Pièce supprimée.'); load();
  };

  // --- AIDE REPARATION ---
  const openHelp = async (piece) => { setHelpPiece(piece); setIsHelpOpen(true); await loadHelp(piece.id); };

  const savePanneDescription = async () => {
    await supabase.from('pieces_sous_ensembles').update({ description_aide: helpPiece.description_aide }).eq('id', helpPiece.id);
    showOk('Description sauvegardée.'); load();
  };

  const addPanne = async () => {
    if (!newPanne.trim()) return;
    await supabase.from('pieces_pannes').insert({ piece_id: helpPiece.id, description: newPanne.trim(), poids: newPannePoids });
    setNewPanne(''); setNewPannePoids(3); loadHelp(helpPiece.id);
  };

  const addPanneFromCode = async (libelle) => {
    if (!libelle) return;
    await supabase.from('pieces_pannes').insert({ piece_id: helpPiece.id, description: libelle, poids: newPannePoids });
    setPanneSelectKey(k => k + 1);
    loadHelp(helpPiece.id);
  };

  const delPanne = async (id) => { await supabase.from('pieces_pannes').delete().eq('id', id); loadHelp(helpPiece.id); };

  const savePanneEdit = async () => {
    if (!editingPanneText.trim()) return;
    await supabase.from('pieces_pannes').update({ description: editingPanneText.trim(), poids: editingPannePoids }).eq('id', editingPanneId);
    setEditingPanneId(null); setEditingPanneText(''); setEditingPannePoids(3);
    loadHelp(helpPiece.id);
  };

  const addPanneCheck = async (panneId) => {
    const form = newCheckForms[panneId] || {};
    if (!form.description_verification?.trim()) return;
    const checks = panneChecksMap[panneId] || [];
    const { error } = await supabase.from('pieces_pannes_checks').insert({
      panne_id: panneId,
      piece_id: (form.piece_id && form.piece_id !== '__none__') ? form.piece_id : null,
      description_verification: form.description_verification.trim(),
      ordre: checks.length,
    });
    if (error) { showErr(describeError(error, 'PiecesSousEnsemblesTab')); return; }
    setNewCheckForms(prev => ({ ...prev, [panneId]: { description_verification: '', piece_id: '' } }));
    loadHelp(helpPiece.id);
  };

  const delPanneCheck = async (checkId) => {
    await supabase.from('pieces_pannes_checks').delete().eq('id', checkId);
    loadHelp(helpPiece.id);
  };

  const fileToBase64 = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = () => reject(new Error('Erreur lecture fichier.'));
    reader.readAsDataURL(file);
  });

  const addProc = async () => {
    if (!newProc.description.trim()) return;
    let image_url = newProc.image_url || null;
    if (newProcFile) image_url = await fileToBase64(newProcFile);
    await supabase.from('pieces_procedures').insert({ piece_id: helpPiece.id, ordre: procedures.length + 1, description: newProc.description, image_url });
    setNewProc({ description: '', image_url: '' });
    if (newProcPreview) URL.revokeObjectURL(newProcPreview);
    setNewProcFile(null); setNewProcPreview(null);
    loadHelp(helpPiece.id);
  };

  const delProc = async (id) => { await supabase.from('pieces_procedures').delete().eq('id', id); loadHelp(helpPiece.id); };

  const saveProcEdit = async () => {
    if (!editingProcData.description.trim()) return;
    let image_url = editingProcData.image_url || null;
    if (editingProcFile) image_url = await fileToBase64(editingProcFile);
    await supabase.from('pieces_procedures').update({ description: editingProcData.description.trim(), image_url }).eq('id', editingProcId);
    setEditingProcId(null); setEditingProcData({ description: '', image_url: '' });
    if (editingProcPreview) URL.revokeObjectURL(editingProcPreview);
    setEditingProcFile(null); setEditingProcPreview(null);
    loadHelp(helpPiece.id);
  };

  // --- MODELES CRUD ---
  const saveModele = async () => {
    if (!modeleForm.nom.trim()) { showErr('Nom requis.'); return; }
    const rattachement = terminal ? rattachementError({ modeleIds: modeleForm.modele_ids, sousEnsemble: modeleForm.sous_ensemble }, terminal.modeles) : null;
    if (rattachement) { showErr(rattachement); return; }
    const { modele_ids: modeleIds = [], ...fields } = modeleForm;
    let error = null;
    if (terminal) {
      try {
        await rattachementsRepository.save('modelesSe', { id: editingModele?.id || null, fields: { ...fields, type_terminal: typeTerminalOf(modeleIds, terminal.modeles) }, modeleIds });
      } catch (saveError) {
        error = saveError;
      }
    } else {
      ({ error } = editingModele
        ? await supabase.from('modeles_sous_ensembles').update(fields).eq('id', editingModele.id)
        : await supabase.from('modeles_sous_ensembles').insert(fields));
    }
    if (error) { showErr(describeError(error, 'PiecesSousEnsemblesTab')); } else { showOk('Modèle sauvegardé.'); setIsModeleOpen(false); load(); }
  };

  const deleteModele = async (id) => {
    if (!(await confirm({ title: 'Supprimer ce modèle ?', description: 'Le modèle de composition sera supprimé définitivement.', destructive: true }))) return;
    const { error } = await supabase.from('modeles_sous_ensembles').delete().eq('id', id);
    if (error) { showErr(describeError(error, 'PiecesSousEnsemblesTab')); return; }
    showOk('Modèle supprimé.'); load();
  };

  const openCompo = async (modele) => { setSelectedModele(modele); setSelectedCompoPiece(null); setIsCompoOpen(true); await loadCompo(modele.id); };

  const addPieceModele = async () => {
    if (!addToModele.piece_id || !selectedModele) return;
    const { error } = await supabase.from('modeles_pieces').upsert(
      { modele_id: selectedModele.id, piece_id: addToModele.piece_id, quantite: Number(addToModele.quantite) || 1 },
      { onConflict: 'modele_id,piece_id' }
    );
    if (error) { showErr(describeError(error, 'PiecesSousEnsemblesTab')); return; }
    setAddToModele({ piece_id: '', quantite: 1 }); loadCompo(selectedModele.id);
  };

  const removePieceModele = async (id) => {
    const { error } = await supabase.from('modeles_pieces').delete().eq('id', id);
    if (error) { showErr(describeError(error, 'PiecesSousEnsemblesTab')); return; }
    setSelectedCompoPiece((current) => (current?.id === id ? null : current));
    loadCompo(selectedModele.id);
  };

  // --- STOCK ---
  const saveMouvement = async () => {
    if (!stockForm.piece_id || stockForm.quantite < 1) { showErr('Pièce et quantité requises.'); return; }
    const qty = Number(stockForm.quantite);
    const existing = stockById[stockForm.piece_id];
    if (stockForm.type === 'sortie' && existing && existing.quantite < qty) { showErr('Stock insuffisant.'); return; }
    setIsLoading(true);
    const newQty = stockForm.type === 'entree' ? (existing?.quantite || 0) + qty : Math.max(0, (existing?.quantite || 0) - qty);
    const { error } = await supabase.from('stock_pieces').upsert(
      { piece_id: stockForm.piece_id, quantite: newQty, seuil_alerte: existing?.seuil_alerte || 5, updated_at: new Date().toISOString() },
      { onConflict: 'piece_id' }
    );
    if (!error) {
      await supabase.from('stock_pieces_mouvements').insert({ piece_id: stockForm.piece_id, type: stockForm.type, quantite: qty, motif: stockForm.motif });
      showOk('Mouvement enregistré.');
      setIsStockOpen(false);
      setStockForm({ piece_id: '', type: 'entree', quantite: 1, motif: '' });
      load();
    } else { showErr(describeError(error, 'PiecesSousEnsemblesTab')); }
    setIsLoading(false);
  };

  // --- EXPORT CSV ---
  const exportCSV = () => {
    const headers = ['Nom', 'Référence', 'Prix unitaire HT (€)', 'Sous-ensemble', 'Type terminal', 'Commentaire'];
    const rows = filteredPieces.map(p => [
      p.nom,
      p.reference,
      p.prix_unitaire_ht ?? 0,
      SOUS_ENSEMBLE_LABELS[p.sous_ensemble] || p.sous_ensemble,
      p.type_terminal === 'tous' ? 'Tous' : p.type_terminal,
      p.commentaire || '',
    ]);
    const csv = [headers, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'pieces_catalogue.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  const downloadTemplate = () => {
    const csv = 'Nom,Référence,Prix unitaire HT (€),Sous-ensemble,Type terminal,Commentaire\n' +
      '"Exemple capteur","CAP-001","125.00","imprimante","tous","Optionnel"';
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'modele_import_pieces.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  // --- IMPORT CSV ---
  const VALID_SE = Object.keys(SOUS_ENSEMBLE_LABELS);
  const SE_REVERSE = Object.fromEntries(
    Object.entries(SOUS_ENSEMBLE_LABELS).map(([k, v]) => [v.toLowerCase(), k])
  );

  const parseImportFile = (file) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      // Retire l'éventuel BOM UTF-8 (U+FEFF) en tête de fichier CSV.
      const raw = e.target.result;
      const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
      const lines = text.split(/\r?\n/).filter(l => l.trim());
      if (lines.length < 2) { showErr('Fichier vide ou sans données.'); return; }
      const delimiter = lines[0].includes(';') ? ';' : ',';
      const headerCols = lines[0].split(delimiter).map(c => c.trim().toLowerCase());
      const hasPriceColumn = headerCols.some(c => c.includes('prix'));
      const parsed = []; const errors = [];
      lines.slice(1).forEach((line, i) => {
        const cols = line.split(delimiter).map(c => c.trim().replace(/^"|"$/g, '').replace(/""/g, '"'));
        const [nom, reference, third, fourth, fifth, sixth] = cols;
        const prixRaw = hasPriceColumn ? third : '0';
        const seRaw = hasPriceColumn ? fourth : third;
        const typeRaw = hasPriceColumn ? fifth : fourth;
        const commentaire = hasPriceColumn ? sixth : fifth;
        const rowNum = i + 2;
        const rowErrors = [];
        if (!nom) rowErrors.push('Nom requis');
        if (!reference) rowErrors.push('Référence requise');
        const parsedPrice = Number(String(prixRaw || '0').replace(/\s/g, '').replace(',', '.'));
        if (!Number.isFinite(parsedPrice) || parsedPrice < 0) rowErrors.push(`Prix HT (€) invalide : "${prixRaw}"`);
        const seKey = SE_REVERSE[seRaw?.toLowerCase()] || (VALID_SE.includes(seRaw?.toLowerCase()) ? seRaw?.toLowerCase() : null);
        if (!seKey) rowErrors.push(`Sous-ensemble invalide : "${seRaw}"`);
        const typeVal = typeRaw === 'Tous' || typeRaw === 'tous' ? 'tous' : typesTerminal.includes(String(typeRaw || '').trim()) ? String(typeRaw).trim() : 'tous';
        if (rowErrors.length) { errors.push(`Ligne ${rowNum} : ${rowErrors.join(', ')}`); }
        parsed.push({ nom, reference, prix_unitaire_ht: Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0, sous_ensemble: seKey || 'imprimante', type_terminal: typeVal, commentaire: commentaire || '', _errors: rowErrors });
      });
      setImportRows(parsed);
      setImportErrors(errors);
    };
    reader.readAsText(file, 'UTF-8');
  };

  const executeImport = async () => {
    const rawValid = importRows.filter(r => r._errors.length === 0).map(({ _errors, ...r }) => r);
    // Dédupliquer par référence (garde la dernière occurrence) pour éviter "ON CONFLICT DO UPDATE ... row a second time"
    const seen = new Map();
    rawValid.forEach(r => seen.set(r.reference, r));
    const validRows = [...seen.values()];
    if (!validRows.length) { showErr('Aucune ligne valide à importer.'); return; }
    setIsImporting(true);

    const CHUNK = 50;
    let imported = 0;
    const failedRefs = [];

    for (let i = 0; i < validRows.length; i += CHUNK) {
      const chunk = validRows.slice(i, i + CHUNK);
      const { error: chunkErr } = await supabase
        .from('pieces_sous_ensembles')
        .upsert(chunk, { onConflict: 'reference', ignoreDuplicates: false });
      if (!chunkErr) {
        imported += chunk.length;
      } else {
        // Réessayer ligne par ligne pour identifier les lignes rejetées
        for (const row of chunk) {
          const { error: rowErr } = await supabase
            .from('pieces_sous_ensembles')
            .upsert([row], { onConflict: 'reference', ignoreDuplicates: false });
          if (rowErr) failedRefs.push(row.reference);
          else imported++;
        }
      }
    }

    // Pièces importées encore sans modèle : rattachées selon leur type de terminal.
    if (terminal && imported > 0) {
      try {
        const orphans = await rattachementsRepository.rattacherImport(validRows.map((row) => row.reference).filter((ref) => !failedRefs.includes(ref)), terminal.modeles);
        if (orphans) toast({ title: `${orphans} pièce(s) sans modèle de terminal`, description: 'Aucun modèle de leur type ne porte leur sous-ensemble : rattachez-les depuis le catalogue (filtre « Sans modèle »).', variant: 'destructive' });
      } catch (error) {
        showErr(describeError(error, 'PiecesSousEnsemblesTab'));
      }
    }
    setIsImporting(false);

    if (imported > 0) {
      showOk(`${imported} pièce(s) importée(s) ou mise(s) à jour.`);
      setIsImportOpen(false); setImportRows([]); setImportErrors([]);
      load();
    }
    if (failedRefs.length) {
      showErr(`${failedRefs.length} ligne(s) rejetée(s) par la base de données : ${failedRefs.slice(0, 5).join(', ')}${failedRefs.length > 5 ? `… (+${failedRefs.length - 5})` : ''}`);
    }
  };

  return (
    <div className="space-y-6">
      <Card variant="accent">
        <CardHeader className="relative">
          <CardTitle className="flex items-center gap-2 text-2xl font-bold text-primary">
            <Package className="h-6 w-6" /> Pièces de Sous-ensembles
          </CardTitle>
          <CardDescription>Catalogue de pièces, modèles de composition et stock de rechange.</CardDescription>
        </CardHeader>
      </Card>

      <Tabs defaultValue="catalogue" className="space-y-4">
        <TabsList className="flex h-auto w-full flex-nowrap justify-center gap-2 md:flex-wrap [&>button]:min-w-max [&>button]:flex-1 [&>button]:justify-center">
          <TabsTrigger value="catalogue" className="flex items-center justify-center gap-2"><Package className="h-4 w-4" /> Catalogue Pièces</TabsTrigger>
          <TabsTrigger value="aide" className="flex items-center justify-center gap-2"><Wrench className="h-4 w-4" /> Aide Réparation</TabsTrigger>
          <TabsTrigger value="modeles" className="flex items-center justify-center gap-2"><Layers className="h-4 w-4" /> Modèles</TabsTrigger>
          <TabsTrigger value="stock" className="flex items-center justify-center gap-2"><BookOpen className="h-4 w-4" /> Stock Pièces</TabsTrigger>
        </TabsList>

        {/* ===== CATALOGUE ===== */}
        <TabsContent value="catalogue">
          <Card variant="accent">
            <CardHeader className="relative">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-xl text-primary">
                    <Package className="h-5 w-5" /> Catalogue Pièces
                  </CardTitle>
                  <CardDescription>Liste de toutes les pièces disponibles, filtrables par sous-ensemble et type de terminal.</CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" onClick={exportCSV} title="Exporter"><Download className="h-4 w-4" /><span className="sr-only sm:not-sr-only sm:ml-2">Exporter</span></Button>
                  {canManage && (
                    <>
                      <Button variant="outline" onClick={() => { setImportRows([]); setImportErrors([]); setIsImportOpen(true); }} title="Importer"><FileUp className="h-4 w-4" /><span className="sr-only sm:not-sr-only sm:ml-2">Importer</span></Button>
                      <Button onClick={() => { setPieceForm(newPieceForm()); setEditingPiece(null); resetPhotoState(); setIsPieceOpen(true); }} title="Ajouter une pièce"><Plus className="h-4 w-4" /><span className="ml-2">Ajouter</span><span className="sr-only sm:not-sr-only">&nbsp;une pièce</span></Button>
                    </>
                  )}
                </div>
              </div>
              {/* En-tête de liste (format « Liste des Guichetières ») */}
              <div className="mt-6 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                <div className="min-w-0">
                  <p className="text-lg font-semibold text-primary">Liste des pièces</p>
                  <p className="text-sm text-muted-foreground">Filtrez par sous-ensemble ou type de terminal, ou recherchez par nom ou référence.</p>
                </div>
              <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                <div className="w-44">
                  <Combobox
                    multi
                    options={[{ value: '__all__', label: 'Sous-ensemble' }, ...Object.entries(SOUS_ENSEMBLE_LABELS).map(([k, v]) => ({ value: k, label: v }))]}
                    value={filters.sous_ensemble}
                    onSelect={arr => setFilters(f => ({ ...f, sous_ensemble: arr }))}
                    searchPlaceholder="Rechercher…"
                    emptyText="Aucun."
                  />
                </div>
                {terminal ? (
                  <div className="w-48">
                    <Combobox
                      multi
                      options={[{ value: '__all__', label: 'Modèle de terminal' }, ...terminal.modeles.map((modele) => ({ value: String(modele.id), label: modele.nom })), { value: SANS_MODELE, label: 'Sans modèle' }]}
                      value={filters.modele_terminal}
                      onSelect={arr => setFilters(f => ({ ...f, modele_terminal: arr }))}
                      searchPlaceholder="Rechercher…"
                      emptyText="Aucun."
                    />
                  </div>
                ) : (
                <div className="w-36">
                  <Combobox
                    multi
                    options={typeTerminalOptions}
                    value={filters.type_terminal}
                    onSelect={arr => setFilters(f => ({ ...f, type_terminal: arr }))}
                    searchPlaceholder="Rechercher…"
                    emptyText="Aucun."
                  />
                </div>
                )}
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input className="pl-10" placeholder="Rechercher : nom, référence..." aria-label="Rechercher dans le catalogue" value={search} onChange={e => setSearch(e.target.value)} />
                </div>
              </div>
              </div>
            </CardHeader>
            <CardContent>
              <Table containerClassName="max-h-[520px]" aria-label="Catalogue des pièces">
                {filteredPieces.length === 0 && <TableCaption>Aucune pièce.</TableCaption>}
                <TableHeader className="sticky top-0 z-10 bg-surface-subtle">
                  <TableRow>
                    <TableHead>Nom</TableHead>
                    <TableHead>Référence</TableHead>
                    <TableHead>Sous-ensemble</TableHead>
                    <TableHead>{terminal ? 'Modèles de terminal' : 'Type terminal'}</TableHead>
                    <TableHead>Stock</TableHead>
                    <TableHead>Commentaire</TableHead>
                    <TableHead className="w-[148px] text-center">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {catalogPager.pageItems.map(p => {
                    const s = stockById[p.id];
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="font-medium">{p.nom}</TableCell>
                        <TableCell className="font-mono text-sm">{p.reference}</TableCell>
                        <TableCell><Badge variant="outline">{seLabel(p.sous_ensemble)}</Badge></TableCell>
                        <TableCell>{terminal ? <ModelesTerminalCell ids={terminal.pieces[String(p.id)]} modeles={terminal.modeles} /> : (p.type_terminal === 'tous' ? 'Tous' : p.type_terminal)}</TableCell>
                        <TableCell>
                          {s ? (
                            <div className="flex items-center gap-2">
                              <span className={s.quantite <= s.seuil_alerte ? 'font-bold text-destructive' : ''}>{s.quantite}</span>
                              {statusBadge(s.quantite, s.seuil_alerte)}
                            </div>
                          ) : <span className="text-muted-foreground text-xs">Non géré</span>}
                        </TableCell>
                        <TableCell className="max-w-[180px] truncate text-muted-foreground text-sm">{p.commentaire || '—'}</TableCell>
                        <TableCell className="w-[148px] text-center">
                          <TooltipProvider delayDuration={200}>
                            <div className="mx-auto inline-flex h-10 items-center gap-1 rounded-lg border border-border/80 bg-background p-1 shadow-sm">
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Consulter l'aide de réparation de ${p.nom}`}
                                    className="h-8 w-8 rounded-md text-primary hover:bg-primary/10 hover:text-primary"
                                    onClick={() => openHelp(p)}
                                  >
                                    <HelpCircle className="h-4 w-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent side="top">Aide à la réparation</TooltipContent>
                              </Tooltip>
                              {canManage && (
                                <>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label={`Modifier ${p.nom}`}
                                        className="h-8 w-8 rounded-md text-primary hover:bg-primary/10 hover:text-primary"
                                        onClick={() => { setPieceForm({ ...DEFAULT_PIECE, ...p, prix_unitaire_ht: p.prix_unitaire_ht ?? 0, ...(terminal ? { modele_ids: terminal.pieces[String(p.id)] || [] } : {}) }); setEditingPiece(p); resetPhotoState(); setIsPieceOpen(true); }}
                                      >
                                        <Edit className="h-4 w-4" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">Modifier la pièce</TooltipContent>
                                  </Tooltip>
                                  <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label={`Supprimer ${p.nom}`}
                                        className="h-8 w-8 rounded-md text-destructive hover:bg-destructive/10 hover:text-destructive"
                                        onClick={() => deletePiece(p.id)}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">Supprimer la pièce</TooltipContent>
                                  </Tooltip>
                                </>
                              )}
                            </div>
                          </TooltipProvider>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <TablePagination
                {...catalogPager}
                label={filteredPieces.length < pieces.length ? `entrée(s) sur ${pieces.length}` : 'entrée(s)'}
              />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ===== AIDE REPARATION ===== */}
        <TabsContent value="aide">
          <Card variant="accent">
            <CardHeader className="relative">
              <CardTitle className="flex items-center gap-2 text-xl text-primary">
                <Wrench className="h-5 w-5" /> Aide à la Réparation
              </CardTitle>
              <CardDescription>Consultez la description, les types de pannes et les procédures de réparation par pièce.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="space-y-3">
                  <div className="space-y-1">
                    <Label>Sélectionner une pièce</Label>
                    <Combobox
                      options={helpPieceOptions}
                      value={helpPiece?.id ? String(helpPiece.id) : ''}
                      onSelect={selectHelpPiece}
                      placeholder="Choisir une pièce..."
                      searchPlaceholder="Rechercher par nom, référence ou sous-ensemble..."
                      emptyText="Aucune pièce trouvée."
                      disabled={isLoading}
                    />
                  </div>
                  {helpPiece && (
                    <Card className="text-sm">
                      <CardContent className="p-4 space-y-1">
                        <p className="font-semibold text-primary">{helpPiece.nom}</p>
                        <p className="text-muted-foreground font-mono">{helpPiece.reference}</p>
                        <Badge variant="outline">{SOUS_ENSEMBLE_LABELS[helpPiece.sous_ensemble]}</Badge>
                        {helpPiece.photo_url && <img src={helpPiece.photo_url} alt={helpPiece.nom} className="w-full max-h-40 object-contain rounded border mt-2" />}
                        {helpPiece.commentaire && <p className="text-xs text-muted-foreground border-t pt-2 mt-2">{helpPiece.commentaire}</p>}
                      </CardContent>
                    </Card>
                  )}
                </div>
                <div className="lg:col-span-2 space-y-5">
                  {!helpPiece ? (
                    <EmptyState icon={HelpCircle} title="Sélectionnez une pièce pour afficher son aide à la réparation" />
                  ) : (
                    <>
                      <Card className="relative overflow-hidden">
                        <CardHeader className="relative pb-2"><CardTitle className="text-base">Description de la pièce</CardTitle></CardHeader>
                        <CardContent className="space-y-3">
                          <textarea className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm min-h-[80px]" value={helpPiece.description_aide || ''} onChange={e => setHelpPiece(p => ({ ...p, description_aide: e.target.value }))} disabled={!canManage} placeholder="Description fonctionnelle de la pièce..." />
                          {canManage && <Button size="sm" variant="outline" onClick={savePanneDescription}>Sauvegarder la description</Button>}
                        </CardContent>
                      </Card>
                      <Card className="relative overflow-hidden">
                        <CardHeader className="relative pb-2"><CardTitle className="text-base flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-warning-muted-foreground" /> Types de pannes</CardTitle></CardHeader>
                        <CardContent className="space-y-3">
                          {pannes.length === 0 && <p className="text-sm text-muted-foreground">Aucune panne renseignée.</p>}
                          <div className="space-y-2">
                            {pannes.map(p => (
                              <div key={p.id} className="rounded-md border border-warning/30 bg-warning-muted text-sm">
                                <div className="flex items-start justify-between px-3 py-2">
                                  {editingPanneId === p.id ? (
                                    <div className="flex flex-1 flex-wrap items-center gap-2">
                                      <Select value={editingPanneText} onValueChange={setEditingPanneText}>
                                        <SelectTrigger className="flex-1 h-7 text-xs min-w-0 border-warning/30 bg-card">
                                          <SelectValue placeholder="Choisir un code panne…" />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {codesPannes.map(c => (
                                            <SelectItem key={c.id} value={c.libelle}>
                                              <span className="font-mono font-semibold text-warning-muted-foreground">{c.code}</span>&nbsp;—&nbsp;{c.libelle}
                                            </SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                      <div className="flex items-center gap-1 shrink-0">
                                        <span className="text-xs text-muted-foreground">Poids</span>
                                        {[1,2,3,4,5].map(n => (
                                          <button key={n} onClick={() => setEditingPannePoids(n)} className={`h-5 w-5 rounded text-xs font-bold border transition-colors ${editingPannePoids === n ? 'bg-warning border-warning text-warning-foreground' : 'border-warning/30 text-warning-muted-foreground hover:bg-warning-muted'}`}>{n}</button>
                                        ))}
                                      </div>
                                      <Button aria-label="Enregistrer la panne" variant="ghost" size="icon" className="h-5 w-5 shrink-0 text-success-muted-foreground" onClick={savePanneEdit} disabled={!editingPanneText.trim()}><Check className="h-3 w-3" /></Button>
                                      <Button aria-label="Annuler la modification" variant="ghost" size="icon" className="h-5 w-5 shrink-0 text-muted-foreground" onClick={() => { setEditingPanneId(null); setEditingPanneText(''); }}><X className="h-3 w-3" /></Button>
                                    </div>
                                  ) : (
                                    <>
                                      <div className="flex items-center gap-2 flex-1 min-w-0">
                                        <span className="flex-1 truncate">{p.description}</span>
                                        <span title={`Poids : ${p.poids || 3}/5`} className={`shrink-0 h-5 w-5 rounded text-xs font-bold flex items-center justify-center ${(p.poids || 3) >= 4 ? 'bg-destructive/10 text-destructive' : (p.poids || 3) === 3 ? 'bg-warning-muted text-warning-muted-foreground' : 'bg-muted text-muted-foreground'}`}>{p.poids || 3}</span>
                                      </div>
                                      <div className="flex items-center gap-0.5 ml-2 shrink-0">
                                        <button
                                          title="Étapes de vérification"
                                          onClick={() => setExpandedPanneCheckId(prev => prev === p.id ? null : p.id)}
                                          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-warning-muted-foreground hover:bg-warning-muted transition-colors"
                                        >
                                          <ListChecks className="h-3 w-3" />
                                          {(panneChecksMap[p.id] || []).length}
                                          {expandedPanneCheckId === p.id ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                                        </button>
                                        {canManage && (
                                          <>
                                            <Button aria-label="Modifier la panne" variant="ghost" size="icon" className="h-5 w-5 text-info hover:text-info-muted-foreground" onClick={() => { setEditingPanneId(p.id); setEditingPanneText(p.description); setEditingPannePoids(p.poids || 3); }}><Edit className="h-3 w-3" /></Button>
                                            <Button aria-label="Supprimer la panne" variant="ghost" size="icon" className="h-5 w-5 text-destructive hover:text-destructive" onClick={() => delPanne(p.id)}><Trash2 className="h-3 w-3" /></Button>
                                          </>
                                        )}
                                      </div>
                                    </>
                                  )}
                                </div>
                                {expandedPanneCheckId === p.id && (
                                  <div className="border-t border-warning/30 bg-warning-muted/80 px-3 pb-3 pt-2 space-y-2">
                                    <p className="text-xs font-semibold text-warning-muted-foreground flex items-center gap-1">
                                      <ListChecks className="h-3 w-3" /> Étapes de vérification
                                    </p>
                                    {(panneChecksMap[p.id] || []).length === 0 && (
                                      <p className="text-xs text-muted-foreground italic">Aucune vérification définie.</p>
                                    )}
                                    <div className="space-y-1">
                                      {(panneChecksMap[p.id] || []).map(c => (
                                        <div key={c.id} className="flex items-center gap-2 rounded bg-card/80 border border-warning/30 px-2.5 py-1.5 text-xs">
                                          <span className="flex-1">{c.description_verification}</span>
                                          {c.piece && <span className="shrink-0 rounded-pill bg-warning-muted px-2 py-0.5 text-xs text-warning-muted-foreground">{c.piece.nom}</span>}
                                          {canManage && (
                                            <Button aria-label="Supprimer la vérification" variant="ghost" size="icon" className="h-4 w-4 shrink-0 text-destructive hover:text-destructive" onClick={() => delPanneCheck(c.id)}>
                                              <Trash2 className="h-2.5 w-2.5" />
                                            </Button>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                    {canManage && (
                                      <div className="flex gap-1.5 pt-1">
                                        <Input
                                          value={newCheckForms[p.id]?.description_verification || ''}
                                          onChange={e => setNewCheckForms(prev => ({ ...prev, [p.id]: { ...(prev[p.id] || {}), description_verification: e.target.value } }))}
                                          placeholder="Ex: Vérifier l'alignement du rouleau..."
                                          className="flex-1 h-7 text-xs"
                                          onKeyDown={e => e.key === 'Enter' && addPanneCheck(p.id)}
                                        />
                                        <Select
                                          value={newCheckForms[p.id]?.piece_id || '__none__'}
                                          onValueChange={v => setNewCheckForms(prev => ({ ...prev, [p.id]: { ...(prev[p.id] || {}), piece_id: v === '__none__' ? '' : v } }))}
                                        >
                                          <SelectTrigger className="h-7 w-36 text-xs"><SelectValue placeholder="Pièce (opt.)" /></SelectTrigger>
                                          <SelectContent>
                                            <SelectItem value="__none__">Aucune</SelectItem>
                                            {pieces.map(pc => <SelectItem key={pc.id} value={pc.id}>{pc.nom}</SelectItem>)}
                                          </SelectContent>
                                        </Select>
                                        <Button aria-label="Ajouter la vérification" size="icon" className="h-7 w-7 shrink-0" onClick={() => addPanneCheck(p.id)}>
                                          <Plus className="h-3 w-3" />
                                        </Button>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                          {canManage && codesPannes.length > 0 && (
                            <div className="rounded-lg border border-warning/30 bg-warning-muted/50 px-3 py-2.5 space-y-1.5">
                              <p className="text-xs font-semibold uppercase tracking-wide text-warning-muted-foreground">Ajouter un type de panne</p>
                              <div className="flex items-center gap-2">
                                <Select key={panneSelectKey} onValueChange={addPanneFromCode}>
                                  <SelectTrigger className="flex-1 h-8 text-xs bg-card border-warning/30 hover:border-warning transition-colors">
                                    <SelectValue placeholder="Sélectionner un code panne…" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {codesPannes.map(c => (
                                      <SelectItem key={c.id} value={c.libelle}>
                                        <span className="font-mono font-semibold text-warning-muted-foreground">{c.code}</span>&nbsp;—&nbsp;{c.libelle}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                <div className="flex shrink-0 items-center gap-1">
                                  {[1,2,3,4,5].map(n => (
                                    <button key={n} onClick={() => setNewPannePoids(n)} className={`h-6 w-6 rounded text-xs font-bold border transition-colors ${newPannePoids === n ? 'bg-warning border-warning text-warning-foreground' : 'border-warning/30 text-warning-muted-foreground hover:bg-warning-muted'}`}>{n}</button>
                                  ))}
                                </div>
                              </div>
                              <p className="text-right text-xs text-warning-muted-foreground font-medium">
                                Priorité&nbsp;: {newPannePoids <= 2 ? 'Faible' : newPannePoids === 3 ? 'Moyenne' : newPannePoids === 4 ? 'Élevée' : 'Critique'}
                              </p>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                      <Card className="relative overflow-hidden">
                        <CardHeader className="relative pb-2"><CardTitle className="text-base">Procédure de réparation</CardTitle></CardHeader>
                        <CardContent className="space-y-3">
                          {procedures.length === 0 && <p className="text-sm text-muted-foreground">Aucune étape définie.</p>}
                          <div className="space-y-3">
                            {procedures.map((p, i) => (
                              <div key={p.id} className="rounded-md border p-4 space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold text-primary text-sm">Étape {i + 1}</span>
                                  {canManage && (
                                    <div className="flex items-center gap-0.5">
                                      {editingProcId === p.id ? (
                                        <>
                                          <Button aria-label="Enregistrer l’étape" variant="ghost" size="icon" className="h-6 w-6 text-success-muted-foreground" onClick={saveProcEdit}><Check className="h-3 w-3" /></Button>
                                          <Button aria-label="Annuler la modification" variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground" onClick={() => { setEditingProcId(null); setEditingProcData({ description: '', image_url: '' }); }}><X className="h-3 w-3" /></Button>
                                        </>
                                      ) : (
                                        <>
                                          <Button aria-label="Modifier l’étape" variant="ghost" size="icon" className="h-6 w-6 text-info hover:text-info-muted-foreground" onClick={() => { setEditingProcId(p.id); setEditingProcData({ description: p.description, image_url: p.image_url || '' }); }}><Edit className="h-3 w-3" /></Button>
                                          <Button aria-label="Supprimer l’étape" variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:text-destructive" onClick={() => delProc(p.id)}><Trash2 className="h-3 w-3" /></Button>
                                        </>
                                      )}
                                    </div>
                                  )}
                                </div>
                                {editingProcId === p.id ? (
                                  <div className="space-y-2">
                                    <textarea className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm min-h-[60px]" value={editingProcData.description} onChange={e => setEditingProcData(d => ({ ...d, description: e.target.value }))} placeholder="Description de l'étape..." autoFocus />
                                    {(editingProcPreview || editingProcData.image_url) && (
                                      <div className="relative">
                                        <img src={editingProcPreview || editingProcData.image_url} alt="aperçu" className="max-h-36 w-full rounded border object-contain bg-muted/30" onError={e => { e.currentTarget.style.display = 'none'; }} />
                                        <button aria-label="Retirer l’image" type="button" onClick={() => { setEditingProcData(d => ({ ...d, image_url: '' })); if (editingProcPreview) URL.revokeObjectURL(editingProcPreview); setEditingProcFile(null); setEditingProcPreview(null); }} className="absolute right-1 top-1 rounded-pill bg-background/90 p-0.5 text-destructive hover:bg-destructive/10 border border-destructive/30 shadow-sm"><X className="h-3 w-3" /></button>
                                      </div>
                                    )}
                                    <Label htmlFor={`proc-edit-photo-${editingProcId}`} className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-primary/50 bg-primary/5 px-3 py-2 text-xs font-medium text-primary hover:bg-primary/10 transition-colors">
                                      <ImagePlus className="h-3.5 w-3.5" />
                                      {editingProcFile ? editingProcFile.name : 'Importer une photo'}
                                      <input id={`proc-edit-photo-${editingProcId}`} type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (!f) return; if (editingProcPreview) URL.revokeObjectURL(editingProcPreview); setEditingProcFile(f); setEditingProcPreview(URL.createObjectURL(f)); setEditingProcData(d => ({ ...d, image_url: '' })); e.target.value = ''; }} />
                                    </Label>
                                    <div className="flex items-center gap-2">
                                      <span className="shrink-0 text-xs text-muted-foreground">ou URL :</span>
                                      <Input value={editingProcData.image_url} onChange={e => { setEditingProcData(d => ({ ...d, image_url: e.target.value })); if (editingProcPreview) URL.revokeObjectURL(editingProcPreview); setEditingProcFile(null); setEditingProcPreview(null); }} placeholder="https://..." className="flex-1 text-xs" disabled={!!editingProcFile} />
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    <p className="text-sm">{p.description}</p>
                                    {p.image_url && <img src={p.image_url} alt={`Étape ${i + 1}`} className="max-h-56 rounded border object-contain w-full" />}
                                  </>
                                )}
                              </div>
                            ))}
                          </div>
                          {canManage && (
                            <div className="rounded-md border border-dashed p-4 space-y-3">
                              <p className="text-sm font-medium text-muted-foreground">Ajouter une étape</p>
                              <textarea className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" rows={2} value={newProc.description} onChange={e => setNewProc(p => ({ ...p, description: e.target.value }))} placeholder="Description de l'étape..." />
                              {(newProcPreview || newProc.image_url) && (
                                <div className="relative">
                                  <img src={newProcPreview || newProc.image_url} alt="aperçu" className="max-h-36 w-full rounded border object-contain bg-muted/30" onError={e => { e.currentTarget.style.display = 'none'; }} />
                                  <button aria-label="Retirer l’image" type="button" onClick={() => { setNewProc(p => ({ ...p, image_url: '' })); if (newProcPreview) URL.revokeObjectURL(newProcPreview); setNewProcFile(null); setNewProcPreview(null); }} className="absolute right-1 top-1 rounded-pill bg-background/90 p-0.5 text-destructive hover:bg-destructive/10 border border-destructive/30 shadow-sm"><X className="h-3 w-3" /></button>
                                </div>
                              )}
                              <Label htmlFor="proc-new-photo-tab" className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-primary/50 bg-primary/5 px-3 py-2 text-xs font-medium text-primary hover:bg-primary/10 transition-colors">
                                <ImagePlus className="h-3.5 w-3.5" />
                                {newProcFile ? newProcFile.name : 'Importer une photo'}
                                <input id="proc-new-photo-tab" type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (!f) return; if (newProcPreview) URL.revokeObjectURL(newProcPreview); setNewProcFile(f); setNewProcPreview(URL.createObjectURL(f)); setNewProc(p => ({ ...p, image_url: '' })); e.target.value = ''; }} />
                              </Label>
                              <div className="flex items-center gap-2">
                                <span className="shrink-0 text-xs text-muted-foreground">ou URL :</span>
                                <Input value={newProc.image_url} onChange={e => { setNewProc(p => ({ ...p, image_url: e.target.value })); if (newProcPreview) URL.revokeObjectURL(newProcPreview); setNewProcFile(null); setNewProcPreview(null); }} placeholder="https://..." className="flex-1 text-xs" disabled={!!newProcFile} />
                              </div>
                              <Button size="sm" onClick={addProc}><Plus className="mr-2 h-4 w-4" /> Ajouter l'étape</Button>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    </>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ===== MODELES ===== */}
        <TabsContent value="modeles">
          <Card variant="accent">
            <CardHeader className="relative">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-xl text-primary">
                    <Layers className="h-5 w-5" /> Modèles de Composition
                  </CardTitle>
                  <CardDescription>{terminal ? 'Chaque modèle de sous-ensemble se rattache à un ou plusieurs modèles de terminal, puis à un sous-ensemble qu’ils portent.' : 'Définissez les modèles de pièces associés à chaque type de sous-ensemble.'}</CardDescription>
                </div>
                {canManage && (
                  <Button onClick={() => { setModeleForm(newModeleForm()); setEditingModele(null); setIsModeleOpen(true); }}>
                    <Plus className="mr-2 h-4 w-4" /> Créer un modèle
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <Table containerClassName="max-h-[520px]" aria-label="Modèles de composition">
                {modeles.length === 0 && <TableCaption>Aucun modèle.</TableCaption>}
                <TableHeader className="sticky top-0 z-10 bg-surface-subtle">
                  <TableRow>
                    <TableHead>Nom</TableHead>
                    <TableHead>Sous-ensemble</TableHead>
                    <TableHead>{terminal ? 'Modèles de terminal' : 'Type terminal'}</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {modelePager.pageItems.map(m => (
                    <TableRow key={m.id}>
                      <TableCell className="font-medium">{m.nom}</TableCell>
                      <TableCell><Badge variant="outline">{seLabel(m.sous_ensemble)}</Badge></TableCell>
                      <TableCell>{terminal ? <ModelesTerminalCell ids={terminal.modelesSe[String(m.id)]} modeles={terminal.modeles} /> : (m.type_terminal === 'tous' ? 'Tous' : m.type_terminal)}</TableCell>
                      <TableCell className="text-right space-x-1">
                        <Button variant="outline" size="sm" onClick={() => openCompo(m)}>Composition</Button>
                        {canManage && (
                          <>
                            <Button aria-label={`Modifier le modèle ${m.nom}`} variant="ghost" size="icon" className="text-info" onClick={() => { setModeleForm({ nom: m.nom, sous_ensemble: m.sous_ensemble, type_terminal: m.type_terminal, ...(terminal ? { modele_ids: terminal.modelesSe[String(m.id)] || [] } : {}) }); setEditingModele(m); setIsModeleOpen(true); }}><Edit className="h-4 w-4" /></Button>
                            <Button aria-label={`Supprimer le modèle ${m.nom}`} variant="ghost" size="icon" className="text-destructive" onClick={() => deleteModele(m.id)}><Trash2 className="h-4 w-4" /></Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <TablePagination {...modelePager} />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ===== STOCK ===== */}
        <TabsContent value="stock">
          <Card variant="accent">
            <CardHeader className="relative">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-xl text-primary">
                    <BookOpen className="h-5 w-5" /> Stock Pièces
                  </CardTitle>
                  <CardDescription>Suivez les quantités disponibles et gérez les mouvements de stock de pièces détachées.</CardDescription>
                </div>
                {canManage && (
                  <Button onClick={() => setIsStockOpen(true)}>
                    <Plus className="mr-2 h-4 w-4" /> Mouvement de stock
                  </Button>
                )}
              </div>
              <div className="grid gap-3 grid-cols-3 pt-2 sm:gap-4">
                <button
                  type="button"
                  onClick={() => setStockFilters(f => ({ ...f, etat: f.etat.includes('rupture') ? f.etat.filter(x => x !== 'rupture') : [...f.etat, 'rupture'] }))}
                  className={`rounded-2xl text-left transition-all hover:shadow-md ${stockFilters.etat.includes('rupture') ? 'ring-2 ring-destructive' : ''}`}
                >
                  <KpiStatCard icon={<AlertOctagon />} label="Ruptures de stock" value={stockRows.filter(s => s.quantite === 0).length} tone="red" helper="Quantité à zéro." />
                </button>
                <button
                  type="button"
                  onClick={() => setStockFilters(f => ({ ...f, etat: f.etat.includes('faible') ? f.etat.filter(x => x !== 'faible') : [...f.etat, 'faible'] }))}
                  className={`rounded-2xl text-left transition-all hover:shadow-md ${stockFilters.etat.includes('faible') ? 'ring-2 ring-warning' : ''}`}
                >
                  <KpiStatCard icon={<AlertTriangle />} label="Stock faible" value={stockRows.filter(s => s.quantite > 0 && s.quantite <= s.seuil_alerte).length} tone="amber" helper="Sous le seuil d'alerte." />
                </button>
                <button
                  type="button"
                  onClick={() => setStockFilters(f => ({ ...f, etat: f.etat.includes('dispo') ? f.etat.filter(x => x !== 'dispo') : [...f.etat, 'dispo'] }))}
                  className={`rounded-2xl text-left transition-all hover:shadow-md ${stockFilters.etat.includes('dispo') ? 'ring-2 ring-success' : ''}`}
                >
                  <KpiStatCard icon={<CheckCircle2 />} label="Disponibles" value={stockRows.filter(s => s.quantite > s.seuil_alerte).length} tone="emerald" helper="Au-dessus du seuil." />
                </button>
              </div>

              {/* En-tête de liste (format « Liste des Guichetières ») : titre à gauche,
                  filtres + recherche à droite. */}
              <div className="mt-6 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                <div className="min-w-0">
                  <p className="text-lg font-semibold text-primary">Liste des pièces en stock</p>
                  <p className="text-sm text-muted-foreground">Filtrez par sous-ensemble, type de terminal ou état, ou recherchez par nom ou référence.</p>
                </div>
              <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                <div className="w-44">
                  <Combobox
                    multi
                    options={[{ value: '__all__', label: 'Sous-ensemble' }, ...Object.entries(SOUS_ENSEMBLE_LABELS).map(([k, v]) => ({ value: k, label: v }))]}
                    value={stockFilters.sous_ensemble}
                    onSelect={arr => setStockFilters(f => ({ ...f, sous_ensemble: arr }))}
                    searchPlaceholder="Rechercher…"
                    emptyText="Aucun."
                  />
                </div>
                <div className="w-36">
                  <Combobox
                    multi
                    options={typeTerminalOptions}
                    value={stockFilters.type_terminal}
                    onSelect={arr => setStockFilters(f => ({ ...f, type_terminal: arr }))}
                    searchPlaceholder="Rechercher…"
                    emptyText="Aucun."
                  />
                </div>
                <div className="w-40">
                  <Combobox
                    multi
                    options={[{ value: '__all__', label: 'État' }, { value: 'rupture', label: 'Rupture' }, { value: 'faible', label: 'Stock faible' }, { value: 'dispo', label: 'Disponible' }]}
                    value={stockFilters.etat}
                    onSelect={arr => setStockFilters(f => ({ ...f, etat: arr }))}
                    searchPlaceholder="Rechercher…"
                    emptyText="Aucun."
                  />
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input className="pl-10 pr-9" placeholder="Rechercher : nom, référence..." aria-label="Rechercher une pièce" value={stockSearch} onChange={e => setStockSearch(e.target.value)} />
                  {stockSearch && (
                    <button aria-label="Effacer la recherche"
                      type="button"
                      onClick={() => setStockSearch('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                {hasActiveStockFilter && (
                  <Button variant="ghost" size="sm" onClick={resetStockFilters} className="text-xs">
                    <X className="mr-1 h-3 w-3" /> Réinitialiser
                  </Button>
                )}
              </div>
              </div>
            </CardHeader>
            <CardContent>
              <Table containerClassName="max-h-[520px]" aria-label="Stock des pièces">
                {filteredStockRows.length === 0 && (
                  <TableCaption>Aucune pièce ne correspond aux filtres.</TableCaption>
                )}
                <TableHeader className="sticky top-0 z-10 bg-surface-subtle">
                  <TableRow>
                    <TableHead>Pièce</TableHead>
                    <TableHead>Référence</TableHead>
                    <TableHead>Quantité</TableHead>
                    <TableHead>Seuil alerte</TableHead>
                    <TableHead>État</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stockPager.pageItems.map(s => (
                    <TableRow key={s.id}>
                      <TableCell className="font-medium">{s.piece?.nom || '—'}</TableCell>
                      <TableCell className="font-mono text-sm">{s.piece?.reference || '—'}</TableCell>
                      <TableCell className={s.quantite <= s.seuil_alerte ? 'font-bold text-destructive' : ''}>{s.quantite}</TableCell>
                      <TableCell>{s.seuil_alerte}</TableCell>
                      <TableCell>{statusBadge(s.quantite, s.seuil_alerte)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <TablePagination
                {...stockPager}
                label={hasActiveStockFilter ? `entrée(s) sur ${stockRows.length}` : 'entrée(s)'}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ===== DIALOG PIECE ===== */}
      <Dialog open={isPieceOpen} onOpenChange={(open) => { if (!open) resetPhotoState(); setIsPieceOpen(open); }}>
        <DialogContent className="sm:max-w-lg relative overflow-hidden">
          <DialogHeader><DialogTitle className="text-primary">{editingPiece ? 'Modifier la pièce' : 'Ajouter une pièce'}</DialogTitle></DialogHeader>
          <div className="grid max-h-[70vh] gap-3 overflow-y-auto py-4 pr-1">
            {terminal ? renderRattachement(pieceForm, setPieceForm, 'piece') : null}
            {[
              { label: 'Nom *', key: 'nom', placeholder: 'Ex: Capteur papier' },
              { label: 'Référence *', key: 'reference', placeholder: 'Ex: CAP-PAP-001' },
            ].map(({ label, key, placeholder }) => (
              <div key={key} className="grid grid-cols-4 items-center gap-3">
                <Label className="text-right">{label}</Label>
                <Input className="col-span-3" value={pieceForm[key]} onChange={e => setPieceForm(f => ({ ...f, [key]: e.target.value }))} placeholder={placeholder} />
              </div>
            ))}

            <div className="grid grid-cols-4 items-center gap-3">
              <Label className="text-right">Prix HT (€)</Label>
              <div className="col-span-3 flex items-center gap-2">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={pieceForm.prix_unitaire_ht}
                  onChange={e => setPieceForm(f => ({ ...f, prix_unitaire_ht: e.target.value }))}
                  placeholder="0"
                />
                <span className="shrink-0 text-sm text-muted-foreground">€</span>
              </div>
            </div>

            {/* Photo — upload ou URL */}
            <div className="grid grid-cols-4 items-start gap-3">
              <Label className="pt-2 text-right">Photo</Label>
              <div className="col-span-3 space-y-2">
                {(photoPreview || pieceForm.photo_url) && (
                  <div className="relative">
                    <img
                      src={photoPreview || pieceForm.photo_url}
                      alt="Aperçu"
                      className="w-full max-h-36 rounded-md border object-contain bg-muted/30"
                      onError={e => { e.currentTarget.style.display = 'none'; }}
                    />
                    <button aria-label="Retirer la photo"
                      type="button"
                      onClick={() => { setPieceForm(f => ({ ...f, photo_url: '' })); resetPhotoState(); }}
                      className="absolute right-1 top-1 rounded-pill bg-background/90 p-0.5 text-destructive hover:bg-destructive/10 border border-destructive/30 shadow-sm"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                )}
                <Label
                  htmlFor="piece-photo-upload"
                  className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-primary/50 bg-primary/5 px-4 py-2.5 text-sm font-medium text-primary hover:bg-primary/10 transition-colors"
                >
                  <ImagePlus className="h-4 w-4" />
                  {photoFile ? photoFile.name : 'Importer une photo'}
                  <input
                    id="piece-photo-upload"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (photoPreview) URL.revokeObjectURL(photoPreview);
                      setPhotoFile(file);
                      setPhotoPreview(URL.createObjectURL(file));
                      setPieceForm(f => ({ ...f, photo_url: '' }));
                      e.target.value = '';
                    }}
                  />
                </Label>
                <div className="flex items-center gap-2">
                  <span className="shrink-0 text-xs text-muted-foreground">ou URL :</span>
                  <Input
                    className="flex-1 text-xs"
                    value={pieceForm.photo_url}
                    onChange={e => { setPieceForm(f => ({ ...f, photo_url: e.target.value })); resetPhotoState(); }}
                    placeholder="https://..."
                    disabled={!!photoFile}
                  />
                </div>
              </div>
            </div>

            {terminal ? null : (
            <>
            <div className="grid grid-cols-4 items-center gap-3">
              <Label className="text-right">Sous-ensemble</Label>
              <Select value={pieceForm.sous_ensemble} onValueChange={v => setPieceForm(f => ({ ...f, sous_ensemble: v }))}>
                <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(SOUS_ENSEMBLE_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-4 items-center gap-3">
              <Label className="text-right">Type terminal</Label>
              <Select value={pieceForm.type_terminal} onValueChange={v => setPieceForm(f => ({ ...f, type_terminal: v }))}>
                <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="tous">Tous</SelectItem>
                  {typesTerminalConfigures(modelesTerminal, pieceForm.type_terminal).map((type) => <SelectItem key={type} value={type}>{type}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            </>
            )}
            <div className="grid grid-cols-4 items-start gap-3">
              <Label className="pt-2 text-right">Commentaire</Label>
              <textarea className="col-span-3 rounded-md border border-input bg-background px-3 py-2 text-sm" rows={2} value={pieceForm.commentaire} onChange={e => setPieceForm(f => ({ ...f, commentaire: e.target.value }))} placeholder="Notes..." />
            </div>
          </div>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Annuler</Button></DialogClose>
            <Button onClick={savePiece} disabled={isLoading}>{isLoading ? 'Enregistrement...' : 'Sauvegarder'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== DIALOG AIDE REPARATION ===== */}
      <Dialog open={isHelpOpen} onOpenChange={setIsHelpOpen}>
        <DialogContent className="sm:max-w-2xl flex flex-col max-h-[88vh] relative overflow-hidden p-0">
          <DialogHeader className="relative shrink-0 px-6 pt-6 pb-3 border-b">
            <DialogTitle className="flex items-center gap-2 text-primary">
              <HelpCircle className="h-5 w-5 text-primary" />
              Aide à la Réparation — {helpPiece?.nom}
            </DialogTitle>
          </DialogHeader>
          {helpPiece && (
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-6">
              {/* Description */}
              <div className="space-y-2">
                <Label className="text-base font-semibold">Description de la pièce</Label>
                <textarea
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  rows={3}
                  value={helpPiece.description_aide || ''}
                  onChange={e => setHelpPiece(p => ({ ...p, description_aide: e.target.value }))}
                  disabled={!canManage}
                  placeholder="Description fonctionnelle..."
                />
                {canManage && <Button size="sm" variant="outline" onClick={savePanneDescription}>Sauvegarder</Button>}
              </div>

              {/* Pannes */}
              <div className="space-y-2">
                <Label className="flex items-center gap-2 text-base font-semibold">
                  <AlertTriangle className="h-4 w-4 text-warning-muted-foreground" /> Types de pannes
                </Label>
                <div className="space-y-2">
                  {pannes.length === 0 && <p className="text-sm text-muted-foreground">Aucune panne renseignée.</p>}
                  {pannes.map(p => (
                    <div key={p.id} className="flex items-start justify-between rounded-md border border-warning/30 bg-warning-muted px-3 py-2 text-sm">
                      {editingPanneId === p.id ? (
                        <div className="flex flex-1 flex-wrap items-center gap-2">
                          <Select value={editingPanneText} onValueChange={setEditingPanneText}>
                            <SelectTrigger className="flex-1 h-7 text-xs min-w-0 border-warning/30 bg-card">
                              <SelectValue placeholder="Choisir un code panne…" />
                            </SelectTrigger>
                            <SelectContent>
                              {codesPannes.map(c => (
                                <SelectItem key={c.id} value={c.libelle}>
                                  <span className="font-mono font-semibold text-warning-muted-foreground">{c.code}</span>&nbsp;—&nbsp;{c.libelle}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-xs text-muted-foreground">Poids</span>
                            {[1,2,3,4,5].map(n => (
                              <button key={n} onClick={() => setEditingPannePoids(n)} className={`h-5 w-5 rounded text-xs font-bold border transition-colors ${editingPannePoids === n ? 'bg-warning border-warning text-warning-foreground' : 'border-warning/30 text-warning-muted-foreground hover:bg-warning-muted'}`}>{n}</button>
                            ))}
                          </div>
                          <Button aria-label="Enregistrer la panne" variant="ghost" size="icon" className="h-5 w-5 shrink-0 text-success-muted-foreground" onClick={savePanneEdit} disabled={!editingPanneText.trim()}><Check className="h-3 w-3" /></Button>
                          <Button aria-label="Annuler la modification" variant="ghost" size="icon" className="h-5 w-5 shrink-0 text-muted-foreground" onClick={() => { setEditingPanneId(null); setEditingPanneText(''); }}><X className="h-3 w-3" /></Button>
                        </div>
                      ) : (
                        <>
                          <span className="flex-1">{p.description}</span>
                          {canManage && (
                            <div className="flex items-center gap-0.5 ml-2 shrink-0">
                              <Button aria-label="Modifier la panne" variant="ghost" size="icon" className="h-5 w-5 text-info hover:text-info-muted-foreground" onClick={() => { setEditingPanneId(p.id); setEditingPanneText(p.description); }}><Edit className="h-3 w-3" /></Button>
                              <Button aria-label="Supprimer la panne" variant="ghost" size="icon" className="h-5 w-5 text-destructive hover:text-destructive" onClick={() => delPanne(p.id)}><Trash2 className="h-3 w-3" /></Button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>
                {canManage && codesPannes.length > 0 && (
                  <div className="rounded-lg border border-warning/30 bg-warning-muted/50 px-3 py-2.5 space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-warning-muted-foreground">Ajouter un type de panne</p>
                    <div className="flex items-center gap-2">
                      <Select key={panneSelectKey} onValueChange={addPanneFromCode}>
                        <SelectTrigger className="flex-1 h-8 text-xs bg-card border-warning/30 hover:border-warning transition-colors">
                          <SelectValue placeholder="Sélectionner un code panne…" />
                        </SelectTrigger>
                        <SelectContent>
                          {codesPannes.map(c => (
                            <SelectItem key={c.id} value={c.libelle}>
                              <span className="font-mono font-semibold text-warning-muted-foreground">{c.code}</span>&nbsp;—&nbsp;{c.libelle}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <div className="flex shrink-0 items-center gap-1">
                        {[1,2,3,4,5].map(n => (
                          <button key={n} onClick={() => setNewPannePoids(n)} className={`h-6 w-6 rounded text-xs font-bold border transition-colors ${newPannePoids === n ? 'bg-warning border-warning text-warning-foreground' : 'border-warning/30 text-warning-muted-foreground hover:bg-warning-muted'}`}>{n}</button>
                        ))}
                      </div>
                    </div>
                    <p className="text-right text-xs text-warning-muted-foreground font-medium">
                      Priorité&nbsp;: {newPannePoids <= 2 ? 'Faible' : newPannePoids === 3 ? 'Moyenne' : newPannePoids === 4 ? 'Élevée' : 'Critique'}
                    </p>
                  </div>
                )}
              </div>

              {/* Procédure */}
              <div className="space-y-2">
                <Label className="text-base font-semibold">Procédure de réparation</Label>
                <div className="space-y-3">
                  {procedures.length === 0 && <p className="text-sm text-muted-foreground">Aucune étape.</p>}
                  {procedures.map((p, i) => (
                    <div key={p.id} className="rounded-md border p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-primary text-sm">Étape {i + 1}</span>
                        {canManage && (
                          <div className="flex items-center gap-0.5">
                            {editingProcId === p.id ? (
                              <>
                                <Button aria-label="Enregistrer l’étape" variant="ghost" size="icon" className="h-5 w-5 text-success-muted-foreground" onClick={saveProcEdit}><Check className="h-3 w-3" /></Button>
                                <Button aria-label="Annuler la modification" variant="ghost" size="icon" className="h-5 w-5 text-muted-foreground" onClick={() => { setEditingProcId(null); setEditingProcData({ description: '', image_url: '' }); }}><X className="h-3 w-3" /></Button>
                              </>
                            ) : (
                              <>
                                <Button aria-label="Modifier l’étape" variant="ghost" size="icon" className="h-5 w-5 text-info hover:text-info-muted-foreground" onClick={() => { setEditingProcId(p.id); setEditingProcData({ description: p.description, image_url: p.image_url || '' }); }}><Edit className="h-3 w-3" /></Button>
                                <Button aria-label="Supprimer l’étape" variant="ghost" size="icon" className="h-5 w-5 text-destructive hover:text-destructive" onClick={() => delProc(p.id)}><Trash2 className="h-3 w-3" /></Button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                      {editingProcId === p.id ? (
                        <div className="space-y-2">
                          <textarea className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm min-h-[60px]" value={editingProcData.description} onChange={e => setEditingProcData(d => ({ ...d, description: e.target.value }))} placeholder="Description de l'étape..." autoFocus />
                          <Input value={editingProcData.image_url} onChange={e => setEditingProcData(d => ({ ...d, image_url: e.target.value }))} placeholder="URL image optionnelle (https://...)" className="text-sm" />
                          {editingProcData.image_url && <img src={editingProcData.image_url} alt="aperçu" className="max-h-36 rounded border object-contain w-full" />}
                        </div>
                      ) : (
                        <>
                          <p className="text-sm">{p.description}</p>
                          {p.image_url && <img src={p.image_url} alt={`Étape ${i + 1}`} className="max-h-48 rounded border object-contain" />}
                        </>
                      )}
                    </div>
                  ))}
                </div>
                {canManage && (
                  <div className="space-y-2 rounded-md border p-3">
                    <Label className="text-sm font-medium">Ajouter une étape</Label>
                    <textarea className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" rows={2} value={newProc.description} onChange={e => setNewProc(p => ({ ...p, description: e.target.value }))} placeholder="Description de l'étape..." />
                    {(newProcPreview || newProc.image_url) && (
                      <div className="relative">
                        <img src={newProcPreview || newProc.image_url} alt="aperçu" className="max-h-36 w-full rounded border object-contain bg-muted/30" onError={e => { e.currentTarget.style.display = 'none'; }} />
                        <button aria-label="Retirer l’image" type="button" onClick={() => { setNewProc(p => ({ ...p, image_url: '' })); if (newProcPreview) URL.revokeObjectURL(newProcPreview); setNewProcFile(null); setNewProcPreview(null); }} className="absolute right-1 top-1 rounded-pill bg-background/90 p-0.5 text-destructive hover:bg-destructive/10 border border-destructive/30 shadow-sm"><X className="h-3 w-3" /></button>
                      </div>
                    )}
                    <Label htmlFor="proc-new-photo-dialog" className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-primary/50 bg-primary/5 px-3 py-2 text-xs font-medium text-primary hover:bg-primary/10 transition-colors">
                      <ImagePlus className="h-3.5 w-3.5" />
                      {newProcFile ? newProcFile.name : 'Importer une photo'}
                      <input id="proc-new-photo-dialog" type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (!f) return; if (newProcPreview) URL.revokeObjectURL(newProcPreview); setNewProcFile(f); setNewProcPreview(URL.createObjectURL(f)); setNewProc(p => ({ ...p, image_url: '' })); e.target.value = ''; }} />
                    </Label>
                    <div className="flex items-center gap-2">
                      <span className="shrink-0 text-xs text-muted-foreground">ou URL :</span>
                      <Input value={newProc.image_url} onChange={e => { setNewProc(p => ({ ...p, image_url: e.target.value })); if (newProcPreview) URL.revokeObjectURL(newProcPreview); setNewProcFile(null); setNewProcPreview(null); }} placeholder="https://..." className="flex-1 text-xs" disabled={!!newProcFile} />
                    </div>
                    <Button size="sm" onClick={addProc}><Plus className="mr-2 h-4 w-4" /> Ajouter</Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ===== DIALOG MODELE ===== */}
      <Dialog open={isModeleOpen} onOpenChange={setIsModeleOpen}>
        <DialogContent className={`${terminal ? 'sm:max-w-lg' : 'sm:max-w-md'} relative overflow-hidden`}>
          <DialogHeader><DialogTitle className="text-primary">{editingModele ? 'Modifier le modèle' : 'Créer un modèle'}</DialogTitle></DialogHeader>
          <div className="grid gap-3 py-4">
            {terminal ? renderRattachement(modeleForm, setModeleForm, 'modele-se') : null}
            <div className="grid grid-cols-4 items-center gap-3">
              <Label className="text-right">Nom *</Label>
              <Input className="col-span-3" value={modeleForm.nom} onChange={e => setModeleForm(f => ({ ...f, nom: e.target.value }))} placeholder="Ex: HP LaserJet Standard" />
            </div>
            {terminal ? null : (
            <>
            <div className="grid grid-cols-4 items-center gap-3">
              <Label className="text-right">Sous-ensemble</Label>
              <Select value={modeleForm.sous_ensemble} onValueChange={v => setModeleForm(f => ({ ...f, sous_ensemble: v }))}>
                <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(SOUS_ENSEMBLE_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-4 items-center gap-3">
              <Label className="text-right">Type terminal</Label>
              <Select value={modeleForm.type_terminal} onValueChange={v => setModeleForm(f => ({ ...f, type_terminal: v }))}>
                <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="tous">Tous</SelectItem>
                  {typesTerminalConfigures(modelesTerminal, modeleForm.type_terminal).map((type) => <SelectItem key={type} value={type}>{type}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            </>
            )}
          </div>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Annuler</Button></DialogClose>
            <Button onClick={saveModele}>{editingModele ? 'Mettre à jour' : 'Créer'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== DIALOG COMPOSITION ===== */}
      <Dialog open={isCompoOpen} onOpenChange={setIsCompoOpen}>
        <DialogContent className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <div className="flex min-h-[60px] shrink-0 items-center px-4 py-2 md:px-6">
            <DialogHeader className="min-w-0 flex-1">
              <DialogTitle className="flex min-w-0 items-center gap-2 text-primary">
                <Layers className="h-5 w-5 shrink-0" />
                <span className="min-w-0 truncate py-1 leading-normal" title={selectedModele?.nom}>Composition : {selectedModele?.nom}</span>
              </DialogTitle>
            </DialogHeader>
          </div>
          <div className="flex min-h-0 flex-1 border-t md:min-h-[300px] md:max-h-[420px]">
            {/* Liste ; sur téléphone, l'aperçu s'ouvre sous la pièce choisie */}
            <ul className="w-full overflow-y-auto overscroll-contain md:w-1/2 md:border-r" aria-label="Pièces du modèle">
              {modelePieces.length === 0 ? (
                <li><EmptyState compact title="Aucune pièce" /></li>
              ) : modelePieces.map(mp => {
                const selected = selectedCompoPiece?.id === mp.id;
                return (
                  <li key={mp.id} className={`border-b ${selected ? 'border-l-4 border-l-primary bg-primary/10' : ''}`}>
                    <div className="flex items-center gap-2 pr-2">
                      <button
                        type="button"
                        aria-expanded={isPhone ? selected : undefined}
                        aria-pressed={isPhone ? undefined : selected}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 py-2 pl-4 text-left transition-colors hover:bg-muted/40"
                        onClick={() => setSelectedCompoPiece(isPhone && selected ? null : mp)}
                      >
                        <span className="min-w-0">
                          <span className="block break-words text-sm font-medium">{mp.piece?.nom}</span>
                          <span className="block truncate font-mono text-xs text-muted-foreground">{mp.piece?.reference}</span>
                        </span>
                        <Badge variant="outline" className="shrink-0 text-xs">×{mp.quantite}</Badge>
                      </button>
                      {canManage && (
                        <Button aria-label={`Retirer ${mp.piece?.nom || 'la pièce'}`} variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-destructive hover:text-destructive"
                          onClick={() => removePieceModele(mp.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    {isPhone && selected && <div className="px-4 pb-3"><CompoPiecePhoto piece={mp.piece} /></div>}
                  </li>
                );
              })}
            </ul>
            {/* Aperçu (ordinateur) */}
            {!isPhone && (
              <div className="flex w-1/2 flex-col items-center justify-center overflow-y-auto bg-muted/10 p-4">
                {!selectedCompoPiece ? (
                  <EmptyState compact plain icon={Package} title="Sélectionnez une pièce" />
                ) : (
                  <div className="w-full space-y-3 text-center">
                    <CompoPiecePhoto piece={selectedCompoPiece.piece} />
                    <div>
                      <p className="text-sm font-semibold">{selectedCompoPiece.piece?.nom}</p>
                      <p className="font-mono text-xs text-muted-foreground">{selectedCompoPiece.piece?.reference}</p>
                      <Badge variant="outline" className="mt-1 text-xs">Qté : {selectedCompoPiece.quantite}</Badge>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          {canManage && (
            <div className="shrink-0 space-y-2 border-t px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ajouter une pièce</p>
              <div className="flex flex-wrap items-center gap-2 md:flex-nowrap">
                <div className="min-w-0 flex-1 max-md:basis-full">
                  <Combobox
                    options={pieces
                      .filter(p => {
                        if (!selectedModele) return true;
                        // Même sous-ensemble, et au moins un modèle de terminal en commun avec ce modèle.
                        if (terminal) {
                          const modeles = (terminal.modelesSe[String(selectedModele.id)] || []).map(String);
                          return p.sous_ensemble === selectedModele.sous_ensemble && (terminal.pieces[String(p.id)] || []).some((id) => modeles.includes(String(id)));
                        }
                        return p.sous_ensemble === selectedModele.sous_ensemble || p.type_terminal === 'tous';
                      })
                      .map(p => ({ value: p.id, label: `${p.nom} (${p.reference})` }))}
                    value={addToModele.piece_id}
                    onSelect={(v) => setAddToModele(a => ({ ...a, piece_id: v }))}
                    placeholder="Sélectionner une pièce..."
                    searchPlaceholder="Rechercher par nom ou référence..."
                    emptyText="Aucune pièce trouvée."
                  />
                </div>
                <div className="max-md:flex-1 md:w-20">
                  <Label htmlFor="compo-quantite">Qté</Label>
                  <Input id="compo-quantite" type="number" inputMode="numeric" min={1} value={addToModele.quantite}
                    onChange={e => setAddToModele(a => ({ ...a, quantite: e.target.value }))} />
                </div>
                <Button size="sm" className="shrink-0 max-md:flex-1" onClick={addPieceModele} disabled={!addToModele.piece_id}><Plus className="mr-1 h-4 w-4" /> Ajouter</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ===== DIALOG STOCK MOUVEMENT ===== */}
      <Dialog open={isStockOpen} onOpenChange={setIsStockOpen}>
        <DialogContent className="sm:max-w-md relative overflow-hidden">
          <DialogHeader><DialogTitle className="text-primary">Mouvement de stock</DialogTitle></DialogHeader>
          <div className="grid gap-3 py-4">
            <div className="grid grid-cols-4 items-center gap-3">
              <Label className="text-right">Pièce</Label>
              <div className="col-span-3">
                <Combobox
                  options={pieces.map(p => ({ value: p.id, label: `${p.nom} (${p.reference})` }))}
                  value={stockForm.piece_id}
                  onSelect={(v) => setStockForm(f => ({ ...f, piece_id: v }))}
                  placeholder="Sélectionner..."
                  searchPlaceholder="Rechercher par nom ou référence..."
                  emptyText="Aucune pièce trouvée."
                />
              </div>
            </div>
            <div className="grid grid-cols-4 items-center gap-3">
              <Label className="text-right">Type</Label>
              <Select value={stockForm.type} onValueChange={v => setStockForm(f => ({ ...f, type: v }))}>
                <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="entree"><span className="flex items-center gap-1"><ArrowUpCircle className="h-3 w-3 text-success-muted-foreground" /> Entrée</span></SelectItem>
                  <SelectItem value="sortie"><span className="flex items-center gap-1"><ArrowDownCircle className="h-3 w-3 text-destructive" /> Sortie</span></SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-4 items-center gap-3">
              <Label className="text-right">Quantité</Label>
              <Input type="number" min={1} className="col-span-3" value={stockForm.quantite} onChange={e => setStockForm(f => ({ ...f, quantite: e.target.value }))} />
            </div>
            <div className="grid grid-cols-4 items-center gap-3">
              <Label className="text-right">Motif</Label>
              <Input className="col-span-3" value={stockForm.motif} onChange={e => setStockForm(f => ({ ...f, motif: e.target.value }))} placeholder="Ex: Réapprovisionnement" />
            </div>
          </div>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Annuler</Button></DialogClose>
            <Button onClick={saveMouvement} disabled={isLoading}>{isLoading ? 'Enregistrement...' : 'Valider'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== DIALOG IMPORT ===== */}
      <Dialog open={isImportOpen} onOpenChange={setIsImportOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[88vh] overflow-y-auto relative overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-primary">
              <FileUp className="h-5 w-5 text-primary" /> Importer des pièces depuis CSV
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Instructions */}
            <div className="rounded-md border border-info/30 bg-info-muted px-4 py-3 text-sm text-info-muted-foreground space-y-1">
              <p className="font-semibold">Format attendu (colonnes CSV) :</p>
              <p className="font-mono text-xs">Nom, Référence, Prix unitaire HT (€), Sous-ensemble, Type terminal, Commentaire</p>
              <p className="text-xs mt-1">
                Valeurs Sous-ensemble : <span className="font-mono">{Object.keys(SOUS_ENSEMBLE_LABELS).join(' | ')}</span> (ou leur libellé français)
              </p>
              <p className="text-xs">Valeurs Type terminal : <span className="font-mono">tous | 2020 | 2031</span></p>
              <p className="text-xs">Les anciens fichiers sans colonne prix restent acceptés, avec un prix HT à 0.</p>
            </div>

            <div className="flex items-center gap-3">
              <Button variant="outline" size="sm" onClick={downloadTemplate}>
                <Download className="mr-2 h-4 w-4" /> Télécharger le modèle
              </Button>
              <Label
                htmlFor="import-file"
                className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-primary/50 bg-primary/5 px-4 py-2 text-sm font-medium text-primary hover:bg-primary/10 transition-colors"
              >
                <FileUp className="h-4 w-4" />
                Choisir un fichier CSV
                <input
                  id="import-file"
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={e => { if (e.target.files[0]) parseImportFile(e.target.files[0]); e.target.value = ''; }}
                />
              </Label>
            </div>

            {/* Erreurs */}
            {importErrors.length > 0 && (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 space-y-1">
                <p className="text-sm font-semibold text-destructive flex items-center gap-1">
                  <X className="h-4 w-4" /> {importErrors.length} erreur(s) détectée(s)
                </p>
                <ul className="text-xs text-destructive space-y-0.5 list-disc list-inside">
                  {importErrors.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </div>
            )}

            {/* Prévisualisation */}
            {importRows.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground">
                  Prévisualisation — {importRows.filter(r => r._errors.length === 0).length} ligne(s) valide(s) sur {importRows.length}
                </p>
                <div className="max-h-64 overflow-y-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>État</TableHead>
                        <TableHead>Nom</TableHead>
                        <TableHead>Référence</TableHead>
                        <TableHead>Prix HT (€)</TableHead>
                        <TableHead>Sous-ensemble</TableHead>
                        <TableHead>Type</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {importRows.map((r, i) => (
                        <TableRow key={i} className={r._errors.length ? 'bg-destructive/10' : ''}>
                          <TableCell>
                            {r._errors.length
                              ? <StatusBadge tone="danger" className="text-xs">Erreur</StatusBadge>
                              : <StatusBadge tone="success" className="text-xs">OK</StatusBadge>}
                          </TableCell>
                          <TableCell className="text-sm">{r.nom || '—'}</TableCell>
                          <TableCell className="font-mono text-xs">{r.reference || '—'}</TableCell>
                          <TableCell className="text-xs">{formatPrice(r.prix_unitaire_ht)}</TableCell>
                          <TableCell><Badge variant="outline" className="text-xs">{SOUS_ENSEMBLE_LABELS[r.sous_ensemble] || r.sous_ensemble}</Badge></TableCell>
                          <TableCell className="text-xs">{r.type_terminal === 'tous' ? 'Tous' : r.type_terminal}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Annuler</Button></DialogClose>
            <Button
              onClick={executeImport}
              disabled={isImporting || importRows.filter(r => r._errors.length === 0).length === 0}
            >
              {isImporting ? 'Importation...' : `Importer ${importRows.filter(r => r._errors.length === 0).length} pièce(s)`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default PiecesSousEnsemblesTab;
