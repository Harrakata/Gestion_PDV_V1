import { useOutletContext } from 'react-router-dom';
import ClotureCaisseGuichetiere from '@/components/caisse/ClotureCaisseGuichetiere';

// Clôture de caisse — espace Guichetière : déclaration du soir et suivi de ses écarts.
const ClotureCaissePage = () => {
  const { guichetiereDetails } = useOutletContext() || {};
  return <ClotureCaisseGuichetiere person={guichetiereDetails} agence={guichetiereDetails?.agenceAssigne || ''} />;
};

export default ClotureCaissePage;
