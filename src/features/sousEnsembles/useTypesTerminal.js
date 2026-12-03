// Modèles de terminal configurés (Configuration → Modèles et sous-ensembles), relus quand un modèle
// change : leurs types alimentent les listes « Type terminal » (typesTerminalConfigures).
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { reportError } from '@/lib/errors';
import { createRattachementsRepository } from './rattachementsRepository.js';

export const TERMINAL_MODELES_UPDATED = 'terminal-modeles-updated';

/** Signale aux listes ouvertes qu'un modèle de terminal a été créé, modifié ou supprimé. */
export const notifyTerminalModelesUpdated = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(TERMINAL_MODELES_UPDATED));
};

/** @returns les modèles de terminal configurés ([] tant que le catalogue n'est pas installé). */
export function useModelesTerminal() {
  const [modeles, setModeles] = useState([]);
  const load = useCallback(async () => {
    try {
      setModeles(await createRattachementsRepository(supabase).loadModelesTerminal());
    } catch (error) {
      reportError(error, { where: 'useModelesTerminal' });
    }
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(TERMINAL_MODELES_UPDATED, load);
    return () => window.removeEventListener(TERMINAL_MODELES_UPDATED, load);
  }, [load]);
  return modeles;
}
