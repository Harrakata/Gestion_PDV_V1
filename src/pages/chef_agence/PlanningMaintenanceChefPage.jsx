import { useOutletContext } from 'react-router-dom';
import MonPlanningTechnicien from '@/components/planning/MonPlanningTechnicien';

/** Espace Chef d'agence → Planning Maintenance : plannings 20XX et MOBI de son agence (lecture). */
const PlanningMaintenanceChefPage = () => {
  const { nomAgence } = useOutletContext() || {};
  return <MonPlanningTechnicien agence={{ nom: nomAgence }} />;
};

export default PlanningMaintenanceChefPage;
