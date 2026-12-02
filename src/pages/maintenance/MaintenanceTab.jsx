import { useState, useEffect, useRef } from 'react';
import { describeError } from '@/lib/errors';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Combobox } from '@/components/ui/Combobox';
import FormField from '@/components/ui/form-field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import ChoiceButtons from '@/components/ui/choice-buttons';
import { Separator } from '@/components/ui/separator';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableCaption } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import { supabase, publicSupabase } from '@/lib/supabaseClient';
import { STORAGE_BUCKET } from '@/lib/clientConfig';
import { motion } from 'framer-motion';
import SignatureCanvas from 'react-signature-canvas';
import { Building2, CalendarClock, Globe, Wrench, ClipboardList, PlusCircle, Trash2, AlertTriangle, FileText, CheckCircle2, MapPin, History as HistoryIcon } from 'lucide-react';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { ajouterAuStockDefectueux } from '@/lib/stockDefectueux';
import { fetchRegions, buildRegionOptions, normalizeRegionText } from '@/lib/regions';
import { fetchSecteurs, buildSecteurOptions } from '@/lib/secteurs';
import { APP_SPACE_SETTINGS_KEY } from '@/lib/exploitationProfiles';
import { getCurrentPosition, checkAgencyProximity, formatDistance, GEO_DEFAULT_RADIUS_M, GEO_FEATURE_KEY } from '@/lib/geolocation';
import { enqueueOffline, isOfflineEnabledForScreen } from '@/lib/offlineQueue';
import { cachedQuery } from '@/lib/offlineCache';
import PhotoGallery from '@/components/photos/PhotoGallery';
import PhotoPicker from '@/components/photos/PhotoPicker';
import { usePhotoSelection } from '@/hooks/usePhotoSelection';
import { PHOTO_FOLDERS, isMissingPhotosColumnError, photoUploadMessage, uploadPhotos } from '@/lib/photos';

// Ouvre une fiche HTML stockée en la RENDANT (et non en affichant la source),
// quel que soit le type MIME avec lequel le storage la sert.
const openStoredFiche = async (url) => {
  if (!url) return;
  const win = window.open('', '_blank');
  try {
    const res = await fetch(url);
    const html = await res.text();
    if (win) { win.document.open(); win.document.write(translateHtml(html)); win.document.close(); }
    else { window.location.href = url; }
  } catch {
    if (win) win.location.href = url; else window.open(url, '_blank');
  }
};
import { isSupabaseAuthError } from '@/lib/guichetiereSpace';
import { appLocale } from '@/i18n/language';
import { translateHtml } from '@/i18n/translate';

const normalizeMaintenanceText = (value) =>
  String(value ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const isMissingInterventionIdError = (error) => {
  const message = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
  return (
    message.includes('null value in column "id"') &&
    message.includes('interventions_maintenance')
  );
};

const isInvalidIntegerIdError = (error) => {
  const message = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
  return (
    message.includes('invalid input syntax for type bigint') ||
    message.includes('invalid input syntax for type integer') ||
    message.includes('invalid input syntax for type smallint')
  );
};

const generateInterventionUuid = () => {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
};

const generateInterventionNumericId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);

const slugify = (value = '') =>
  String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();

const escapeHtml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const downloadTextFile = (fileName, content, mimeType) => {
  const blob = new Blob([content], { type: mimeType });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', fileName);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const printHtmlContent = (htmlContent) => {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '1px';
  iframe.style.height = '1px';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const iframeWindow = iframe.contentWindow;
  const iframeDocument = iframeWindow?.document;

  if (!iframeWindow || !iframeDocument) {
    iframe.remove();
    throw new Error("Impossible de préparer l'impression du document.");
  }

  const cleanup = () => {
    window.setTimeout(() => {
      iframe.remove();
    }, 300);
  };

  iframeWindow.onafterprint = cleanup;

  iframeDocument.open();
  iframeDocument.write(htmlContent);
  iframeDocument.close();

  window.setTimeout(() => {
    iframeWindow.focus();
    iframeWindow.print();
  }, 500);
};

const ValidationSignatureField = ({
  title,
  signerName,
  signatureRef,
  signatureValue,
  onValidate,
  onClear,
  disabled,
  statusLabel,
  helperText,
}) => (
  <div className="space-y-4 rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
    {/* Titre, signataire et statut sur la même ligne (téléphone compris). */}
    <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
      <div className="min-w-0">
        <h4 className="font-medium text-primary">{title}</h4>
        <p className="truncate text-sm text-muted-foreground">{signerName}</p>
      </div>
      <span className={`inline-flex w-fit shrink-0 rounded-pill px-2.5 py-0.5 text-xs font-medium ${signatureValue ? 'bg-success-muted text-success-muted-foreground' : 'bg-warning-muted text-warning-muted-foreground'}`}>
        {statusLabel}
      </span>
    </div>

    <div className="rounded-xl border bg-muted/50 p-3">
      <SignatureCanvas
        ref={signatureRef}
        penColor="#111827"
        canvasProps={{
          // Fond TOUJOURS blanc (encre foncée), y compris en mode sombre.
          // eslint-disable-next-line no-restricted-syntax
          className: 'h-44 w-full rounded-lg bg-white',
        }}
      />
    </div>

    <p className="text-sm text-muted-foreground">
      {helperText}
    </p>

    {signatureValue && (
      <div className="rounded-xl border bg-success-muted/60 p-3">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-success-muted-foreground">Apercu de la signature</p>
        <img src={signatureValue} alt={`Signature de ${signerName}`} className="h-24 w-full object-contain" />
      </div>
    )}

    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="outline" onClick={onClear} disabled={disabled}>
        Effacer
      </Button>
      <Button type="button" onClick={onValidate} disabled={disabled}>
        Valider la signature
      </Button>
    </div>
  </div>
);

const ValidationInfoBlock = ({ label, value, tone = 'default', fullWidth = false }) => {
  const toneClassName = {
    default: 'border-border bg-muted/50',
    accent: 'border-info/30 bg-info-muted/70',
    success: 'border-success/30 bg-success-muted/70',
    warning: 'border-warning/30 bg-warning-muted/70',
  }[tone];

  return (
    <div className={`${fullWidth ? 'col-span-2' : ''} min-w-0 rounded-lg border px-3 py-2 ${toneClassName}`}>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="mt-0.5 truncate text-sm font-medium text-foreground">{value}</div>
    </div>
  );
};

