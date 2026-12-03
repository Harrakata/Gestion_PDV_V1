import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/use-toast';
import PlanningRequestsTable from '@/components/maintenance/PlanningRequestsTable';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { supabase } from '@/lib/supabaseClient';
import { describeError, reportError } from '@/lib/errors';
import { DEMANDE_STATUTS, asPlanningRequest } from '@/features/mobi/mobiDemandesModel';
import { MOBI_DEMANDES_TABLE, createMobiDemandesRepository, isMobiDemandesNotInstalledError } from '@/features/mobi/mobiDemandesRepository';

const NIVEAUX = {
  chef: {
    attente: DEMANDE_STATUTS.PENDING_CHEF,
    badge: 'warning',
    compteur: 'En attente chef',
    description: "Validez d'abord les demandes de vos techniciens avant leur transmission à l'Exploitation.",
    ok: { title: 'Demande transmise', description: "La demande a été validée puis transmise à l'Exploitation." },
    ko: { title: 'Demande refusée', description: "La demande a été refusée par le chef d'agence." },
  },
  exploitation: {
    attente: DEMANDE_STATUTS.PENDING_EXPLOITATION,
    badge: 'info',
    compteur: 'En attente exploitation',
    description: "Validez les demandes déjà approuvées par le chef d'agence : la modification est appliquée au planning MOBI.",
    ok: { title: 'Demande validée', description: 'La modification a été appliquée au planning MOBI.' },
    ko: { title: 'Demande refusée', description: "La demande a été refusée par l'Exploitation." },
  },
};

/**
 * Demandes de modification du planning MOBI faites par les techniciens (comme pour le 20XX) :
 * le chef d'agence les valide ou les refuse, puis l'Exploitation (qui applique la modification).
 *
 * @param niveau    'chef' | 'exploitation'
 * @param agenceNom agence du chef (ses demandes seulement) ; toutes pour l'Exploitation
 * @param canWrite  boutons Valider / Refuser actifs (lecture seule sinon)
 * @param auteur    nom enregistré comme auteur du traitement
 */
const MobiDemandesCard = ({ niveau, agenceNom = null, canWrite = true, auteur = null }) => {
  const { toast } = useToast();
  const repository = useMemo(() => createMobiDemandesRepository(supabase), []);
  const config = NIVEAUX[niveau];
  const [demandes, setDemandes] = useState([]);
  const [notInstalled, setNotInstalled] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const scoped = niveau === 'exploitation' || Boolean(agenceNom);

  const load = async () => {
    try {
      setDemandes(await repository.list({ agenceNom: niveau === 'chef' ? agenceNom : null }));
      setNotInstalled(false);
    } catch (error) {
      if (isMobiDemandesNotInstalledError(error)) setNotInstalled(true);
      else reportError(error, { where: 'MobiDemandesCard' });
    }
  };
  useLiveRefresh(`mobi-demandes-${niveau}`, [{ key: 'demandes', tables: [MOBI_DEMANDES_TABLE], load }], { enabled: scoped, resetKey: agenceNom });

  const traiter = async (demande, approuver) => {
    setBusyId(demande.id);
    try {
      await repository.traiter({ id: demande.id, niveau, approuver, auteur });
      const message = approuver ? config.ok : config.ko;
      toast({ ...message, className: approuver ? 'bg-success text-success-foreground' : 'bg-muted text-foreground' });
      await load();
    } catch (error) {
      toast({ title: 'Traitement impossible', description: describeError(error, 'MobiDemandesCard'), variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  if (!scoped) return null;
  const enAttente = demandes.filter((demande) => demande.statut === config.attente).length;
  return (
    <Card data-mobi-demandes={niveau}>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="text-primary">Demandes de modification des techniciens</CardTitle>
            <CardDescription>{config.description}</CardDescription>
          </div>
          {notInstalled ? null : <Badge variant={config.badge} className="shrink-0">{config.compteur} : {enAttente}</Badge>}
        </div>
      </CardHeader>
      <CardContent>
        {notInstalled ? (
          <EmptyState compact plain title="Demandes de modification MOBI non installées" description="Appliquez la migration 202612071200_mobi_planning_demandes.sql." />
        ) : (
          <PlanningRequestsTable
            requests={demandes.map(asPlanningRequest)}
            showAgence={niveau === 'exploitation'}
            pointOf={(demande) => [demande.code_point_vente, demande.terminal_reference].filter(Boolean).join(' · ')}
            commentFirst={niveau}
            canProcess={(demande) => demande.statut === config.attente}
            onProcess={traiter}
            disabled={!canWrite || busyId != null}
            emptyText="Aucune demande de modification MOBI."
          />
        )}
      </CardContent>
    </Card>
  );
};

export default MobiDemandesCard;
