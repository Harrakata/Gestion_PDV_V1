import { useOutletContext } from 'react-router-dom';
import CampagnesTechnicienPanel from '@/components/campagnes/CampagnesTechnicienPanel';

/** Espace Chef d'agence → Campagnes : interventions de campagne de son agence (lecture seule). */
const CampagnesChefPage = () => {
  const { nomAgence, chefInfo, chefDetails } = useOutletContext() || {};
  return <CampagnesTechnicienPanel agence={{ nom: nomAgence, code: chefDetails?.codePDV ?? chefInfo?.codePDV ?? null }} />;
};

export default CampagnesChefPage;