const MaintenanceTab = ({ technicien }) => {
  const { toast } = useToast();
  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [form, setForm] = useState({
    region: '',
    secteur: '',
    agence: '',
    terminal: '',
    sousEnsemble: '',
    typeIntervention: 'curative',
    code: '',
    panne: '',
    piece: '',
    commentaire: '',
    remplace: 'non',
    remplacement: '',
  });
  const [interventionItems, setInterventionItems] = useState([]);
  const [recap, setRecap] = useState(null);
  const [photos, setPhotos, clearPhotos] = usePhotoSelection();
  // Adresses réellement enregistrées avec l'intervention (reprises dans la fiche).
  const photoUrlsRef = useRef([]);
  // Un seul message s'affiche à la fois : l'avertissement est gardé pour le récapitulatif.
  const photoNoticeRef = useRef(null);
  // Visionneuse de fiche d'intervention (même UX que l'onglet Planning)
  const [ficheDialog, setFicheDialog] = useState({ open: false, html: '', loading: false });
  const openFicheInDialog = async (url) => {
    if (!url) return;
    setFicheDialog({ open: true, html: '', loading: true });
    try {
      const res = await fetch(url);
      const html = await res.text();
      setFicheDialog({ open: true, html: translateHtml(html), loading: false });
    } catch {
      setFicheDialog({ open: false, html: '', loading: false });
      window.open(url, '_blank', 'noreferrer');
    }
  };

  // États pour stocker les données chargées depuis Supabase
  const [regions, setRegions] = useState([]);
  const [agences, setAgences] = useState([]);
  const [secteurs, setSecteurs] = useState([]);
  // Vérification GPS sur site (fonctionnalité activable, OFF par défaut)
  const [geoEnabled, setGeoEnabled] = useState(false);
  const [offlineEnabled, setOfflineEnabled] = useState(false);
  const geoDataRef = useRef(null);
  const geoJustifyResolveRef = useRef(null);
  const [geoWarn, setGeoWarn] = useState(null); // { distance } quand hors rayon
  const [geoJustification, setGeoJustification] = useState('');
  useEffect(() => {
    cachedQuery(
      'maintenance:space-settings',
      () => supabase.from('app_settings').select('value').eq('key', APP_SPACE_SETTINGS_KEY).maybeSingle(),
    )
      .then(({ data }) => {
        setGeoEnabled(data?.value?.[GEO_FEATURE_KEY] === true);
        setOfflineEnabled(isOfflineEnabledForScreen(data?.value, 'maintenance'));
      })
      .catch(() => {});
  }, []);
  const [terminaux, setTerminaux] = useState([]);
  const [codesPannes, setCodesPannes] = useState([]);
  const [codesInterventions, setCodesInterventions] = useState([]);
  const [piecesRechange, setPiecesRechange] = useState([]);
  const [recentInterventions, setRecentInterventions] = useState([]);
  const [isRecentInterventionsLoading, setIsRecentInterventionsLoading] = useState(false);
  const [chefAgence, setChefAgence] = useState(null);
  const [technicienSignature, setTechnicienSignature] = useState(null);
  const [chefAgenceSignature, setChefAgenceSignature] = useState(null);
  const [savedInterventionId, setSavedInterventionId] = useState(null);
  const [savedInterventionIds, setSavedInterventionIds] = useState([]);
  const [savedValidationFile, setSavedValidationFile] = useState(null);
  const technicienSignatureRef = useRef(null);
  const chefAgenceSignatureRef = useRef(null);
  const [replacementOptions, setReplacementOptions] = useState([]);
  const [isLoadingReplacements, setIsLoadingReplacements] = useState(false);
  const [pdfDownloadingId, setPdfDownloadingId] = useState(null);

  // Charger les données initiales
  useEffect(() => {
    loadInitialData();
  }, []);

  // Les photos concernent un terminal : on repart de zéro si on en change.
  useEffect(() => {
    clearPhotos();
    photoUrlsRef.current = [];
  }, [form.terminal, clearPhotos]);

  // Charger les terminaux quand l'agence change
  useEffect(() => {
    if (form.agence) {
      loadTerminaux(form.agence);
    } else {
      setTerminaux([]);
    }
  }, [form.agence]);

  useEffect(() => {
    if (form.agence) {
      loadRecentInterventions();
    } else {
      setRecentInterventions([]);
      setIsRecentInterventionsLoading(false);
    }
  }, [form.agence, form.terminal, form.sousEnsemble, terminaux]);

  useEffect(() => {
    if (form.agence) {
      loadChefAgence(form.agence);
    } else {
      setChefAgence(null);
    }
  }, [form.agence, agences]);

  useEffect(() => {
    if (form.sousEnsemble && form.terminal) {
      loadReplacementOptions();
    } else {
      setReplacementOptions([]);
    }
  }, [form.sousEnsemble, form.terminal]);

  const loadInitialData = async () => {
    setIsLoading(true);
    try {
      // Les 5 jeux de données sont indépendants : on les charge en parallèle
      // plutôt qu'en série pour ne payer qu'un seul aller-retour réseau.
      const [
        regionsResponse,
        { data: agencesData, error: agencesError },
        { data: secteursData },
        { data: pannesData, error: pannesError },
        { data: interventionsData, error: interventionsError },
        { data: piecesData, error: piecesError },
      ] = await Promise.all([
        // Régions depuis la table dédiée
        fetchRegions(),
        // Agences
        cachedQuery(
          'maintenance:agences',
          () => supabase
            .from('agences')
            .select('id, nom, nbreTerminaux, codePDV, region, secteur, latitude, longitude')
            .eq('is_current', true)
            .order('nom', { ascending: true }),
        ),
        // Secteurs (table dédiée)
        fetchSecteurs(),
        // Codes de pannes
        cachedQuery(
          'maintenance:codes_pannes',
          () => supabase
            .from('codes_pannes')
            .select('*')
            .order('code', { ascending: true }),
        ),
        // Codes d'interventions
        cachedQuery(
          'maintenance:codes_interventions',
          () => supabase
            .from('codes_interventions')
            .select('*')
            .order('code', { ascending: true }),
        ),
        // Pièces de rechange (stock > 0)
        cachedQuery(
          'maintenance:pieces_rechange',
          () => supabase
            .from('pieces_rechange')
            .select('*')
            .gt('stock_disponible', 0)
            .order('nom', { ascending: true }),
        ),
      ]);

      if (!regionsResponse.error) setRegions(regionsResponse.data || []);
      setSecteurs(secteursData || []);

      if (agencesError) {
        if (!isSupabaseAuthError(agencesError)) {
          toast({ title: 'Erreur', description: 'Impossible de charger les agences', variant: 'destructive' });
        }
      } else {
        setAgences(agencesData || []);
      }

      if (pannesError) {
        toast({ title: 'Erreur', description: 'Impossible de charger les codes de pannes', variant: 'destructive' });
      } else {
        setCodesPannes(pannesData || []);
      }

      if (interventionsError) {
        toast({ title: 'Erreur', description: "Impossible de charger les codes d'interventions", variant: 'destructive' });
      } else {
        setCodesInterventions(interventionsData || []);
      }

      if (piecesError) {
        toast({ title: 'Erreur', description: 'Impossible de charger les pièces de rechange', variant: 'destructive' });
      } else {
        setPiecesRechange(piecesData || []);
      }

    } catch (error) {
      toast({ title: 'Erreur', description: 'Erreur lors du chargement des données', variant: 'destructive' });
      console.error('Erreur de chargement:', error);
    }
    setIsLoading(false);
  };

  const loadTerminaux = async (agenceId) => {
    const agence = agences.find((item) => String(item.id) === String(agenceId));
    const terminalSelect = 'id, reference, type_terminal, position, statut, adresse_ip, agence_id, imprimante_reference, lecteur_reference, ecran_reference, afficheur_reference, buc_reference, carrosserie_reference, alimentation_reference, bouton_marche_arret_reference, afficheur_terminal_reference, circuit_afficheur_client_reference, circuit_bac_uc_reference, carte_mere_bac_uc_reference, ssd_reference';

    try {
      let { data, error } = await cachedQuery(
        `maintenance:terminaux:${agenceId}`,
        () => publicSupabase
          .from('terminaux')
          .select(terminalSelect)
          .eq('agence_id', agenceId)
          .order('reference', { ascending: true }),
      );

      if (!error && (!data || data.length === 0) && agence?.codePDV) {
        const { data: agencyVersions, error: agencyVersionsError } = await publicSupabase
          .from('agences')
          .select('id, codePDV')
          .eq('codePDV', agence.codePDV);

        if (!agencyVersionsError) {
          const agencyIds = (agencyVersions || []).map((item) => item.id).filter(Boolean);

          if (agencyIds.length > 0) {
            const fallbackResult = await publicSupabase
              .from('terminaux')
              .select(terminalSelect)
              .in('agence_id', agencyIds)
              .order('reference', { ascending: true });

            data = fallbackResult.data;
            error = fallbackResult.error;
          }
        }
      }
      
      if (error) {
        toast({ title: 'Erreur', description: 'Impossible de charger les terminaux', variant: 'destructive' });
        setTerminaux([]);
      } else {
        setTerminaux(data || []);
      }
    } catch (error) {
      toast({ title: 'Erreur', description: 'Erreur lors du chargement des terminaux', variant: 'destructive' });
      setTerminaux([]);
    }
  };

  const loadRecentInterventions = async () => {
    if (!form.agence) {
      setRecentInterventions([]);
      return;
    }

    setIsRecentInterventionsLoading(true);

    try {
      let terminalRecords = [];

      if (form.terminal) {
        const selectedTerminal = terminaux.find((terminal) => String(terminal.id) === String(form.terminal));

        if (selectedTerminal) {
          terminalRecords = [selectedTerminal];
        } else {
          const { data: terminalData, error: terminalError } = await publicSupabase
            .from('terminaux')
            .select('id, reference')
            .eq('id', form.terminal);

          if (terminalError) {
            throw terminalError;
          }

          terminalRecords = terminalData || [];
        }
      } else if (terminaux.length > 0) {
        terminalRecords = terminaux;
      } else {
        const { data: terminalData, error: terminalError } = await publicSupabase
          .from('terminaux')
          .select('id, reference')
          .eq('agence_id', form.agence);

        if (terminalError) {
          throw terminalError;
        }

        terminalRecords = terminalData || [];
      }

      const terminalIds = terminalRecords.map((terminal) => terminal.id);

      if (terminalIds.length === 0) {
        setRecentInterventions([]);
        return;
      }

      let query = supabase
        .from('interventions_maintenance')
        .select('id, terminal_id, type_intervention, sous_ensemble, code_panne_id, code_intervention_id, commentaire, statut, date_intervention, date_fin')
        .in('terminal_id', terminalIds)
        .order('date_intervention', { ascending: false })
        .limit(10);

      if (form.sousEnsemble) {
        query = query.eq('sous_ensemble', form.sousEnsemble);
      }

      const { data, error } = await query;

      if (error) {
        throw error;
      }

      const terminalReferenceById = terminalRecords.reduce((acc, terminal) => {
        acc[String(terminal.id)] = terminal.reference;
        return acc;
      }, {});

      setRecentInterventions(
        (data || []).map((intervention) => ({
          ...intervention,
          terminal_reference: terminalReferenceById[String(intervention.terminal_id)] || `Terminal #${intervention.terminal_id}`,
        }))
      );
    } catch (error) {
      // Hors-ligne : ce panneau secondaire reste simplement vide, sans alerte rouge.
      if (typeof navigator === 'undefined' || navigator.onLine) {
        toast({
          title: 'Erreur',
          description: 'Impossible de charger les dernières interventions',
          variant: 'destructive',
        });
      }
      console.error('Erreur chargement interventions récentes:', error);
      setRecentInterventions([]);
    } finally {
      setIsRecentInterventionsLoading(false);
    }
  };

  const loadChefAgence = async (agenceId) => {
    const agence = agences.find((item) => String(item.id) === String(agenceId));

    if (!agence) {
      setChefAgence(null);
      return;
    }

    try {
      let chef = null;

      if (agence.codePDV) {
        const chefByCodePdv = await cachedQuery(
          `maintenance:chef-agence:codepdv:${agence.codePDV}`,
          () => publicSupabase
            .from('chefs_agence')
            .select('id, matricule, nom, prenom, agenceEnCharge, codePDV, is_current')
            .eq('codePDV', agence.codePDV)
            .eq('is_current', true)
            .limit(1),
        );

        if (chefByCodePdv.error) {
          throw chefByCodePdv.error;
        }

        chef = chefByCodePdv.data?.[0] || null;
      }

      if (!chef) {
        const { data, error } = await cachedQuery(
          `maintenance:chef-agence:nom:${agence.nom}`,
          () => publicSupabase
            .from('chefs_agence')
            .select('id, matricule, nom, prenom, agenceEnCharge, codePDV, is_current')
            .eq('agenceEnCharge', agence.nom)
            .eq('is_current', true)
            .limit(1),
        );

        if (error) {
          throw error;
        }

        chef = data?.[0] || null;
      }

      if (!chef && agence.codePDV) {
        const { data: agencyVersions, error: agencyVersionsError } = await publicSupabase
          .from('agences')
          .select('nom')
          .eq('codePDV', agence.codePDV)
          .order('is_current', { ascending: false });

        if (!agencyVersionsError) {
          const agencyNames = [...new Set((agencyVersions || []).map((item) => item.nom).filter(Boolean))];

          if (agencyNames.length > 0) {
            const chefByHistoricalNames = await publicSupabase
              .from('chefs_agence')
              .select('id, matricule, nom, prenom, agenceEnCharge, codePDV, is_current')
              .in('agenceEnCharge', agencyNames)
              .eq('is_current', true)
              .limit(1);

            if (chefByHistoricalNames.error) {
              throw chefByHistoricalNames.error;
            }

            chef = chefByHistoricalNames.data?.[0] || null;
          }
        }
      }

      setChefAgence(chef);
    } catch (error) {
      console.error("Erreur chargement chef d'agence:", error);
      setChefAgence(null);
    }
  };

  const loadReplacementOptions = async () => {
    const terminal = terminaux.find((t) => String(t.id) === form.terminal);
    if (!terminal || !form.sousEnsemble) {
      setReplacementOptions([]);
      return;
    }

    const fieldConfigs = [
      { type: 'imprimante', field: 'imprimante_reference', table: 'equipments_imprimantes', label: 'Imprimante' },
      { type: 'lecteur', field: 'lecteur_reference', table: 'equipments_lecteurs', label: 'Lecteur' },
      { type: 'ecran', field: 'ecran_reference', table: 'equipments_ecrans', label: 'Écran' },
      { type: 'afficheur', field: 'afficheur_reference', table: 'equipments_afficheurs', label: 'Afficheur client' },
      { type: 'buc', field: 'buc_reference', table: 'equipments_bucs', label: 'BUC' },
      { type: 'carrosserie', field: 'carrosserie_reference', table: 'equipments_carrosseries', label: 'Carrosserie' },
      { type: 'alimentation', field: 'alimentation_reference', table: 'equipments_alimentations', label: 'Alimentation' },
      { type: 'bouton_marche_arret', field: 'bouton_marche_arret_reference', table: 'equipments_boutons_marche_arret', label: 'Bouton marche/arrêt' },
      { type: 'afficheur_terminal', field: 'afficheur_terminal_reference', table: 'equipments_afficheurs_terminal', label: 'Afficheur' },
      { type: 'circuit_afficheur_client', field: 'circuit_afficheur_client_reference', table: 'equipments_circuits_afficheur_client', label: 'Circuit afficheur client' },
      { type: 'circuit_bac_uc', field: 'circuit_bac_uc_reference', table: 'equipments_circuits_bac_uc', label: 'Circuit BAC UC' },
      { type: 'carte_mere_bac_uc', field: 'carte_mere_bac_uc_reference', table: 'equipments_cartes_meres_bac_uc', label: 'Carte mère BAC UC' },
      { type: 'ssd', field: 'ssd_reference', table: 'equipments_ssd', label: 'SSD' },
    ];
    const selectedConfig = fieldConfigs.find((config) => terminal[config.field] === form.sousEnsemble);
    const type = selectedConfig?.type || null;

    if (!type) {
      setReplacementOptions([]);
      return;
    }

    const normalizeRef = (v) => String(v ?? '').trim().toLowerCase();

    setIsLoadingReplacements(true);
    try {
      // Récupérer toutes les références déjà assignées à d'autres terminaux (tous agences confondus)
      const { data: autresTerminaux, error: termError } = await supabase
        .from('terminaux')
        .select('id, imprimante_reference, lecteur_reference, ecran_reference, afficheur_reference, buc_reference, carrosserie_reference, alimentation_reference, bouton_marche_arret_reference, afficheur_terminal_reference, circuit_afficheur_client_reference, circuit_bac_uc_reference, carte_mere_bac_uc_reference, ssd_reference')
        .neq('id', terminal.id);

      if (termError) console.error('Erreur filtre terminaux:', termError);

      const refField = selectedConfig.field;
      const refsAssignees = new Set(
        (autresTerminaux || [])
          .map((t) => normalizeRef(t[refField]))
          .filter(Boolean)
      );

      const { data, error } = await supabase
        .from(selectedConfig.table)
        .select('reference, modele, statut')
        .order('reference', { ascending: true });

      if (!error) {
        const available = (data || []).filter((e) => {
          const s = normalizeMaintenanceText(e.statut ?? '');
          const isBlocked = s === 'en panne' || s === 'hors service' || s === 'en maintenance';
          const isAssigned = refsAssignees.has(normalizeRef(e.reference));
          const isCurrent = normalizeRef(e.reference) === normalizeRef(form.sousEnsemble);
          return !isBlocked && !isAssigned && !isCurrent;
        });
        setReplacementOptions(
          available.map((e) => ({
            value: e.reference,
            label: `${e.reference}${e.modele ? ` - ${e.modele}` : ''}`,
          }))
        );
      } else {
        setReplacementOptions([]);
      }
    } catch (err) {
      console.error('Erreur chargement sous-ensembles disponibles:', err);
      setReplacementOptions([]);
    } finally {
      setIsLoadingReplacements(false);
    }
  };

  // Obtenir les sous-ensembles du terminal sélectionné
  const getSousEnsembles = () => {
    const terminal = terminaux.find(t => String(t.id) === form.terminal);
    if (!terminal) return [];
    
    const sousEnsembles = [];
    if (terminal.imprimante_reference) {
      sousEnsembles.push({ value: terminal.imprimante_reference, label: `Imprimante - ${terminal.imprimante_reference}` });
    }
    if (terminal.lecteur_reference) {
      sousEnsembles.push({ value: terminal.lecteur_reference, label: `Lecteur - ${terminal.lecteur_reference}` });
    }
    if (terminal.ecran_reference) {
      sousEnsembles.push({ value: terminal.ecran_reference, label: `Écran - ${terminal.ecran_reference}` });
    }
    if (terminal.afficheur_reference) {
      sousEnsembles.push({ value: terminal.afficheur_reference, label: `Afficheur client - ${terminal.afficheur_reference}` });
    }
    if (terminal.buc_reference) {
      sousEnsembles.push({ value: terminal.buc_reference, label: `BUC - ${terminal.buc_reference}` });
    }
    if (terminal.carrosserie_reference) {
      sousEnsembles.push({ value: terminal.carrosserie_reference, label: `Carrosserie - ${terminal.carrosserie_reference}` });
    }
    if (terminal.alimentation_reference) {
      sousEnsembles.push({ value: terminal.alimentation_reference, label: `Alimentation - ${terminal.alimentation_reference}` });
    }
    if (terminal.bouton_marche_arret_reference) {
      sousEnsembles.push({ value: terminal.bouton_marche_arret_reference, label: `Bouton marche/arrêt - ${terminal.bouton_marche_arret_reference}` });
    }
    if (terminal.afficheur_terminal_reference) {
      sousEnsembles.push({ value: terminal.afficheur_terminal_reference, label: `Afficheur - ${terminal.afficheur_terminal_reference}` });
    }
    if (terminal.circuit_afficheur_client_reference) {
      sousEnsembles.push({ value: terminal.circuit_afficheur_client_reference, label: `Circuit afficheur client - ${terminal.circuit_afficheur_client_reference}` });
    }
    if (terminal.circuit_bac_uc_reference) {
      sousEnsembles.push({ value: terminal.circuit_bac_uc_reference, label: `Circuit BAC UC - ${terminal.circuit_bac_uc_reference}` });
    }
    if (terminal.carte_mere_bac_uc_reference) {
      sousEnsembles.push({ value: terminal.carte_mere_bac_uc_reference, label: `Carte mère BAC UC - ${terminal.carte_mere_bac_uc_reference}` });
    }
    if (terminal.ssd_reference) {
      sousEnsembles.push({ value: terminal.ssd_reference, label: `SSD - ${terminal.ssd_reference}` });
    }

    return sousEnsembles;
  };

  const clearValidationDraft = () => {
    setTechnicienSignature(null);
    setChefAgenceSignature(null);
    setSavedInterventionId(null);
    setSavedInterventionIds([]);
    setSavedValidationFile(null);
    technicienSignatureRef.current?.clear();
    chefAgenceSignatureRef.current?.clear();
  };

  const handleChange = (field) => (value) => {
    if (form[field] !== value) {
      clearValidationDraft();
    }

    setForm((p) => {
      const updated = { ...p, [field]: value };
      if (field === 'region') {
        updated.agence = '';
        updated.terminal = '';
        updated.sousEnsemble = '';
        setInterventionItems([]);
      }
      if (field === 'agence') {
        updated.terminal = '';
        updated.sousEnsemble = '';
        setInterventionItems([]);
      }
      if (field === 'terminal') {
        updated.sousEnsemble = '';
        setInterventionItems([]);
      }
      // Le code panne (curative) et le code d'intervention (préventive) viennent de
      // listes différentes : on réinitialise le code (et la description) au changement.
      if (field === 'typeIntervention') {
        updated.code = '';
        updated.panne = '';
        setInterventionItems([]);
      }
      return updated;
    });
  };

  const handleReplacementSelect = (value) => {
    handleChange('remplacement')(value);
  };

  // Préparer les options pour les Combobox
  const regionsOptions = buildRegionOptions(
    regions.length > 0
      ? regions
      : agences.filter((a) => a.region).map((a) => ({ nom: a.region, codeRegion: '' }))
  );

  const filteredAgences = (form.region
    ? agences.filter((agence) => normalizeRegionText(agence.region) === normalizeRegionText(form.region))
    : agences
  ).filter((agence) => !form.secteur || normalizeRegionText(agence.secteur) === normalizeRegionText(form.secteur));

  // Secteurs disponibles pour la région choisie (depuis la table secteurs)
  const secteurOptions = buildSecteurOptions(secteurs, { region: form.region || null });

  const agencesOptions = filteredAgences.map(a => ({
    value: String(a.id),
    label: `${a.nom} (${a.nbreTerminaux} terminaux)`
  }));

  const terminauxOptions = terminaux.map(t => ({
    value: String(t.id),
    label: `${t.reference} - ${t.type_terminal} - ${t.position || 'Position non définie'}`
  }));

  const sousEnsemblesOptions = getSousEnsembles();

  const codesPannesOptions = codesPannes.map(c => ({
    // Assurer que la valeur est une chaîne pour éviter les problèmes de comparaison
    value: String(c.code),
    label: `${c.code} - ${c.libelle}`
  }));

  const codesInterventionsOptions = codesInterventions.map(c => ({
    value: String(c.code),
    label: `${c.code} - ${c.libelle}`
  }));

  const formatInterventionDate = (dateValue) => {
    if (!dateValue) {
      return 'N/A';
    }

    return new Intl.DateTimeFormat(appLocale(), {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(dateValue));
  };

  const getInterventionCodeLabel = (intervention) => {
    if (intervention.type_intervention === 'curative') {
      const codePanne = codesPannes.find((item) => String(item.id) === String(intervention.code_panne_id));
      return codePanne ? `${codePanne.code} - ${codePanne.libelle}` : 'N/A';
    }

    const codeIntervention = codesInterventions.find((item) => String(item.id) === String(intervention.code_intervention_id));
    return codeIntervention ? `${codeIntervention.code} - ${codeIntervention.libelle}` : 'N/A';
  };

  const getInterventionTypeLabel = (type) => (
    type === 'curative' ? 'Curative' : 'Préventive'
  );

  const selectedAgence = agences.find(a => String(a.id) === form.agence);
  const selectedTerminal = terminaux.find(t => String(t.id) === form.terminal);
  const chefAgenceNomComplet = chefAgence ? `${chefAgence.prenom} ${chefAgence.nom}` : '';
  const validationReadyCount = [technicienSignature, chefAgenceSignature].filter(Boolean).length;
  const availableRegionsCount = regionsOptions.length;
  const availableAgencesCount = filteredAgences.length;
  const availableTerminauxCount = terminaux.length;
  const recentInterventionsCount = recentInterventions.length;
  const validationStatusText = chefAgence
    ? `${validationReadyCount}/2 signatures validées`
    : "Chef d'agence non associé";

  const formatValidationDate = (dateValue = new Date()) =>
    new Intl.DateTimeFormat(appLocale(), {
      dateStyle: 'full',
      timeStyle: 'short',
    }).format(new Date(dateValue));

  const getInterventionCodeLabelFromData = (interventionData = form) => {
    if (interventionData.typeIntervention === 'curative') {
      const codePanne = codesPannes.find(
        (item) => String(item.code).toLowerCase() === String(interventionData.code).trim().toLowerCase()
      );
      return codePanne ? `${codePanne.code} - ${codePanne.libelle}` : interventionData.code || 'N/A';
    }

    const codeIntervention = codesInterventions.find(
      (item) => String(item.code).toLowerCase() === String(interventionData.code).trim().toLowerCase()
    );
    return codeIntervention ? `${codeIntervention.code} - ${codeIntervention.libelle}` : interventionData.code || 'N/A';
  };

  const getCurrentInterventionCodeLabel = () => getInterventionCodeLabelFromData(form);

  const getInterventionDetailFromData = (interventionData = form) => {
    const isCurative = interventionData.typeIntervention === 'curative';
    return {
      detailLabel: isCurative ? 'Description panne' : 'Traitement',
      detailValue: isCurative ? (interventionData.panne || 'N/A') : 'Maintenance préventive',
      remplacementValue: interventionData.remplace === 'oui' ? (interventionData.remplacement || 'N/A') : 'Aucun remplacement',
    };
  };

  const buildInterventionItem = (interventionData = form, { showToast = false } = {}) => {
    if (!interventionData.terminal || !interventionData.sousEnsemble) {
      if (showToast) {
        toast({ title: 'Sous-ensemble requis', description: 'Choisissez le sous-ensemble à traiter.', variant: 'destructive' });
      }
      return null;
    }

    if (!interventionData.code) {
      if (showToast) {
        toast({ title: 'Code requis', description: "Choisissez un code d'intervention ou un code panne.", variant: 'destructive' });
      }
      return null;
    }

    if (interventionData.typeIntervention === 'curative' && !String(interventionData.panne || '').trim()) {
      if (showToast) {
        toast({ title: 'Description requise', description: 'Décrivez la panne constatée pour ce sous-ensemble.', variant: 'destructive' });
      }
      return null;
    }

    if (interventionData.remplace === 'oui' && !interventionData.remplacement) {
      if (showToast) {
        toast({ title: 'Remplacement requis', description: 'Choisissez la référence de remplacement.', variant: 'destructive' });
      }
      return null;
    }

    const detail = getInterventionDetailFromData(interventionData);
    const sousEnsembleLabel = sousEnsemblesOptions.find((option) => option.value === interventionData.sousEnsemble)?.label || interventionData.sousEnsemble;

    return {
      localId: `${interventionData.sousEnsemble}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      region: interventionData.region,
      agence: interventionData.agence,
      terminal: interventionData.terminal,
      sousEnsemble: interventionData.sousEnsemble,
      sousEnsembleLabel,
      typeIntervention: interventionData.typeIntervention,
      typeLabel: getInterventionTypeLabel(interventionData.typeIntervention),
      code: interventionData.code,
      codeLabel: getInterventionCodeLabelFromData(interventionData),
      panne: interventionData.panne,
      piece: interventionData.piece,
      commentaire: interventionData.commentaire,
      remplace: interventionData.remplace,
      remplacement: interventionData.remplacement,
      ...detail,
    };
  };

  // Préventif : construit automatiquement une ligne pour CHAQUE sous-ensemble du
  // terminal, toutes avec le même code d'intervention choisi.
  const buildPreventiveItems = ({ showToast = false } = {}) => {
    if (!form.terminal) {
      if (showToast) toast({ title: 'Terminal requis', description: "Sélectionnez d'abord un terminal.", variant: 'destructive' });
      return [];
    }
    if (!form.code) {
      if (showToast) toast({ title: "Code d'intervention requis", description: "Choisissez le code d'intervention préventive.", variant: 'destructive' });
      return [];
    }
    const options = getSousEnsembles();
    if (!options.length) {
      if (showToast) toast({ title: 'Aucun sous-ensemble', description: "Ce terminal n'a aucun sous-ensemble enregistré.", variant: 'destructive' });
      return [];
    }
    return options
      .map((opt) => buildInterventionItem({
        ...form,
        sousEnsemble: opt.value,
        typeIntervention: 'preventive',
        panne: '',
        remplace: 'non',
        remplacement: '',
      }))
      .filter(Boolean);
  };

  const getValidationInterventionItems = () => {
    if (interventionItems.length > 0) {
      return interventionItems;
    }

    const currentItem = buildInterventionItem(form);
    return currentItem ? [currentItem] : [];
  };

  const isSousEnsembleAlreadyPrepared = (sousEnsemble) =>
    interventionItems.some((item) => String(item.sousEnsemble) === String(sousEnsemble));

  const notifyDuplicateSousEnsemble = (sousEnsemble) => {
    toast({
      title: 'Sous-ensemble déjà traité',
      description: `${sousEnsemble} est déjà présent dans cette intervention. Retirez la ligne existante pour la refaire.`,
      variant: 'destructive',
    });
  };

  const handleAddInterventionItem = () => {
    const item = buildInterventionItem(form, { showToast: true });
    if (!item) return;

    if (isSousEnsembleAlreadyPrepared(item.sousEnsemble)) {
      notifyDuplicateSousEnsemble(item.sousEnsemble);
      return;
    }

    setInterventionItems((previousItems) => [...previousItems, item]);

    clearValidationDraft();
    setForm((previous) => ({
      ...previous,
      sousEnsemble: '',
      code: '',
      panne: '',
      piece: '',
      commentaire: '',
      remplace: 'non',
      remplacement: '',
    }));

    toast({
      title: 'Intervention ajoutée',
      description: `${item.sousEnsemble} est prêt pour la validation finale.`,
      className: 'bg-primary text-primary-foreground',
    });
  };

  const handleRemoveInterventionItem = (localId) => {
    clearValidationDraft();
    setInterventionItems((previousItems) => previousItems.filter((item) => item.localId !== localId));
  };

  const handleGoToValidation = () => {
    // Préventif : on inclut automatiquement TOUS les sous-ensembles du terminal.
    if (form.typeIntervention === 'preventive') {
      const items = buildPreventiveItems({ showToast: true });
      if (!items.length) return;
      setInterventionItems(items);
      setStep(3);
      return;
    }

    if (interventionItems.length > 0) {
      const hasDraft = Boolean(form.sousEnsemble || form.code || form.panne || form.piece || form.commentaire || form.remplacement);
      if (!hasDraft) {
        setStep(3);
        return;
      }
    }

    const item = buildInterventionItem(form, { showToast: true });
    if (!item) {
      return;
    }

    if (isSousEnsembleAlreadyPrepared(item.sousEnsemble)) {
      notifyDuplicateSousEnsemble(item.sousEnsemble);
      return;
    }

    setInterventionItems((previousItems) => [...previousItems, item]);
    setStep(3);
  };

  const getValidationFileBaseName = () => {
    const agencySlug = slugify(selectedAgence?.nom || 'agence');
    const technicienSlug = slugify(`${technicien?.prenom || ''}-${technicien?.nom || ''}`) || 'technicien';
    const chefSlug = slugify(chefAgenceNomComplet) || 'chef-agence';
    return `validation_intervention_${agencySlug}_${technicienSlug}_${chefSlug}_${Date.now()}`;
  };

  const buildValidationHtml = (interventionId, p = null) => {
    const validationItems = p?.interventions || (p ? [{
      localId: 'historique',
      sousEnsemble: p.sousEnsemble,
      typeLabel: p.typeLabel,
      codeLabel: p.codeLabel,
      detailValue: p.detailValue,
      remplacementValue: p.remplacementValue,
      commentaire: p.commentValue,
    }] : getValidationInterventionItems());
    const firstItem       = validationItems[0] || buildInterventionItem(form) || {};
    const typeLabel       = p ? p.typeLabel       : (validationItems.length > 1 ? `${validationItems.length} interventions` : (firstItem.typeLabel || getInterventionTypeLabel(form.typeIntervention)));
    const codeLabel       = p ? p.codeLabel       : (validationItems.length > 1 ? `${validationItems.length} codes` : (firstItem.codeLabel || getCurrentInterventionCodeLabel()));
    const validationDate  = p ? p.validationDate  : formatValidationDate();
    const detailLabel     = p ? p.detailLabel     : (firstItem.detailLabel || (form.typeIntervention === 'curative' ? 'Description panne' : 'Traitement'));
    const detailValue     = p ? p.detailValue     : (firstItem.detailValue || (form.typeIntervention === 'curative' ? (form.panne || 'N/A') : 'Maintenance préventive'));
    const remplacementValue = p ? p.remplacementValue : (validationItems.length > 1 ? `${validationItems.filter((item) => item.remplace === 'oui').length} remplacement(s)` : (firstItem.remplacementValue || 'Aucun remplacement'));
    const commentValue    = p ? p.commentValue    : (firstItem.commentaire || form.commentaire || 'Aucun commentaire');
    const validationState = p ? p.validationState : (validationReadyCount === 2 ? 'Validation complete' : 'Validation en cours');
    const technicienName  = p ? p.technicienName  : (`${technicien?.prenom || ''} ${technicien?.nom || ''}`.trim() || 'N/A');
    const techMatricule   = p ? p.techMatricule   : (technicien?.matricule || 'Sans matricule');
    const chefAgenceName  = p ? p.chefAgenceName  : (chefAgenceNomComplet || 'N/A');
    const chefRef         = p ? p.chefRef         : (chefAgence?.matricule || chefAgence?.codePDV || 'Aucune reference');
    const agenceNom       = p ? p.agenceNom       : (selectedAgence?.nom || 'N/A');
    const terminalRef     = p ? p.terminalRef     : (selectedTerminal?.reference || 'N/A');
    const sousEnsemble    = p ? p.sousEnsemble    : (validationItems.length > 1 ? `${validationItems.length} sous-ensembles` : (firstItem.sousEnsemble || form.sousEnsemble || 'N/A'));
    const techSig         = p ? p.techSig         : technicienSignature;
    const chefSig         = p ? p.chefSig         : chefAgenceSignature;
    const photoList       = p ? (p.photos || [])  : photoUrlsRef.current;
    const interventionRows = validationItems.map((item, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${escapeHtml(item.sousEnsemble || 'N/A')}</td>
                <td>${escapeHtml(item.typeLabel || getInterventionTypeLabel(item.typeIntervention))}</td>
                <td>${escapeHtml(item.codeLabel || item.code || 'N/A')}</td>
                <td>${escapeHtml(item.detailValue || 'N/A')}</td>
                <td>${escapeHtml(item.remplacementValue || 'Aucun remplacement')}</td>
                <td>${escapeHtml(item.commentaire || 'Aucun commentaire')}</td>
              </tr>
            `).join('');

    return translateHtml(`<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Validation intervention maintenance</title>
    <style>
      @page {
        size: A4;
        margin: 10mm;
      }

      * {
        box-sizing: border-box;
      }

      html, body {
        margin: 0;
        padding: 0;
        background: #eef3f8;
        color: #0f172a;
        font-family: "Segoe UI", Arial, sans-serif;
        font-size: 13px;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }

      body {
        padding: 14px;
      }

      .page {
        max-width: 860px;
        margin: 0 auto;
        background: #ffffff;
        border: 1px solid #d7e0ea;
        border-radius: 16px;
        overflow: hidden;
        box-shadow: 0 12px 32px rgba(15, 23, 42, 0.10);
      }

      .hero {
        padding: 16px 20px;
        background:
          radial-gradient(circle at top right, rgba(14, 165, 233, 0.18), transparent 26%),
          linear-gradient(135deg, #0f766e 0%, #14532d 100%);
        color: #ffffff;
      }

      .hero-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 12px;
      }

      .brand {
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.22em;
        text-transform: uppercase;
        opacity: 0.92;
      }

      .status-badge {
        display: inline-flex;
        align-items: center;
        border: 1px solid rgba(255, 255, 255, 0.28);
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 11px;
        font-weight: 700;
        background: rgba(255, 255, 255, 0.14);
      }

      .hero-grid {
        display: grid;
        grid-template-columns: 1.5fr 1fr;
        gap: 14px;
        align-items: center;
      }

      .eyebrow {
        margin: 0 0 4px;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.18em;
        text-transform: uppercase;
        opacity: 0.80;
      }

      .hero-title {
        margin: 0;
        font-size: 20px;
        line-height: 1.15;
        letter-spacing: -0.01em;
      }

      .hero-subtitle {
        margin: 6px 0 0;
        font-size: 11px;
        line-height: 1.55;
        color: rgba(255, 255, 255, 0.82);
      }

      .hero-meta {
        display: grid;
        gap: 6px;
      }

      .hero-meta-card {
        border-radius: 10px;
        padding: 7px 11px;
        background: rgba(255, 255, 255, 0.12);
        border: 1px solid rgba(255, 255, 255, 0.18);
      }

      .hero-meta-label {
        display: block;
        margin-bottom: 2px;
        font-size: 9px;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        color: rgba(255, 255, 255, 0.75);
      }

      .hero-meta-value {
        font-size: 12px;
        font-weight: 700;
        color: #ffffff;
      }

      .content {
        padding: 16px 20px 20px;
      }

      .summary-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px;
        margin-bottom: 14px;
      }

      .summary-card {
        border: 1px solid #dbe5ef;
        border-radius: 12px;
        padding: 10px 12px;
        background: linear-gradient(180deg, #ffffff 0%, #f8fbff 100%);
      }

      .summary-label {
        margin: 0 0 4px;
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: #64748b;
      }

      .summary-value {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
        line-height: 1.35;
        color: #0f172a;
      }

      .layout {
        display: grid;
        grid-template-columns: 1.42fr 0.98fr;
        gap: 12px;
        margin-bottom: 12px;
      }

      .panel {
        border: 1px solid #dbe5ef;
        border-radius: 14px;
        padding: 14px;
        background: #ffffff;
      }

      .panel-title {
        margin: 0 0 2px;
        font-size: 14px;
        font-weight: 700;
        color: #0f766e;
      }

      .panel-subtitle {
        margin: 0 0 10px;
        font-size: 11px;
        line-height: 1.5;
        color: #64748b;
      }

      .info-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }

      .info-card {
        border: 1px solid #dbe5ef;
        border-radius: 10px;
        padding: 9px 11px;
        background: #f8fafc;
      }

      .info-card.wide {
        grid-column: 1 / -1;
      }

      .info-label {
        margin: 0 0 3px;
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: #64748b;
      }

      .info-value {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
        line-height: 1.45;
        color: #0f172a;
      }

      .participants {
        display: grid;
        gap: 8px;
      }

      .participant {
        border: 1px solid #dbe5ef;
        border-radius: 10px;
        padding: 9px 12px;
        background: #f8fafc;
      }

      .participant-role {
        margin: 0 0 3px;
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: #64748b;
      }

      .participant-name {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
        color: #0f172a;
      }

      .participant-meta {
        margin: 2px 0 0;
        font-size: 11px;
        color: #64748b;
      }

      .participant-state {
        margin-top: 6px;
        display: inline-flex;
        border-radius: 999px;
        padding: 3px 8px;
        font-size: 10px;
        font-weight: 700;
        background: #dcfce7;
        color: #166534;
      }

      .participant-state.pending {
        background: #fef3c7;
        color: #92400e;
      }

      .detail-panel {
        margin-bottom: 12px;
      }

      .signatures {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }

      .signature-box {
        border: 1px solid #dbe5ef;
        border-radius: 14px;
        padding: 12px;
        background: linear-gradient(180deg, #ffffff 0%, #f9fbfd 100%);
        min-height: 160px;
      }

      .signature-title {
        margin: 0 0 2px;
        font-size: 13px;
        font-weight: 700;
        color: #0f766e;
      }

      .signature-subtitle {
        margin: 0 0 8px;
        font-size: 11px;
        color: #64748b;
      }

      .signature-visual {
        min-height: 120px;
        border: 1px dashed #cbd5e1;
        border-radius: 10px;
        background: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 8px;
      }

      .signature-visual img {
        display: block;
        width: 100%;
        max-height: 104px;
        object-fit: contain;
      }

      .signature-line {
        margin-top: 10px;
        padding-top: 8px;
        border-top: 1px solid #cbd5e1;
      }

      .signature-line .name {
        margin: 0;
        font-size: 12px;
        font-weight: 700;
        color: #0f172a;
      }

      .signature-line .role {
        margin: 2px 0 0;
        font-size: 11px;
        color: #64748b;
      }

      .footer {
        margin-top: 12px;
        display: flex;
        justify-content: space-between;
        gap: 12px;
        border-top: 1px solid #e2e8f0;
        padding-top: 10px;
        font-size: 10px;
        color: #64748b;
      }

      .intervention-table {
        width: 100%;
        table-layout: fixed;
        border-collapse: collapse;
        overflow: hidden;
        border-radius: 12px;
        border: 1px solid #dbe5ef;
        font-size: 11px;
      }

      .intervention-table th,
      .intervention-table td {
        border-bottom: 1px solid #e2e8f0;
        padding: 8px;
        text-align: left;
        vertical-align: top;
        word-break: break-word;
        overflow-wrap: anywhere;
      }

      .intervention-table th {
        background: #f1f5f9;
        color: #475569;
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
      }

      .intervention-table tr:last-child td {
        border-bottom: 0;
      }

      @media print {
        body {
          padding: 0;
          background: #ffffff;
        }

        .page {
          border: none;
          border-radius: 0;
          box-shadow: none;
        }
      }
    </style>
  </head>
  <body>
    <div class="page">
      <div class="hero">
        <div class="hero-top">
          <div class="brand">GPDV</div>
          <div class="status-badge">${escapeHtml(validationState)}</div>
        </div>

        <div class="hero-grid">
          <div>
            <p class="eyebrow">Maintenance Terminaux</p>
            <h1 class="hero-title">Fiche de Validation d'Intervention</h1>
            <p class="hero-subtitle">
              Document de cloture et de validation croisee entre le technicien de maintenance
              et le chef d'agence pour confirmer l'intervention realisee.
            </p>
          </div>

          <div class="hero-meta">
            <div class="hero-meta-card">
              <span class="hero-meta-label">Date de generation</span>
              <div class="hero-meta-value">${escapeHtml(validationDate)}</div>
            </div>
            <div class="hero-meta-card">
              <span class="hero-meta-label">Agence / Terminal</span>
              <div class="hero-meta-value">${escapeHtml(agenceNom)} / ${escapeHtml(terminalRef)}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="content">
        <div class="summary-grid">
          <div class="summary-card">
            <p class="summary-label">Type</p>
            <p class="summary-value">${escapeHtml(typeLabel)}</p>
          </div>
          <div class="summary-card">
            <p class="summary-label">Sous-ensemble</p>
            <p class="summary-value">${escapeHtml(sousEnsemble)}</p>
          </div>
          <div class="summary-card">
            <p class="summary-label">Code</p>
            <p class="summary-value">${escapeHtml(codeLabel)}</p>
          </div>
          <div class="summary-card">
            <p class="summary-label">Remplacement</p>
            <p class="summary-value">${escapeHtml(remplacementValue)}</p>
          </div>
        </div>

        <div class="layout">
          <div class="panel">
            <h2 class="panel-title">Contexte technique</h2>
            <p class="panel-subtitle">Synthese de l'intervention effectuee sur le terminal et le sous-ensemble concernes.</p>

            <div class="info-grid">
              <div class="info-card">
                <p class="info-label">Agence</p>
                <p class="info-value">${escapeHtml(agenceNom)}</p>
              </div>
              <div class="info-card">
                <p class="info-label">Terminal</p>
                <p class="info-value">${escapeHtml(terminalRef)}</p>
              </div>
              <div class="info-card">
                <p class="info-label">${escapeHtml(detailLabel)}</p>
                <p class="info-value">${escapeHtml(detailValue)}</p>
              </div>
              <div class="info-card">
                <p class="info-label">Date de validation</p>
                <p class="info-value">${escapeHtml(validationDate)}</p>
              </div>
              <div class="info-card wide">
                <p class="info-label">Commentaire</p>
                <p class="info-value">${escapeHtml(commentValue)}</p>
              </div>
            </div>
          </div>

          <div class="panel">
            <h2 class="panel-title">Acteurs de validation</h2>
            <p class="panel-subtitle">Responsables identifies pour la cloture et l'approbation de la fiche.</p>

            <div class="participants">
              <div class="participant">
                <p class="participant-role">Technicien</p>
                <p class="participant-name">${escapeHtml(technicienName)}</p>
                <p class="participant-meta">${escapeHtml(techMatricule)}</p>
                <div class="participant-state">Signature recueillie</div>
              </div>

              <div class="participant">
                <p class="participant-role">Chef d'agence</p>
                <p class="participant-name">${escapeHtml(chefAgenceName)}</p>
                <p class="participant-meta">${escapeHtml(chefRef)}</p>
                <div class="participant-state">Signature recueillie</div>
              </div>
            </div>
          </div>
        </div>

        <div class="panel detail-panel">
          <h2 class="panel-title">Interventions realisees</h2>
          <p class="panel-subtitle">Une ligne est archivee par sous-ensemble traite sur le terminal.</p>
          <table class="intervention-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Sous-ensemble</th>
                <th>Type</th>
                <th>Code</th>
                <th>Detail</th>
                <th>Remplacement</th>
                <th>Commentaire</th>
              </tr>
            </thead>
            <tbody>
              ${interventionRows || '<tr><td colspan="7">Aucune intervention detaillee.</td></tr>'}
            </tbody>
          </table>
        </div>

        ${photoList.length ? `<div class="panel detail-panel">
          <h2 class="panel-title">Photos</h2>
          <p class="panel-subtitle">${photoList.length} photo(s) jointe(s) a l'intervention.</p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            ${photoList.map((url, index) => `<img src="${escapeHtml(url)}" alt="Photo ${index + 1}" style="height:150px;max-width:48%;object-fit:contain;border:1px solid #cbd5e1;border-radius:8px;" />`).join('')}
          </div>
        </div>` : ''}

        <div class="panel detail-panel">
          <h2 class="panel-title">Validation et signatures</h2>
          <p class="panel-subtitle">Les deux parties ci-dessous confirment la conformite des informations portees sur cette fiche.</p>

          <div class="signatures">
            <div class="signature-box">
              <h3 class="signature-title">Signature du technicien</h3>
              <p class="signature-subtitle">Confirmation de la realisation de l'intervention</p>
              <div class="signature-visual">
                ${techSig ? `<img src="${techSig}" alt="Signature technicien" />` : '<span style="font-size:12px;color:#94a3b8;">Signature non disponible</span>'}
              </div>
              <div class="signature-line">
                <p class="name">${escapeHtml(technicienName)}</p>
                <p class="role">Technicien de maintenance</p>
              </div>
            </div>

            <div class="signature-box">
              <h3 class="signature-title">Signature du chef d'agence</h3>
              <p class="signature-subtitle">Approbation de la cloture et validation terrain</p>
              <div class="signature-visual">
                ${chefSig ? `<img src="${chefSig}" alt="Signature chef d'agence" />` : '<span style="font-size:12px;color:#94a3b8;">Signature non disponible</span>'}
              </div>
              <div class="signature-line">
                <p class="name">${escapeHtml(chefAgenceName)}</p>
                <p class="role">Chef d'agence</p>
              </div>
            </div>
          </div>
        </div>

        <div class="footer">
          <span>GPDV - Maintenance Terminaux</span>
          <span>Fiche de validation generee automatiquement</span>
        </div>
      </div>
    </div>
  </body>
</html>`);
  };

  const downloadHistoryPdf = async (intervention) => {
    setPdfDownloadingId(intervention.id);
    try {
      const [terminalRes, agenceRes] = await Promise.all([
        supabase.from('terminaux').select('id, reference, agence_id').eq('id', intervention.terminal_id).single(),
        supabase.from('agences').select('id, nom, codePDV').eq('id',
          (await supabase.from('terminaux').select('agence_id').eq('id', intervention.terminal_id).single()).data?.agence_id
        ).single(),
      ]);

      const terminal = terminalRes.data;
      const agence = agenceRes.data;

      let codeLabel = 'N/A';
      if (intervention.type_intervention === 'curative' && intervention.code_panne_id) {
        const { data: cp } = await supabase.from('codes_pannes').select('code, libelle').eq('id', intervention.code_panne_id).single();
        if (cp) codeLabel = `${cp.code} - ${cp.libelle}`;
      } else if (intervention.code_intervention_id) {
        const { data: ci } = await supabase.from('codes_interventions').select('code, libelle').eq('id', intervention.code_intervention_id).single();
        if (ci) codeLabel = `${ci.code} - ${ci.libelle}`;
      }

      let techName = 'N/A';
      let techMat = 'Sans matricule';
      if (intervention.technicien_id) {
        const { data: tech } = await supabase.from('techniciens').select('prenom, nom, matricule').eq('id', intervention.technicien_id).single();
        if (tech) { techName = `${tech.prenom} ${tech.nom}`.trim(); techMat = tech.matricule || 'Sans matricule'; }
      }

      let chefName = 'N/A';
      let chefRef = 'Aucune reference';
      if (agence) {
        let { data: chef } = await supabase.from('chefs_agence').select('id, matricule, nom, prenom, codePDV').eq('agenceEnCharge', agence.nom).eq('is_current', true).limit(1);
        if (!chef?.length && agence.codePDV) {
          ({ data: chef } = await supabase.from('chefs_agence').select('id, matricule, nom, prenom, codePDV').eq('codePDV', agence.codePDV).eq('is_current', true).limit(1));
        }
        if (chef?.[0]) {
          chefName = `${chef[0].prenom} ${chef[0].nom}`.trim();
          chefRef = chef[0].matricule || chef[0].codePDV || 'Aucune reference';
        }
      }

      const typeLabel = getInterventionTypeLabel(intervention.type_intervention);
      const isReplaced = intervention.equipement_remplace;
      const params = {
        typeLabel,
        codeLabel,
        validationDate: formatValidationDate(intervention.date_fin || intervention.date_intervention),
        detailLabel: intervention.type_intervention === 'curative' ? 'Description panne' : 'Traitement',
        detailValue: intervention.commentaire || 'N/A',
        remplacementValue: isReplaced ? (intervention.reference_remplacement || 'N/A') : 'Aucun remplacement',
        commentValue: intervention.commentaire || 'Aucun commentaire',
        validationState: 'Validation complete',
        technicienName: techName,
        techMatricule: techMat,
        chefAgenceName: chefName,
        chefRef,
        agenceNom: agence?.nom || 'N/A',
        terminalRef: terminal?.reference || intervention.terminal_reference || 'N/A',
        sousEnsemble: intervention.sous_ensemble || 'N/A',
        techSig: null,
        chefSig: null,
      };

      printHtmlContent(buildValidationHtml(intervention.id, params));
    } catch (error) {
      console.error('Erreur génération PDF historique:', error);
      toast({ title: 'Erreur', description: 'Impossible de générer le PDF de cette intervention', variant: 'destructive' });
    } finally {
      setPdfDownloadingId(null);
    }
  };

  // Applique le remplacement d'un sous-ensemble (terminal + équipements + entrée
  // en stock défectueux). Réutilisable pour chaque sous-ensemble d'une intervention.
  const applyReplacement = async (interventionData, interventionId) => {
    if (interventionData.remplace !== 'oui' || !interventionData.remplacement || !interventionData.sousEnsemble) return;
    const terminal = terminaux.find((t) => String(t.id) === String(interventionData.terminal));
    if (!terminal) return;
    const fieldConfigs = [
      { type: 'imprimante', field: 'imprimante_reference', table: 'equipments_imprimantes' },
      { type: 'lecteur', field: 'lecteur_reference', table: 'equipments_lecteurs' },
      { type: 'ecran', field: 'ecran_reference', table: 'equipments_ecrans' },
      { type: 'afficheur', field: 'afficheur_reference', table: 'equipments_afficheurs' },
      { type: 'buc', field: 'buc_reference', table: 'equipments_bucs' },
      { type: 'carrosserie', field: 'carrosserie_reference', table: 'equipments_carrosseries' },
      { type: 'alimentation', field: 'alimentation_reference', table: 'equipments_alimentations' },
      { type: 'bouton_marche_arret', field: 'bouton_marche_arret_reference', table: 'equipments_boutons_marche_arret' },
      { type: 'afficheur_terminal', field: 'afficheur_terminal_reference', table: 'equipments_afficheurs_terminal' },
      { type: 'circuit_afficheur_client', field: 'circuit_afficheur_client_reference', table: 'equipments_circuits_afficheur_client' },
      { type: 'circuit_bac_uc', field: 'circuit_bac_uc_reference', table: 'equipments_circuits_bac_uc' },
      { type: 'carte_mere_bac_uc', field: 'carte_mere_bac_uc_reference', table: 'equipments_cartes_meres_bac_uc' },
      { type: 'ssd', field: 'ssd_reference', table: 'equipments_ssd' },
    ];
    const selectedConfig = fieldConfigs.find((config) => terminal[config.field] === interventionData.sousEnsemble);
    if (!selectedConfig) return;
    await Promise.all([
      supabase.from('terminaux').update({ [selectedConfig.field]: interventionData.remplacement }).eq('id', terminal.id),
      supabase.from(selectedConfig.table).update({ statut: 'En maintenance' }).eq('reference', interventionData.sousEnsemble),
      supabase.from(selectedConfig.table).update({ statut: 'En service' }).eq('reference', interventionData.remplacement),
    ]);
    await ajouterAuStockDefectueux({
      referenceSousEnsemble: interventionData.sousEnsemble,
      typeSousEnsemble: selectedConfig.type,
      typeTerminal: terminal.type_terminal || null,
      agenceProvenance: interventionData.agence || terminal.agence_id || null,
      dateEntree: new Date().toISOString(),
      commentaire: null,
      interventionId: interventionId || null,
    });
  };

  const saveIntervention = async (interventionData, { manageLoading = true, silent = false } = {}) => {
    if (manageLoading) setIsLoading(true);
    try {
      // Préparer les données pour l'insertion
      const terminalId = interventionData.terminal;
      if (!terminalId) {
        toast({ title: 'Erreur', description: 'Terminal invalide', variant: 'destructive' });
        return null;
      }

      const dataToInsert = {
        terminal_id: terminalId,
        technicien_id: technicien?.id || null,
        type_intervention: interventionData.typeIntervention,
        sous_ensemble: interventionData.sousEnsemble,
        commentaire: interventionData.commentaire,
        description_panne: interventionData.panne || null,
        equipement_remplace: interventionData.remplace === 'oui',
        reference_remplacement: interventionData.remplacement || null,
        statut: 'Terminée',
        date_fin: new Date().toISOString(),
        ...(geoDataRef.current || {}),
      };
      if (interventionData.photos?.length) dataToInsert.photos = interventionData.photos;

      // Ajouter les références selon le type d'intervention
      if (interventionData.typeIntervention === 'curative') {
        const codePanne = codesPannes.find(
          (p) => String(p.code).toLowerCase() === String(interventionData.code).trim().toLowerCase()
        );
        if (!codePanne) {
          toast({ title: 'Erreur', description: 'Code panne invalide', variant: 'destructive' });
          return null;
        }
        dataToInsert.code_panne_id = codePanne.id;
      } else {
        const codeIntervention = codesInterventions.find(
          (i) => String(i.code).toLowerCase() === String(interventionData.code).trim().toLowerCase()
        );
        if (!codeIntervention) {
          toast({ title: 'Erreur', description: "Code d'intervention invalide", variant: 'destructive' });
          return null;
        }
        dataToInsert.code_intervention_id = codeIntervention.id;
        const piece = piecesRechange.find(p => p.nom === interventionData.piece);
        if (piece) {
          dataToInsert.piece_remplacee_id = piece.id;
        }
      }

      // Hors-ligne (si la fonctionnalité est activée) : on met l'intervention en file.
      if (offlineEnabled && typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueOffline({ type: 'maintenance', table: 'interventions_maintenance', payload: dataToInsert });
        return { id: `offline-${Date.now()}-${Math.random().toString(36).slice(2)}`, __offline: true };
      }

      let insertResult = await supabase
        .from('interventions_maintenance')
        .insert([dataToInsert])
        .select('id')
        .single();

      // Base pas encore à jour : l'intervention passe avant les photos.
      if (dataToInsert.photos && isMissingPhotosColumnError(insertResult.error)) {
        delete dataToInsert.photos;
        photoUrlsRef.current = [];
        photoNoticeRef.current = photoUploadMessage({ columnMissing: true });
        insertResult = await supabase
          .from('interventions_maintenance')
          .insert([dataToInsert])
          .select('id')
          .single();
      }

      let insertedIntervention = insertResult.data;
      let error = insertResult.error;

      // Some existing databases were created without an automatic default on id.
      // Retry with a UUID first, then fall back to a numeric id for bigint schemas.
      if (isMissingInterventionIdError(error)) {
        let retryResult = await supabase
          .from('interventions_maintenance')
          .insert([{ id: generateInterventionUuid(), ...dataToInsert }])
          .select('id')
          .single();

        insertedIntervention = retryResult.data;
        error = retryResult.error;

        if (isInvalidIntegerIdError(error)) {
          retryResult = await supabase
            .from('interventions_maintenance')
            .insert([{ id: generateInterventionNumericId(), ...dataToInsert }])
            .select('id')
            .single();

          insertedIntervention = retryResult.data;
          error = retryResult.error;
        }
      }

      if (error) {
        toast({ title: 'Erreur', description: describeError(error, 'MaintenanceTab', "Impossible d'enregistrer l'intervention"), variant: 'destructive' });
        console.error('Erreur sauvegarde:', error);
        return null;
      }

      if (!silent) {
        toast({
          title: 'Succès',
          description: 'Intervention enregistrée avec succès',
          className: "bg-success text-success-foreground"
        });
      }

      // Remplacement éventuel (mouvement de stock) pour ce sous-ensemble.
      await applyReplacement(interventionData, insertedIntervention?.id);

      return insertedIntervention;
    } catch (error) {
      toast({ title: 'Erreur', description: "Erreur lors de l'enregistrement", variant: 'destructive' });
      console.error('Erreur:', error);
      return null;
    } finally {
      if (manageLoading) setIsLoading(false);
    }
  };

  const saveInterventions = async (itemsToSave) => {
    setIsLoading(true);
    try {
      // ── Vérification GPS sur site (si la fonctionnalité est activée) ──
      if (geoEnabled) {
        const agency = agences.find((a) => String(a.id) === String(form.agence));
        let geoData = null;
        try {
          const pos = await getCurrentPosition();
          const res = checkAgencyProximity(pos, agency, GEO_DEFAULT_RADIUS_M);
          geoData = { latitude: pos.latitude, longitude: pos.longitude, geo_distance_m: res.distance, geo_verified: res.verified };
          if (res.hasReference && !res.ok) {
            // Hors rayon → avertir et demander une justification
            const justification = await new Promise((resolve) => {
              geoJustifyResolveRef.current = resolve;
              setGeoJustification('');
              setGeoWarn({ distance: res.distance });
            });
            if (justification == null) { setIsLoading(false); return []; } // annulé
            geoData.geo_justification = justification;
          }
        } catch (err) {
          toast({ title: 'GPS indisponible', description: `${err.message} — enregistrement sans position.`, variant: 'destructive' });
          geoData = null;
        }
        geoDataRef.current = geoData;
      } else {
        geoDataRef.current = null;
      }

      const sousEnsembles = itemsToSave.map((item) => String(item.sousEnsemble || '').trim()).filter(Boolean);
      const duplicateSousEnsemble = sousEnsembles.find((value, index) => sousEnsembles.indexOf(value) !== index);

      if (duplicateSousEnsemble) {
        notifyDuplicateSousEnsemble(duplicateSousEnsemble);
        return [];
      }

      // ── UNE SEULE intervention par TERMINAL ──────────────────────────────
      // Tous les sous-ensembles concernés sont fusionnés sur une seule ligne ;
      // le détail (sous-ensemble → code → traitement) est conservé dans le
      // commentaire et dans la fiche. Le remplacement/stock reste traité par
      // sous-ensemble afin de garder les mouvements de stock exacts.
      const first = itemsToSave[0];
      const subList = itemsToSave.map((i) => i.sousEnsemble).filter(Boolean).join(', ');
      const breakdown = itemsToSave
        .map((i) => {
          const code = i.codeLabel || i.code || '';
          const detail = i.typeIntervention === 'curative' ? (i.panne || '') : 'Maintenance préventive';
          return `• ${i.sousEnsemble} — ${code}${detail ? ` : ${detail}` : ''}`;
        })
        .join('\n');
      const baseComment = String(form.commentaire || '').trim();
      const replacedItems = itemsToSave.filter((i) => i.remplace === 'oui' && i.remplacement);

      const upload = await uploadPhotos(photos, PHOTO_FOLDERS.MAINTENANCE);
      photoUrlsRef.current = upload.urls;
      photoNoticeRef.current = photoUploadMessage(upload);

      const mergedData = {
        ...form,
        ...first,
        photos: upload.urls,
        sousEnsemble: subList,
        typeIntervention: first.typeIntervention,
        code: first.code,
        panne: itemsToSave.map((i) => i.panne).filter(Boolean).join(' | ') || null,
        commentaire: `${baseComment ? `${baseComment}\n\n` : ''}Sous-ensembles concernés (${itemsToSave.length}) :\n${breakdown}`,
        // Marqueur de remplacement global ; les mouvements réels sont appliqués
        // par sous-ensemble ci-dessous (la ligne fusionnée ne déclenche rien).
        remplace: replacedItems.length > 0 ? 'oui' : 'non',
        remplacement: replacedItems.map((i) => i.remplacement).join(', '),
        technicien,
      };

      const savedIntervention = await saveIntervention(mergedData, { manageLoading: false, silent: true });
      if (!savedIntervention?.id) {
        return [];
      }

      // Remplacements réels : un mouvement de stock par sous-ensemble remplacé
      // (sauf hors-ligne où l'on ne touche pas au stock immédiatement).
      if (!savedIntervention.__offline) {
        for (const item of replacedItems) {
          await applyReplacement({ ...form, ...item }, savedIntervention.id);
        }
      }

      const savedInterventions = [savedIntervention];
      const savedOffline = Boolean(savedIntervention.__offline);
      toast({
        title: savedOffline ? 'Enregistré hors-ligne' : 'Succès',
        description: savedOffline
          ? `Intervention enregistrée localement (${itemsToSave.length} sous-ensemble(s) concerné(s)). Synchronisation automatique au retour de la connexion.`
          : `Intervention enregistrée pour le terminal (${itemsToSave.length} sous-ensemble(s) concerné(s)).`,
        className: savedOffline ? 'bg-primary text-primary-foreground' : 'bg-success text-success-foreground',
      });

      return savedInterventions;
    } finally {
      setIsLoading(false);
    }
  };

  const validateSignature = (signatureRef, setSignature, signerLabel) => {
    if (!signatureRef.current || signatureRef.current.isEmpty()) {
      toast({
        title: 'Signature requise',
        description: `Veuillez signer pour ${signerLabel.toLowerCase()}.`,
        variant: 'destructive',
      });
      return;
    }

    setSignature(signatureRef.current.toDataURL('image/png'));
    toast({
      title: 'Signature enregistrée',
      description: `${signerLabel} a signé la fiche.`,
      className: 'bg-primary text-primary-foreground',
    });
  };

  const clearSignature = (signatureRef, setSignature) => {
    signatureRef.current?.clear();
    setSignature(null);
  };

  const downloadValidationPdf = () => {
    if (!technicienSignature || !chefAgenceSignature) {
      toast({
        title: 'Signatures requises',
        description: "Les signatures du technicien et du chef d'agence sont nécessaires pour le PDF.",
        variant: 'destructive',
      });
      return;
    }

    if (!chefAgence) {
      toast({
        title: "Chef d'agence introuvable",
        description: "Aucun chef d'agence n'est associé à l'agence sélectionnée.",
        variant: 'destructive',
      });
      return;
    }

    try {
      const interventionIdLabel = savedInterventionIds.length > 1 ? savedInterventionIds.join(', ') : savedInterventionId;
      printHtmlContent(buildValidationHtml(interventionIdLabel));
    } catch (error) {
      console.error('Erreur export PDF:', error);
      const interventionIdLabel = savedInterventionIds.length > 1 ? savedInterventionIds.join(', ') : savedInterventionId;
      downloadTextFile(`${getValidationFileBaseName()}.html`, buildValidationHtml(interventionIdLabel), 'text/html;charset=utf-8;');
      toast({
        title: 'Export alternatif généré',
        description: "L'impression PDF n'a pas pu démarrer. La fiche a été téléchargée en HTML.",
        className: 'bg-warning text-warning-foreground',
      });
    }
  };

  const saveValidationFile = async (interventionIds) => {
    const ids = Array.isArray(interventionIds) ? interventionIds : [interventionIds].filter(Boolean);
    const interventionIdLabel = ids.length > 1 ? ids.join(', ') : ids[0];
    const baseName = getValidationFileBaseName();
    const fileName = `${baseName}.html`;
    const filePath = `validations_maintenance/${fileName}`;
    const fileContent = buildValidationHtml(interventionIdLabel);

    try {
      const { data, error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(filePath, fileContent, {
          contentType: 'text/html; charset=utf-8',
          upsert: true,
          cacheControl: '3600',
        });

      if (error) {
        throw error;
      }

      const { data: publicUrlData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(data.path);

      const updateQuery = supabase
        .from('interventions_maintenance')
        .update({ fiche_url: publicUrlData.publicUrl });

      if (ids.length > 1) {
        await updateQuery.in('id', ids);
      } else if (ids.length === 1) {
        await updateQuery.eq('id', ids[0]);
      }

      return {
        fileName,
        publicUrl: publicUrlData.publicUrl,
        storedInSupabase: true,
      };
    } catch (error) {
      console.error('Erreur enregistrement fiche validation:', error);
      downloadTextFile(fileName, fileContent, 'text/html;charset=utf-8;');

      return {
        fileName,
        publicUrl: null,
        storedInSupabase: false,
      };
    }
  };

  const finish = async () => {
    if (!chefAgence) {
      toast({
        title: "Chef d'agence requis",
        description: "Ajoutez ou associez un chef d'agence à cette agence avant la validation.",
        variant: 'destructive',
      });
      return;
    }

    if (!technicienSignature || !chefAgenceSignature) {
      toast({
        title: 'Signatures manquantes',
        description: "Les signatures du technicien et du chef d'agence sont requises pour enregistrer la validation.",
        variant: 'destructive',
      });
      return;
    }

    const finalInterventions = getValidationInterventionItems();

    if (finalInterventions.length === 0) {
      toast({
        title: 'Intervention requise',
        description: 'Ajoutez au moins une intervention sur un sous-ensemble avant la validation.',
        variant: 'destructive',
      });
      return;
    }

    let interventionIds = savedInterventionIds.length > 0 ? savedInterventionIds : (savedInterventionId ? [savedInterventionId] : []);

    if (interventionIds.length === 0) {
      // Une seule intervention (par terminal) est désormais créée pour tous les
      // sous-ensembles : on vérifie simplement qu'elle a bien été enregistrée.
      const savedInterventions = await saveInterventions(finalInterventions);

      if (savedInterventions.length === 0) {
        return;
      }

      interventionIds = savedInterventions.map((item) => item.id);
      setSavedInterventionId(interventionIds[0]);
      setSavedInterventionIds(interventionIds);
    }

    setIsLoading(true);

    try {
      const validationFile = await saveValidationFile(interventionIds);
      setSavedValidationFile(validationFile);
      setRecap({
        ...form,
        interventions: finalInterventions,
        technicien,
        chefAgence,
        interventionId: interventionIds.join(', '),
        interventionIds,
        technicienSignature,
        chefAgenceSignature,
        validationFile,
        photoUrls: photoUrlsRef.current,
        photoNotice: photoNoticeRef.current,
      });

      toast({
        title: 'Validation enregistrée',
        description: validationFile.storedInSupabase
          ? 'La fiche de validation a été enregistrée et archivée.'
          : 'La fiche a été générée et téléchargée localement.',
        className: 'bg-success text-success-foreground',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const resetForm = () => {
    clearValidationDraft();
    setForm({
      region: '',
      agence: '',
      terminal: '',
      sousEnsemble: '',
      typeIntervention: 'curative',
      code: '',
      panne: '',
      piece: '',
      commentaire: '',
      remplace: 'non',
      remplacement: '',
    });
    setInterventionItems([]);
    clearPhotos();
    photoUrlsRef.current = [];
    setChefAgence(null);
    setRecap(null);
    setStep(1);
  };

  const validationInterventionItems = getValidationInterventionItems();
  const currentSousEnsembleAlreadyPrepared = Boolean(
    form.sousEnsemble && isSousEnsembleAlreadyPrepared(form.sousEnsemble)
  );

  if (recap) {
    const recapAgence = agences.find(a => String(a.id) === recap.agence);
    const recapTerminal = terminaux.find(t => String(t.id) === recap.terminal);
    const recapInterventions = recap.interventions?.length ? recap.interventions : [recap];
    
    return (
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="mt-4"
      >
        <Card>
        <CardHeader>
            <CardTitle className="text-xl text-success-muted-foreground">✅ Intervention Terminée</CardTitle>
            <CardDescription>Récapitulatif et validation de l'intervention de maintenance</CardDescription>
        </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div><strong>Agence :</strong> {recapAgence?.nom}</div>
              <div><strong>Terminal :</strong> {recapTerminal?.reference}</div>
              <div><strong>Sous-ensembles concernés :</strong> {recapInterventions.length}</div>
              <div><strong>N° Intervention :</strong> {recap.interventionId}</div>
              <div><strong>Technicien :</strong> {technicien?.prenom} {technicien?.nom}</div>
              <div><strong>Chef d'agence :</strong> {recap.chefAgence?.prenom} {recap.chefAgence?.nom}</div>
            </div>

            {recap.photoNotice && (
              <p role="status" className="rounded-xl border border-warning/30 bg-warning-muted p-3 text-sm text-warning-muted-foreground">{recap.photoNotice}</p>
            )}
            <PhotoGallery photos={recap.photoUrls} title="Photos de l'intervention" />

            {recap.validationFile?.publicUrl ? (
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-success/30 bg-success-muted/60 p-5 text-center">
                <CheckCircle2 className="h-8 w-8 text-success-muted-foreground" />
                <p className="text-sm font-medium text-success-muted-foreground">Fiche d'intervention enregistrée et signée.</p>
                <Button type="button" onClick={() => openFicheInDialog(recap.validationFile.publicUrl)} className="mt-1 gap-2">
                  <FileText className="h-4 w-4" /> Voir la fiche d'intervention
                </Button>
              </div>
            ) : (
              <p className="rounded-xl border bg-muted/50 p-4 text-sm text-muted-foreground">
                La fiche d'intervention n'est pas disponible pour le moment.
              </p>
            )}
        </CardContent>
        <CardFooter>
            <Button
              onClick={resetForm}
              variant="outline"
            >
              Nouvelle Intervention
            </Button>
        </CardFooter>
      </Card>

      <Dialog open={ficheDialog.open} onOpenChange={(open) => !open && setFicheDialog({ open: false, html: '', loading: false })}>
        <DialogContent className="flex h-[90vh] w-full max-w-4xl flex-col p-0">
          <DialogHeader className="shrink-0 border-b px-5 pb-3 pt-4">
            <DialogTitle className="flex items-center gap-2 text-base">
              <FileText className="h-4 w-4 text-primary" />
              Fiche d'intervention
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-hidden">
            {ficheDialog.loading ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Chargement de la fiche...</div>
            ) : (
              <iframe
                srcDoc={ficheDialog.html}
                className="h-full w-full border-0"
                title="Fiche d'intervention"
                sandbox="allow-same-origin"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-4 space-y-6"
    >
      <Card variant="accent">
        <CardHeader className="relative">
          <CardTitle className="flex items-center text-3xl font-bold text-primary">
            <ClipboardList className="mr-3 h-8 w-8" />
            Faire une Maintenance
          </CardTitle>
          <CardDescription>
            Saisissez et archivez une intervention de maintenance sur un terminal.
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="grid grid-cols-2 gap-2 sm:gap-4 xl:grid-cols-4">
        <KpiStatCard
          icon={Globe}
          label="Régions disponibles"
          value={availableRegionsCount}
          helper="Régions proposées pour orienter l'intervention."
          tone="blue"
        />
        <KpiStatCard
          icon={Building2}
          label="Agences filtrées"
          value={availableAgencesCount}
          helper="Agences disponibles selon la région sélectionnée."
          tone="violet"
        />
        <KpiStatCard
          icon={Wrench}
          label="Terminaux ciblables"
          value={availableTerminauxCount}
          helper="Terminaux actifs de l'agence actuellement choisie."
          tone="emerald"
        />
        <KpiStatCard
          icon={CalendarClock}
          label="Interventions récentes"
          value={recentInterventionsCount}
          helper="Historique récent chargé pour le périmètre courant."
          tone="amber"
        />
      </div>

      <Card>
      <CardHeader>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-xl text-primary">Fiche de Maintenance</CardTitle>
              <CardDescription>
                Étape {step} sur 3 - Préparez, validez et archivez l'intervention avec signatures
              </CardDescription>
            </div>
            {selectedAgence && selectedTerminal && (
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="inline-flex items-center gap-1 rounded-pill border border-primary/20 bg-primary/5 px-3 py-1 font-medium text-primary">
                  <Building2 className="h-3 w-3" />
                  {selectedAgence.nom}
                </span>
                <span className="inline-flex items-center gap-1 rounded-pill border border-info/30 bg-info-muted px-3 py-1 font-medium text-info-muted-foreground">
                  <Wrench className="h-3 w-3" />
                  {selectedTerminal.reference}
                </span>
                {form.sousEnsemble && (
                  <span className="inline-flex items-center gap-1 rounded-pill border border-success/30 bg-success-muted px-3 py-1 font-medium text-success-muted-foreground">
                    <ClipboardList className="h-3 w-3" />
                    {form.sousEnsemble}
                  </span>
                )}
              </div>
            )}
          </div>
      </CardHeader>
        <CardContent className="space-y-6">
        {step === 1 && (
            <div className="space-y-5">
              {/* 1. Emplacement : région → secteur → agence → terminal (deux par ligne sur téléphone, quatre dès 1024 px). */}
              <section className="space-y-3 rounded-xl border border-border bg-muted/20 p-3 sm:p-4" aria-labelledby="maintenance-emplacement">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><MapPin className="h-4 w-4" aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <h3 id="maintenance-emplacement" className="text-base font-semibold text-primary">Sélection du Terminal</h3>
                    <p className="text-xs text-muted-foreground">Choisissez la région, puis l'agence et le terminal concernés.</p>
                  </div>
                </div>
                {/* Téléphone : deux champs par ligne, la valeur choisie sans son libellé (« Région : ») pour rester lisible. */}
                <div className="mobile-inline-fields grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4 max-sm:[&_.combobox-value-prefix]:hidden">
                  <FormField inline label="Région" id="region">
                    <Combobox
                      options={regionsOptions}
                      value={form.region}
                      onSelect={(v) => setForm((f) => ({ ...f, region: v, secteur: '', agence: '', terminal: '' }))}
                      searchPlaceholder="Rechercher une région..."
                      emptyText="Aucune région trouvée."
                      disabled={isLoading}
                    />
                  </FormField>
                  <FormField inline label="Secteur" id="secteur">
                    <Combobox
                      options={secteurOptions}
                      value={form.secteur}
                      onSelect={(v) => setForm((f) => ({ ...f, secteur: v, agence: '', terminal: '' }))}
                      searchPlaceholder="Rechercher un secteur..."
                      emptyText="Aucun secteur pour cette région."
                      disabled={isLoading || !form.region}
                    />
                  </FormField>
                  <FormField inline required label="Agence" id="agence">
                    <Combobox
                      options={agencesOptions}
                      value={form.agence}
                      onSelect={(v) => {
                        const a = agences.find((x) => String(x.id) === String(v));
                        setForm((f) => ({ ...f, agence: v, region: a?.region || f.region, secteur: a?.secteur || f.secteur, terminal: '' }));
                      }}
                      searchPlaceholder="Rechercher une agence..."
                      emptyText="Aucune agence trouvée."
                      disabled={isLoading || !form.region}
                    />
                  </FormField>
                  <FormField inline required label="Terminal" id="terminal">
                    <Combobox
                      options={terminauxOptions}
                      value={form.terminal}
                      onSelect={handleChange('terminal')}
                      searchPlaceholder="Rechercher un terminal..."
                      emptyText="Aucun terminal trouvé pour cette agence."
                      disabled={!form.agence || isLoading}
                    />
                  </FormField>
                </div>
              </section>

              {/* 2. Type d'intervention : mêmes boutons que l'intervention MOBI, puis le sous-ensemble (curatif). */}
              <section className="space-y-3" aria-labelledby="maintenance-type">
                <div className="space-y-1.5">
                  <p id="maintenance-type" className="text-sm font-medium text-foreground">Type d'intervention *</p>
                  <ChoiceButtons
                    label="Type d'intervention"
                    value={form.typeIntervention}
                    onChange={handleChange('typeIntervention')}
                    options={[{ value: 'preventive', label: 'Préventive' }, { value: 'curative', label: 'Curative' }]}
                    disabled={isLoading}
                  />
                </div>

                {form.typeIntervention === 'curative' ? (
                  <div className="space-y-1">
                    <FormField inline required label="Sous-ensemble" id="sousEnsemble">
                      <Combobox
                        options={sousEnsemblesOptions}
                        value={form.sousEnsemble}
                        onSelect={handleChange('sousEnsemble')}
                        searchPlaceholder="Rechercher un équipement..."
                        emptyText="Aucun équipement associé à ce terminal."
                        disabled={!form.terminal || isLoading}
                      />
                    </FormField>
                    {!form.terminal ? <p className="px-1 text-xs text-muted-foreground">Choisissez d’abord le terminal.</p> : null}
                  </div>
                ) : (
                  <p className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
                    Préventive : tous les sous-ensembles du terminal sont couverts.
                  </p>
                )}
              </section>

              <Separator />

              <div className="space-y-3">
                <div>
                  <h4 className="flex items-center gap-2 text-base font-semibold text-primary">
                    <HistoryIcon className="h-4 w-4" aria-hidden="true" />
                    10 dernières interventions
                  </h4>
                  <p className="text-sm text-muted-foreground">
                    {form.agence
                      ? `Historique filtré pour ${selectedAgence?.nom || "l'agence sélectionnée"}${selectedTerminal ? `, ${selectedTerminal.reference}` : ''}${form.sousEnsemble ? `, ${form.sousEnsemble}` : ''}.`
                      : "Sélectionnez une agence pour afficher l'historique récent des interventions."}
                  </p>
                </div>

                {!form.agence ? (
                  <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                    L'historique apparaît dès que vous choisissez une agence, puis il se resserre automatiquement avec le terminal et le sous-ensemble.
                  </div>
                ) : isRecentInterventionsLoading ? (
                  <div className="rounded-lg border p-4 text-sm text-muted-foreground">
                    Chargement des dernières interventions...
                  </div>
                ) : (
                  <Table>
                    <TableCaption>
                      {recentInterventions.length === 0
                        ? 'Aucune intervention trouvée pour ce filtre.'
                        : `Affichage des ${recentInterventions.length} intervention(s) les plus récentes. Cliquez sur une ligne pour afficher son PDF.`}
                    </TableCaption>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Terminal</TableHead>
                        <TableHead>Sous-ensemble</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Code</TableHead>
                        <TableHead>Statut</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {recentInterventions.length > 0 ? recentInterventions.map((intervention) => (
                        <TableRow
                          key={intervention.id}
                          className="cursor-pointer hover:bg-primary/5 transition-colors"
                          onClick={() => downloadHistoryPdf(intervention)}
                          title="Cliquer pour afficher/télécharger le PDF"
                        >
                          <TableCell className="whitespace-nowrap">{formatInterventionDate(intervention.date_intervention || intervention.date_fin)}</TableCell>
                          <TableCell className="font-medium">{intervention.terminal_reference}</TableCell>
                          <TableCell>{intervention.sous_ensemble}</TableCell>
                          <TableCell>{getInterventionTypeLabel(intervention.type_intervention)}</TableCell>
                          <TableCell>{getInterventionCodeLabel(intervention)}</TableCell>
                          <TableCell>
                            <span className="inline-flex items-center gap-1.5">
                              {pdfDownloadingId === intervention.id && (
                                <svg className="h-3 w-3 animate-spin text-primary" fill="none" viewBox="0 0 24 24">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                                </svg>
                              )}
                              {intervention.statut}
                            </span>
                          </TableCell>
                        </TableRow>
                      )) : (
                        <TableRow>
                          <TableCell colSpan={6} className="p-2"><EmptyState compact plain title="Aucun historique disponible pour la sélection actuelle" /></TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                )}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h3 className="text-lg font-medium text-primary">Détails de l'Intervention</h3>
              <div className="mobile-inline-fields space-y-4">

                {/* Type choisi à l'étape 1 — rappel en lecture seule */}
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Type d'intervention :</span>
                  <span className={`inline-flex items-center rounded-pill px-3 py-1 text-xs font-medium ${form.typeIntervention === 'curative' ? 'bg-warning-muted text-warning-muted-foreground' : 'bg-success-muted text-success-muted-foreground'}`}>
                    {form.typeIntervention === 'curative' ? 'Curative (Réparation)' : 'Préventive (Maintenance)'}
                  </span>
                  <button type="button" onClick={() => setStep(1)} className="text-xs text-primary underline">Modifier</button>
                </div>

                <Separator />

                {form.typeIntervention === 'preventive' ? (
                  /* ===== PRÉVENTIVE : tous les sous-ensembles, un seul code ===== */
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="code">Code intervention *</Label>
                      <Combobox
                        options={codesInterventionsOptions}
                        value={form.code}
                        onSelect={handleChange('code')}
                        placeholder="Choisir un code d'intervention"
                        searchPlaceholder="Rechercher un code ou libellé..."
                        emptyText="Aucun code d'intervention trouvé."
                        disabled={isLoading}
                      />
                    </div>

                    <div className="rounded-2xl border border-success/30 bg-success-muted/50 p-4">
                      <p className="font-medium text-success-muted-foreground">Tous les sous-ensembles du terminal seront inclus</p>
                      <p className="mb-3 text-sm text-success-muted-foreground">
                        La maintenance préventive s'applique automatiquement à chaque sous-ensemble du terminal {selectedTerminal?.reference || ''}.
                      </p>
                      {sousEnsemblesOptions.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {sousEnsemblesOptions.map((opt) => (
                            <span key={opt.value} className="inline-flex items-center gap-1 rounded-pill border border-success/30 bg-card px-3 py-1 text-xs font-medium text-success-muted-foreground">
                              <ClipboardList className="h-3 w-3" />
                              {opt.label}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-destructive">Aucun sous-ensemble enregistré pour ce terminal.</p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="commentaire">Commentaire</Label>
                      <Textarea
                        value={form.commentaire}
                        onChange={(e) => handleChange('commentaire')(e.target.value)}
                        placeholder="Observations générales de la maintenance préventive..."
                        rows={3}
                        disabled={isLoading}
                      />
                    </div>
                  </>
                ) : (
                  /* ===== CURATIVE : un sous-ensemble + code(s) panne ===== */
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="sousEnsembleDetails">Sous-ensemble concerné *</Label>
                      <Combobox
                        options={sousEnsemblesOptions}
                        value={form.sousEnsemble}
                        onSelect={handleChange('sousEnsemble')}
                        placeholder="Choisir un sous-ensemble du terminal"
                        searchPlaceholder="Rechercher un équipement..."
                        emptyText="Aucun équipement associé à ce terminal."
                        disabled={!form.terminal || isLoading}
                      />
                      <p className="text-xs text-muted-foreground">
                        Ajoutez une ligne par sous-ensemble traité avant de passer à la signature.
                      </p>
                      {currentSousEnsembleAlreadyPrepared && (
                        <p className="text-xs font-medium text-destructive">
                          Ce sous-ensemble est déjà ajouté à cette intervention.
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="code">Code panne *</Label>
                        <Combobox
                          options={codesPannesOptions}
                          value={form.code}
                          onSelect={handleChange('code')}
                          placeholder="Choisir un code de panne"
                          searchPlaceholder="Rechercher un code ou libellé..."
                          emptyText="Aucun code de panne trouvé."
                          disabled={isLoading}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="panne">Description panne *</Label>
                        <Input
                          value={form.panne}
                          onChange={(e) => handleChange('panne')(e.target.value)}
                          placeholder="Décrivez la panne constatée"
                          disabled={isLoading}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="commentaire">Commentaire</Label>
                      <Textarea
                        value={form.commentaire}
                        onChange={(e) => handleChange('commentaire')(e.target.value)}
                        placeholder="Détails de l'intervention, observations, remarques techniques..."
                        rows={3}
                        disabled={isLoading}
                      />
                    </div>

                    <Separator />

                    <div className="space-y-4">
                      <div className="space-y-3">
                        <Label>Sous ensemble remplacé ?</Label>
                        <RadioGroup
                          value={form.remplace}
                          onValueChange={handleChange('remplace')}
                          className="flex gap-6"
                        >
                          <div className="flex items-center space-x-2">
                            <RadioGroupItem value="non" id="non" />
                            <Label htmlFor="non">Non</Label>
                          </div>
                          <div className="flex items-center space-x-2">
                            <RadioGroupItem value="oui" id="oui" />
                            <Label htmlFor="oui">Oui</Label>
                          </div>
                        </RadioGroup>
                      </div>

                      {form.remplace === 'oui' && (
                        <div className="space-y-2">
                          <Label htmlFor="remplacement">Référence de remplacement *</Label>
                          <Combobox
                            options={replacementOptions}
                            value={form.remplacement}
                            onSelect={handleReplacementSelect}
                            placeholder="Choisir un sous-ensemble disponible"
                            searchPlaceholder="Rechercher par référence..."
                            emptyText={isLoadingReplacements ? 'Chargement...' : 'Aucun sous-ensemble disponible.'}
                            disabled={isLoading || isLoadingReplacements}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col gap-3 rounded-2xl border border-info/30 bg-info-muted/50 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="font-medium text-primary">Intervenir sur un autre sous-ensemble</p>
                        <p className="text-sm text-muted-foreground">
                          Enregistre la ligne courante dans la fiche puis permet de saisir un autre sous-ensemble du même terminal.
                        </p>
                      </div>
                      <Button type="button" variant="outline" onClick={handleAddInterventionItem} disabled={isLoading || currentSousEnsembleAlreadyPrepared}>
                        <PlusCircle className="mr-2 h-4 w-4" />
                        Ajouter ce sous-ensemble
                      </Button>
                    </div>

                    {interventionItems.length > 0 && (
                      <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
                        <div className="border-b bg-muted/50 px-4 py-3">
                          <p className="font-medium text-primary">Sous-ensembles préparés</p>
                          <p className="text-sm text-muted-foreground">
                            {interventionItems.length} sous-ensemble(s) seront inclus dans l'intervention du terminal.
                          </p>
                        </div>
                        <div className="overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Sous-ensemble</TableHead>
                              <TableHead>Type</TableHead>
                              <TableHead>Code</TableHead>
                              <TableHead>Traitement</TableHead>
                              <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {interventionItems.map((item) => (
                              <TableRow key={item.localId}>
                                <TableCell className="font-medium">{item.sousEnsemble}</TableCell>
                                <TableCell>{item.typeLabel}</TableCell>
                                <TableCell>{item.codeLabel}</TableCell>
                                <TableCell>
                                  <div className="space-y-1 text-sm">
                                    <p>{item.detailValue}</p>
                                    <p className="text-muted-foreground">{item.remplacementValue}</p>
                                  </div>
                                </TableCell>
                                <TableCell className="text-right">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => handleRemoveInterventionItem(item.localId)}
                                    disabled={isLoading}
                                    title="Retirer cette intervention"
                                  >
                                    <Trash2 className="h-4 w-4 text-destructive" />
                                  </Button>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                        </div>
                      </div>
                    )}
                  </>
                )}

                <Separator />
                <PhotoPicker photos={photos} onChange={(next) => { clearValidationDraft(); setPhotos(next); }} disabled={isLoading} label="Photos de l'intervention (facultatif)" />
              </div>
          </div>
        )}

          {step === 3 && (
            <div className="maintenance-validation-step space-y-8">
              <div className="overflow-hidden rounded-xl border bg-surface-subtle shadow-sm">
                <div className="flex flex-wrap items-center gap-4 px-5 py-3">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <span className="inline-flex shrink-0 rounded-pill bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                      Étape finale
                    </span>
                    <h3 className="text-base font-semibold tracking-tight text-primary truncate">Validation de l'intervention</h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-foreground/80">
                    <div className="rounded-lg border border-white/70 bg-card/90 px-3 py-1.5">
                      <span className="text-muted-foreground uppercase tracking-wide mr-1.5">Date</span>
                      <span className="font-medium">{formatValidationDate()}</span>
                    </div>
                    <div className="rounded-lg border border-white/70 bg-card/90 px-3 py-1.5">
                      <span className="text-muted-foreground uppercase tracking-wide mr-1.5">Agence</span>
                      <span className="font-medium">{selectedAgence?.nom || "N/A"}</span>
                    </div>
                    <div className="rounded-lg border border-white/70 bg-card/90 px-3 py-1.5">
                      <span className="text-muted-foreground uppercase tracking-wide mr-1.5">État</span>
                      <span className={`font-medium ${chefAgence ? 'text-success-muted-foreground' : 'text-warning-muted-foreground'}`}>{validationStatusText}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid gap-6 xl:grid-cols-[1.5fr_0.95fr]">
                <div className="rounded-2xl border bg-card p-6 shadow-sm">
                  <div className="mb-5 flex flex-col gap-3 border-b border-border pb-5 md:flex-row md:items-start md:justify-between">
                    <div>
                      <h4 className="text-xl font-semibold text-primary">Fiche de validation d'intervention</h4>
                      <p className="text-sm text-muted-foreground">Mise en page resserrée pour lecture et impression</p>
                    </div>
                    <div className="rounded-2xl border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
                      <p><strong>Terminal :</strong> {selectedTerminal?.reference || 'N/A'}</p>
                      <p><strong>Sous-ensembles concernés :</strong> {validationInterventionItems.length}</p>
                    </div>
                  </div>

                  <div className="space-y-6">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h5 className="text-sm font-semibold uppercase tracking-wide text-foreground/80">Contexte</h5>
                        <span className="text-xs text-muted-foreground">Document prêt à signer</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:gap-3 2xl:grid-cols-4">
                        <ValidationInfoBlock label="Agence" value={selectedAgence?.nom || 'N/A'} tone="accent" />
                        <ValidationInfoBlock label="Terminal" value={selectedTerminal?.reference || 'N/A'} />
                        <ValidationInfoBlock label="Sous-ensembles" value={`${validationInterventionItems.length} sous-ensemble(s)`} />
                        <ValidationInfoBlock label="Validation" value="Une ligne par sous-ensemble" />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <h5 className="text-sm font-semibold uppercase tracking-wide text-foreground/80">Interventions à valider</h5>
                      <div className="overflow-x-auto rounded-xl border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Sous-ensemble</TableHead>
                              <TableHead>Type</TableHead>
                              <TableHead>Code</TableHead>
                              <TableHead>Traitement</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {validationInterventionItems.map((item, index) => (
                              <TableRow key={item.localId || `${item.sousEnsemble}-${index}`}>
                                <TableCell className="font-medium">{item.sousEnsemble}</TableCell>
                                <TableCell>{item.typeLabel}</TableCell>
                                <TableCell>{item.codeLabel}</TableCell>
                                <TableCell>
                                  <div className="space-y-1 text-sm">
                                    <p>{item.detailValue}</p>
                                    <p className="text-muted-foreground">{item.remplacementValue}</p>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </div>

                    {photos.length > 0 && (
                      <div className="space-y-3">
                        <h5 className="text-sm font-semibold uppercase tracking-wide text-foreground/80">Photos jointes ({photos.length})</h5>
                        <ul className="flex flex-wrap gap-2" aria-label="Photos jointes">
                          {photos.map((photo, index) => (
                            <li key={photo.id}><img src={photo.previewUrl} alt={`Photo ${index + 1}`} className="h-20 w-20 rounded-lg border border-border object-cover" /></li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="rounded-2xl border bg-card p-4 shadow-sm">
                    <div className="mb-3 flex items-center justify-between">
                      <h4 className="text-base font-semibold text-primary">Acteurs de validation</h4>
                      <span className={`inline-flex rounded-pill px-2.5 py-0.5 text-xs font-medium ${validationReadyCount === 2 ? 'bg-success-muted text-success-muted-foreground' : 'bg-warning-muted text-warning-muted-foreground'}`}>
                        {validationReadyCount}/2 signés
                      </span>
                    </div>

                    {/* Compact : une ligne par acteur (rôle, nom · matricule), statut de signature à droite. */}
                    <ul className="divide-y divide-border rounded-xl border" data-acteurs-validation>
                      {[
                        { role: 'Technicien', name: `${technicien?.prenom || ''} ${technicien?.nom || ''}`.trim(), ref: technicien?.matricule || 'Sans matricule', signed: Boolean(technicienSignature) },
                        chefAgence
                          ? { role: "Chef d'agence", name: `${chefAgence.prenom || ''} ${chefAgence.nom || ''}`.trim(), ref: chefAgence.matricule || chefAgence.codePDV || 'Aucune référence', signed: Boolean(chefAgenceSignature) }
                          : { role: "Chef d'agence", missing: true },
                      ].map((actor) => (
                        <li key={actor.role} className="flex items-center gap-3 px-3 py-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs uppercase tracking-wide text-muted-foreground">{actor.role}</p>
                            {actor.missing ? (
                              <p className="text-sm text-destructive">Aucun chef d'agence n'est actuellement associé à l'agence sélectionnée.</p>
                            ) : (
                              <p className="truncate text-sm font-medium text-foreground">
                                {actor.name} <span className="font-normal text-muted-foreground">· {actor.ref}</span>
                              </p>
                            )}
                          </div>
                          {actor.missing ? null : (
                            <StatusBadge tone={actor.signed ? 'success' : 'warning'} className="shrink-0 text-xs">
                              {actor.signed ? 'Signée' : 'En attente'}
                            </StatusBadge>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-2xl border bg-card p-5 shadow-sm">
                    <h4 className="mb-4 text-base font-semibold text-primary">Etat du dossier</h4>
                    <div className="space-y-3 text-sm text-foreground/80">
                      <div className="flex items-start justify-between gap-3 rounded-xl border bg-muted/50 px-4 py-3">
                        <span>Fiche de validation</span>
                        <span className="font-medium text-success-muted-foreground">Prete</span>
                      </div>
                      <div className="flex items-start justify-between gap-3 rounded-xl border bg-muted/50 px-4 py-3">
                        <span>Signatures</span>
                        <span className={`font-medium ${validationReadyCount === 2 ? 'text-success-muted-foreground' : 'text-warning-muted-foreground'}`}>
                          {validationStatusText}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-3 rounded-xl border bg-muted/50 px-4 py-3">
                        <span>Sortie du document</span>
                        <span className="font-medium text-foreground">PDF ou archivage</span>
                      </div>
                    </div>
                  </div>

                  {savedValidationFile?.fileName && (
                    <div className="rounded-2xl border border-success/30 bg-success-muted p-5 text-sm shadow-sm">
                      <p className="font-medium text-success-muted-foreground">Derniere fiche preparee</p>
                      <p className="mt-2 break-words text-success-muted-foreground">{savedValidationFile.fileName}</p>
                      {savedValidationFile.publicUrl && (
                        <button
                          type="button"
                          onClick={() => openStoredFiche(savedValidationFile.publicUrl)}
                          className="mt-3 inline-flex text-primary underline"
                        >
                          Ouvrir la version enregistree
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h4 className="text-lg font-semibold text-primary">Signatures</h4>
                    <p className="text-sm text-muted-foreground">
                      Les deux signatures sont requises avant l'enregistrement definitif.
                    </p>
                  </div>
                  <span className={`inline-flex w-fit rounded-pill px-3 py-1 text-xs font-medium ${validationReadyCount === 2 ? 'bg-success-muted text-success-muted-foreground' : 'bg-warning-muted text-warning-muted-foreground'}`}>
                    {validationReadyCount === 2 ? 'Validation complete' : 'Validation en cours'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <ValidationSignatureField
                    title="Signature du technicien"
                    signerName={`${technicien?.prenom || ''} ${technicien?.nom || ''}`.trim() || 'Technicien'}
                    signatureRef={technicienSignatureRef}
                    signatureValue={technicienSignature}
                    onValidate={() => validateSignature(technicienSignatureRef, setTechnicienSignature, 'Le technicien')}
                    onClear={() => clearSignature(technicienSignatureRef, setTechnicienSignature)}
                    disabled={isLoading}
                    statusLabel={technicienSignature ? 'Validee' : 'En attente'}
                    helperText="Le technicien confirme ici la realisation de l'intervention et les informations mentionnees."
                  />
                  <ValidationSignatureField
                    title="Signature du chef d'agence"
                    signerName={chefAgenceNomComplet || "Chef d'agence introuvable"}
                    signatureRef={chefAgenceSignatureRef}
                    signatureValue={chefAgenceSignature}
                    onValidate={() => validateSignature(chefAgenceSignatureRef, setChefAgenceSignature, "Le chef d'agence")}
                    onClear={() => clearSignature(chefAgenceSignatureRef, setChefAgenceSignature)}
                    disabled={isLoading || !chefAgence}
                    statusLabel={chefAgenceSignature ? 'Validee' : 'En attente'}
                    helperText={chefAgence
                      ? "Le chef d'agence valide la conformite de la fiche avant export ou archivage."
                      : "Associez d'abord un chef d'agence a cette agence pour activer cette signature."}
                  />
                </div>
              </div>
            </div>
          )}
      </CardContent>
        
      <CardFooter className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {step > 1 && (
            <Button variant="outline" onClick={() => setStep(step - 1)} disabled={isLoading}>
              ← Retour
            </Button>
          )}
          
          {step === 1 && (
            <Button
              onClick={() => setStep(2)}
              disabled={!form.agence || !form.terminal || isLoading || (form.typeIntervention === 'curative' && !form.sousEnsemble)}
              className="ml-auto bg-primary hover:bg-primary/90"
            >
              Suivant →
            </Button>
          )}
          
          {step === 2 && (
            <Button
              onClick={handleGoToValidation}
              disabled={
                isLoading ||
                (form.typeIntervention === 'preventive'
                  ? (!form.code || sousEnsemblesOptions.length === 0)
                  : (currentSousEnsembleAlreadyPrepared || (interventionItems.length === 0 && (!form.sousEnsemble || !form.code || (form.remplace === 'oui' && !form.remplacement)))))
              }
              className="ml-auto bg-primary hover:bg-primary/90"
            >
              Passer aux signatures →
            </Button>
          )}

          {step === 3 && (
            <div className="flex w-full flex-col gap-2 sm:ml-auto sm:w-auto sm:flex-row">
              <Button
                type="button"
                variant="outline"
                onClick={downloadValidationPdf}
                disabled={!technicienSignature || !chefAgenceSignature || !chefAgence || isLoading}
                className="w-full sm:w-auto"
              >
                Télécharger en PDF
              </Button>
              <Button 
                onClick={finish}
                disabled={!technicienSignature || !chefAgenceSignature || !chefAgence || isLoading}
                className="w-full bg-success text-success-foreground hover:bg-success/90 sm:w-auto"
              >
                {isLoading ? 'Enregistrement...' : 'Enregistrer la validation'}
              </Button>
            </div>
          )}
      </CardFooter>
    </Card>

    {geoWarn && (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
        <div className="w-full max-w-md rounded-xl border bg-background p-5 shadow-2xl">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-warning-muted-foreground">
            <AlertTriangle className="h-5 w-5" /> Hors de la zone de l'agence
          </h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Votre position est à <strong className="text-foreground">{formatDistance(geoWarn.distance)}</strong> de l'agence
            (tolérance {GEO_DEFAULT_RADIUS_M} m). Indiquez un motif pour valider quand même.
          </p>
          <textarea
            value={geoJustification}
            onChange={(e) => setGeoJustification(e.target.value)}
            rows={3}
            placeholder="Motif (accès, déplacement du terminal, imprécision GPS…)"
            className="mt-3 w-full rounded-md border border-input bg-background p-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => { geoJustifyResolveRef.current?.(null); setGeoWarn(null); }}
              className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={!geoJustification.trim()}
              onClick={() => { geoJustifyResolveRef.current?.(geoJustification.trim()); setGeoWarn(null); }}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              Valider malgré tout
            </button>
          </div>
        </div>
      </div>
    )}
    </motion.div>
  );
};

export default MaintenanceTab;
