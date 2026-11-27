import { useOutletContext } from 'react-router-dom';
import CcopePage from '@/pages/exploitation/CcopePage';
import EmptyState from '@/components/ui/empty-state';

// État comptable — espace Chef d'agence : opérations, salaires, performance et état détaillé de
// son agence. Versements et objectifs de l'agence modifiables (règles de la base, lot A).
const EtatComptableChefPage = () => {
  const { chefInfo, chefDetails } = useOutletContext() || {};
  const agence = chefDetails?.agenceEnCharge || (chefInfo?.nomAgence !== 'Agence non renseignée' ? chefInfo?.nomAgence : '') || '';
  if (!agence) return <EmptyState title="Agence non renseignée" description="Votre fiche n'est rattachée à aucune agence. Contactez l'exploitation." />;
  return <CcopePage fixedAgence={agence} canWrite />;
};

export default EtatComptableChefPage;
