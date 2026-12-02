import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import MonPlanningTechnicien from '@/components/planning/MonPlanningTechnicien';
import InterventionsAValider from '@/components/validationIntervention/InterventionsAValider';
import ValidationInterventionDialog from '@/components/validationIntervention/ValidationInterventionDialog';
import { useFeature } from '@/hooks/useFeatureFlags';
import { useInterventionValidations } from '@/hooks/useInterventionValidations';
import { DESTINATAIRES, VALIDATION_FEATURES, VALIDATION_STATUTS } from '@/features/validationIntervention/validationInterventionModel';

/**
 * Espace Chef d'agence → Planning Maintenance : plannings 20XX et MOBI de son agence (lecture).
 * Avec la validation des interventions : les interventions envoyées par les techniciens sont à
 * signer et valider ici (liste en tête, ou clic sur l'intervention « à valider » du planning).
 */
const PlanningMaintenanceChefPage = () => {
  const { nomAgence, chefInfo, chefDetails } = useOutletContext() || {};
  const validation20xx = useFeature(VALIDATION_FEATURES['20xx']);
  const validationMobi = useFeature(VALIDATION_FEATURES.mobi);
  const enabled = (validation20xx || validationMobi) && Boolean(nomAgence);
  const { rows, reload, repository } = useInterventionValidations(
    { agenceNom: nomAgence, role: DESTINATAIRES.CHEF_AGENCE, statuts: [VALIDATION_STATUTS.EN_ATTENTE] },
    { enabled, name: 'validations-chef-agence' },
  );
  const [openId, setOpenId] = useState(null);
  const chefNom = chefInfo?.nomChef || [chefDetails?.prenom, chefDetails?.nom].filter(Boolean).join(' ');

  return (
    <div className="space-y-6">
      {enabled ? <InterventionsAValider rows={rows} onOpen={setOpenId} /> : null}
      <MonPlanningTechnicien
        agence={{ nom: nomAgence }}
        validations={enabled ? rows : null}
        onValidationOpen={enabled ? setOpenId : null}
      />
      {enabled ? (
        <ValidationInterventionDialog
          repository={repository}
          validationId={openId}
          signataireNom={chefNom}
          onClose={() => setOpenId(null)}
          onDone={reload}
        />
      ) : null}
    </div>
  );
};

export default PlanningMaintenanceChefPage;
