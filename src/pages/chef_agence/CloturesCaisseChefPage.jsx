import { useMemo } from 'react';
import { useOutletContext } from 'react-router-dom';
import ClotureCaisseSupervision from '@/components/caisse/ClotureCaisseSupervision';
import EmptyState from '@/components/ui/empty-state';
import { DECLARANTS } from '@/features/caisse/clotureCaisseModel';

// Clôtures de caisse — espace Chef d'agence : réception, rapprochement et décision sur les écarts.
const CloturesCaisseChefPage = () => {
  const { chefInfo, chefDetails } = useOutletContext() || {};
  const agence = chefDetails?.agenceEnCharge || (chefInfo?.nomAgence !== 'Agence non renseignée' ? chefInfo?.nomAgence : '') || '';
  const scope = useMemo(() => ({ kind: 'agence', agences: [agence] }), [agence]);
  const nom = chefInfo?.nomChef || [chefDetails?.prenom, chefDetails?.nom].filter(Boolean).join(' ') || "Chef d'agence";

  if (!agence) return <EmptyState title="Agence non renseignée" description="Votre fiche n'est rattachée à aucune agence. Contactez l'exploitation." />;
  return (
    <ClotureCaisseSupervision
      scope={scope}
      canAct
      actor={{ nom, role: DECLARANTS.CHEF_AGENCE }}
      description={`Recevez les caisses des guichetières de ${agence}, puis traitez les écarts.`}
    />
  );
};

export default CloturesCaisseChefPage;
