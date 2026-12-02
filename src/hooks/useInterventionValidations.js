import { useCallback, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { STORAGE_BUCKET } from '@/lib/clientConfig';
import { reportError } from '@/lib/errors';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { VALIDATION_TABLE } from '@/features/validationIntervention/validationInterventionModel';
import {
  createValidationInterventionRepository, isValidationNotInstalledError,
} from '@/features/validationIntervention/validationInterventionRepository';

/**
 * Demandes de validation d'intervention d'un périmètre, tenues à jour (temps réel, sinon lecture
 * espacée). scope : { technicienId } | { agenceNom, role } | { matricule, role }, + cible, statuts.
 * Ne lit rien tant que `enabled` est faux (fonctionnalité désactivée, périmètre inconnu).
 */
export function useInterventionValidations(scope, { enabled = true, name = 'validations-intervention' } = {}) {
  const repository = useMemo(() => createValidationInterventionRepository(supabase, { bucket: STORAGE_BUCKET }), []);
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [notInstalled, setNotInstalled] = useState(false);
  const scopeKey = JSON.stringify(scope || {});
  const hasScope = Boolean((scope?.technicienId != null && String(scope.technicienId) !== '') || scope?.agenceNom || scope?.matricule);

  const load = useCallback(async () => {
    try {
      setRows(await repository.list(scope || {}));
      setNotInstalled(false);
    } catch (error) {
      if (isValidationNotInstalledError(error)) setNotInstalled(true);
      else reportError(error, { where: name });
    } finally {
      setLoaded(true);
    }
  }, [repository, scopeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useLiveRefresh(name, [{ key: 'validations', tables: [VALIDATION_TABLE], load }], {
    enabled: enabled && hasScope && !notInstalled,
    resetKey: scopeKey,
  });

  return { rows, loaded, notInstalled, reload: load, repository };
}

export default useInterventionValidations;
