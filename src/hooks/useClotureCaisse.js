import { useCallback, useMemo, useRef, useState } from 'react';
import { publicSupabase, supabase } from '@/lib/supabaseClient';
import { loadAppSetting } from '@/lib/appSettings';
import { reportError } from '@/lib/errors';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { createClotureCaisseRepository } from '@/features/caisse/clotureCaisseRepository';
import {
  CLOTURE_SETTING_KEY, DEFAULT_CLOTURE_SETTINGS, addDays, buildClotureRows, buildDueIndex, codeOf, findRecidives, localDay,
  readClotureSettings, snapshotOf, storedFactOf,
} from '@/features/caisse/clotureCaisseModel';

// L'état du système change une fois par jour : inutile de le relire à chaque clôture.
const SYSTEM_INTERVAL = 15 * 60 * 1000;

/**
 * Clôtures de caisse d'un périmètre sur une période, évaluées contre l'état du système.
 * @param scope { kind: 'guichetiere' | 'agence' | 'secteur' | 'national', person?, agences?, secteur? }
 * @param period { from, to } jours AAAA-MM-JJ
 */
export function useClotureCaisse({ scope, period, enabled = true }) {
  const repository = useMemo(() => createClotureCaisseRepository(supabase, publicSupabase), []);
  const [settings, setSettings] = useState(DEFAULT_CLOTURE_SETTINGS);
  const [people, setPeople] = useState([]);
  const [agences, setAgences] = useState(null);
  const [clotures, setClotures] = useState([]);
  const [windowClotures, setWindowClotures] = useState([]);
  const [operations, setOperations] = useState([]);
  const [lastSystemDay, setLastSystemDay] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [systemError, setSystemError] = useState(null);
  const scopeRef = useRef(null);

  const today = localDay();
  const scopeKey = JSON.stringify({ kind: scope.kind, code: scope.person?.codePrepose, agences: scope.agences, secteur: scope.secteur });
  const resetKey = `${scopeKey}|${period.from}|${period.to}`;

  // Périmètre : agences et guichetières concernées (lu une fois par périmètre).
  const resolveScope = useCallback(async () => {
    if (scopeRef.current?.key === scopeKey) return scopeRef.current;
    let names;
    let list;
    if (scope.kind === 'guichetiere') {
      names = scope.agences || [];
      list = scope.person ? [scope.person] : [];
    } else if (scope.kind === 'national') {
      names = undefined;
      list = await repository.peopleOf(undefined);
    } else {
      names = scope.kind === 'secteur' ? await repository.agencesOfSecteur(scope.secteur) : (scope.agences || []).filter(Boolean);
      list = await repository.peopleOf(names);
    }
    scopeRef.current = { key: scopeKey, agences: names, people: list };
    return scopeRef.current;
  }, [repository, scopeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const cloturesFilter = (resolved) => (scope.kind === 'guichetiere'
    ? { codes: [codeOf(scope.person?.codePrepose)].filter(Boolean) }
    : { agences: resolved.agences });

  const loadClotures = useCallback(async () => {
    try {
      const resolved = await resolveScope();
      const value = await loadAppSetting(CLOTURE_SETTING_KEY).catch((cause) => { reportError(cause, { where: 'useClotureCaisseSettings' }); return null; });
      const nextSettings = readClotureSettings(value);
      const windowFrom = addDays(today, -(nextSettings.recidiveJours - 1));
      const filter = cloturesFilter(resolved);
      const [inPeriod, inWindow] = await Promise.all([
        repository.list({ from: period.from, to: period.to, ...filter }),
        repository.list({ from: windowFrom, to: today, ...filter }),
      ]);
      setSettings(nextSettings);
      setAgences(resolved.agences ?? null);
      setPeople(resolved.people);
      setClotures(inPeriod);
      setWindowClotures(inWindow);
      setError(null);
    } catch (cause) {
      setError(cause);
    } finally {
      setLoading(false);
    }
  }, [repository, resolveScope, period.from, period.to, today]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadSystem = useCallback(async () => {
    try {
      const resolved = await resolveScope();
      const codes = scope.kind === 'national' ? undefined : resolved.people.map((person) => person.codePrepose);
      const [last, rows] = await Promise.all([
        repository.lastSystemDay(),
        repository.systemOperations({ from: period.from, to: period.to, codes }),
      ]);
      setLastSystemDay(last);
      setOperations(rows);
      setSystemError(null);
    } catch (cause) {
      reportError(cause, { where: 'useClotureCaisseSystem' });
      setSystemError(cause);
    }
  }, [repository, resolveScope, period.from, period.to, scope.kind]);

  useLiveRefresh('clotures-caisse', [
    { key: 'clotures', tables: ['clotures_caisse'], load: loadClotures },
    { key: 'systeme', minInterval: SYSTEM_INTERVAL, load: loadSystem },
  ], { enabled, resetKey });

  const reload = useCallback(async () => {
    await Promise.all([loadClotures(), loadSystem()]);
  }, [loadClotures, loadSystem]);

  const dueIndex = useMemo(() => buildDueIndex(operations, lastSystemDay), [operations, lastSystemDay]);
  const rows = useMemo(
    () => buildClotureRows({ clotures, dueIndex, people, settings, from: period.from, to: period.to }),
    [clotures, dueIndex, people, settings, period.from, period.to],
  );

  // Récidives : écart évalué quand il est affiché, sinon dernier écart enregistré.
  const recidives = useMemo(() => {
    const live = new Map(rows.filter((row) => row.cloture).map((row) => [row.cloture.id, row]));
    const facts = windowClotures.map((cloture) => {
      const row = live.get(cloture.id);
      return row ? { code: row.code, nom: row.nom, agence: row.agence, day: row.day, ecart: row.ecart, horsTolerance: row.horsTolerance } : storedFactOf(cloture);
    });
    return findRecidives(facts, settings, today);
  }, [rows, windowClotures, settings, today]);

  const pendingSnapshots = useMemo(() => rows.filter((row) => row.cloture && snapshotOf(row.cloture, row)).length, [rows]);

  return {
    repository, settings, people, agences, rows, recidives, dueIndex, lastSystemDay, pendingSnapshots,
    loading, error, systemError, reload,
  };
}

export default useClotureCaisse;
