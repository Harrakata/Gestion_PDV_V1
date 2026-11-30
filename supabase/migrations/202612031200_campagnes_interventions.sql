-- ============================================================
-- Campagnes : périodes trop courtes réparées ; planifier après une période trop courte ; modifier,
-- déplanifier, annuler ou rétablir une intervention de campagne.
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), APRÈS 202612021200_campagnes.sql.
-- Migration idempotente. Voir docs/SPEC-CAMPAGNES.md.
-- ============================================================

-- ── 1. Planifier : une période trop courte peut déborder jusqu'à la fin de la campagne ──
--  Période d'un jour créée par l'ancien découpage, ou plus d'interventions que de jours ouvrés
--  libres : la date peut aller du début de la période jusqu'à la fin de la campagne.
CREATE OR REPLACE FUNCTION public.campagne_planifier(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_campagne public.campagnes%ROWTYPE;
  v_ligne JSONB;
  v_e public.campagne_echeances%ROWTYPE;
  v_date DATE;
  v_creneau TEXT;
  v_tech TEXT;
  v_tech_nom TEXT;
  v_ref BIGINT;
  v_terminal TEXT;
  v_count INT := 0;
BEGIN
  SELECT * INTO v_campagne FROM public.campagnes WHERE id = (p->>'campagne_id')::uuid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Campagne introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF v_campagne.statut <> 'lancee' THEN
    RAISE EXCEPTION 'Seule une campagne lancée se planifie.' USING ERRCODE = '22023';
  END IF;

  FOR v_ligne IN SELECT * FROM jsonb_array_elements(coalesce(p->'lignes', '[]'::jsonb)) LOOP
    SELECT * INTO v_e FROM public.campagne_echeances WHERE id = (v_ligne->>'echeance_id')::bigint AND campagne_id = v_campagne.id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Intervention de campagne introuvable.' USING ERRCODE = 'P0002';
    END IF;
    IF v_e.statut <> 'a_planifier' THEN
      RAISE EXCEPTION 'Intervention déjà planifiée ou annulée (%).', coalesce(v_e.code_point_vente, v_e.agence_nom) USING ERRCODE = '22023';
    END IF;
    v_date := (v_ligne->>'date')::date;
    v_creneau := coalesce(v_ligne->>'creneau', 'matin');
    v_tech := nullif(btrim(coalesce(v_ligne->>'technicien_id', '')), '');
    v_tech_nom := nullif(v_ligne->>'technicien_nom', '');
    -- Une période trop courte peut déborder sur la suite de la campagne, jamais avant sa période
    -- ni après la fin de la campagne.
    IF v_date IS NULL OR v_date < v_e.periode_debut OR v_date > greatest(v_e.periode_fin, v_campagne.date_fin) THEN
      RAISE EXCEPTION 'Date hors de la période prévue pour % (du % au %).', coalesce(v_e.code_point_vente, v_e.agence_nom), v_e.periode_debut, greatest(v_e.periode_fin, v_campagne.date_fin) USING ERRCODE = '22023';
    END IF;
    IF v_date < current_date THEN
      RAISE EXCEPTION 'La date ne peut pas être passée (%).', coalesce(v_e.code_point_vente, v_e.agence_nom) USING ERRCODE = '22023';
    END IF;
    IF v_creneau NOT IN ('matin', 'apres_midi') THEN
      RAISE EXCEPTION 'Créneau invalide.' USING ERRCODE = '22023';
    END IF;
    IF v_tech IS NULL THEN
      RAISE EXCEPTION 'Choisissez le technicien (%).', coalesce(v_e.code_point_vente, v_e.agence_nom) USING ERRCODE = '22023';
    END IF;

    IF v_e.cible = '20xx' THEN
      IF v_e.agence_id IS NULL THEN
        RAISE EXCEPTION 'Agence inconnue (%).', v_e.agence_nom USING ERRCODE = '22023';
      END IF;
      -- Littéraux : agence_id et technicien_id suivent le type des tables agences / techniciens.
      EXECUTE format('INSERT INTO public.planning_maintenance (date_planification, creneau, region, agence_id, agence_nom, technicien_id, technicien_label, notes, statut, campagne_id)
                      VALUES (%L, %L, %L, %L, %L, %L, %L, %L, %L, %L) RETURNING id',
        v_date, v_creneau, v_e.region, v_e.agence_id, v_e.agence_nom, v_tech, coalesce(v_tech_nom, v_tech),
        'Campagne : ' || v_campagne.nom, 'planifiee', v_campagne.id)
      INTO v_ref;
    ELSE
      SELECT "terminalReference" INTO v_terminal FROM public.points_vente_mobi
      WHERE "pointVenteUid" = v_e.point_vente_uid AND statut = 'Actif' ORDER BY "dateDebutValidite" DESC LIMIT 1;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Point de vente % clôturé.', v_e.code_point_vente USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.mobi_planning (date_prevue, creneau, point_vente_uid, code_point_vente, agence_nom, region, terminal_reference,
        type, technicien_id, technicien_nom, notes, campagne_id, maj_par_nom)
      VALUES (v_date, v_creneau, v_e.point_vente_uid, v_e.code_point_vente, v_e.agence_nom, v_e.region, v_terminal,
        v_campagne.type_intervention, v_tech, v_tech_nom, 'Campagne : ' || v_campagne.nom, v_campagne.id, nullif(p->>'auteur', ''))
      RETURNING id INTO v_ref;
    END IF;

    UPDATE public.campagne_echeances SET statut = 'planifiee', planning_ref = v_ref, technicien_id = v_tech, technicien_nom = coalesce(v_tech_nom, technicien_nom)
    WHERE id = v_e.id;
    v_count := v_count + 1;
  END LOOP;
  RETURN jsonb_build_object('planifiees', v_count);
END
$$;
GRANT EXECUTE ON FUNCTION public.campagne_planifier(JSONB) TO authenticated;

-- ── 2. Agir sur une intervention de campagne (tout ou rien) ─────────────────
-- p : { echeance_id, action, date, creneau, technicien_id, technicien_nom, auteur }
--  modifier    : intervention planifiée → nouvelle date, créneau ou technicien (planning lié mis à jour)
--  deplanifier : intervention planifiée → planning lié annulé, intervention de nouveau « à planifier »
--  annuler     : intervention à planifier ou planifiée → annulée (planning lié annulé)
--  retablir    : intervention annulée → de nouveau « à planifier »
-- Une intervention MOBI déjà réalisée ne se modifie ni ne s'annule. La campagne doit être en cours.
CREATE OR REPLACE FUNCTION public.campagne_intervention(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_e public.campagne_echeances%ROWTYPE;
  v_campagne public.campagnes%ROWTYPE;
  v_action TEXT := coalesce(p->>'action', '');
  v_date DATE;
  v_creneau TEXT;
  v_tech TEXT;
  v_tech_nom TEXT;
  v_auteur TEXT := nullif(p->>'auteur', '');
  v_label TEXT;
  v_rows INT := 0;
BEGIN
  IF v_action NOT IN ('modifier', 'deplanifier', 'annuler', 'retablir') THEN
    RAISE EXCEPTION 'Action invalide.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_e FROM public.campagne_echeances WHERE id = (p->>'echeance_id')::bigint FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Intervention de campagne introuvable.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_campagne FROM public.campagnes WHERE id = v_e.campagne_id;
  IF v_campagne.statut <> 'lancee' THEN
    RAISE EXCEPTION 'Seule une campagne en cours se modifie.' USING ERRCODE = '22023';
  END IF;
  v_label := coalesce(v_e.code_point_vente, v_e.agence_nom);

  IF v_action = 'retablir' THEN
    IF v_e.statut <> 'annulee' THEN
      RAISE EXCEPTION 'Seule une intervention annulée se rétablit (%).', v_label USING ERRCODE = '22023';
    END IF;
    UPDATE public.campagne_echeances SET statut = 'a_planifier', planning_ref = NULL, updated_at = now() WHERE id = v_e.id;
    RETURN jsonb_build_object('statut', 'a_planifier');
  END IF;

  IF v_action IN ('modifier', 'deplanifier') AND v_e.statut <> 'planifiee' THEN
    RAISE EXCEPTION 'Intervention non planifiée (%).', v_label USING ERRCODE = '22023';
  END IF;
  IF v_action = 'annuler' AND v_e.statut = 'annulee' THEN
    RAISE EXCEPTION 'Intervention déjà annulée (%).', v_label USING ERRCODE = '22023';
  END IF;
  IF v_e.statut = 'planifiee' AND v_e.cible = 'mobi' AND EXISTS (
    SELECT 1 FROM public.mobi_planning WHERE id = v_e.planning_ref AND statut = 'realisee') THEN
    RAISE EXCEPTION 'Intervention déjà réalisée (%).', v_label USING ERRCODE = '22023';
  END IF;

  IF v_action = 'modifier' THEN
    v_date := (p->>'date')::date;
    v_creneau := coalesce(p->>'creneau', 'matin');
    v_tech := nullif(btrim(coalesce(p->>'technicien_id', '')), '');
    v_tech_nom := nullif(p->>'technicien_nom', '');
    IF v_date IS NULL OR v_date < v_e.periode_debut OR v_date > greatest(v_e.periode_fin, v_campagne.date_fin) THEN
      RAISE EXCEPTION 'Date hors de la période prévue pour % (du % au %).', v_label, v_e.periode_debut, greatest(v_e.periode_fin, v_campagne.date_fin) USING ERRCODE = '22023';
    END IF;
    IF v_date < current_date THEN
      RAISE EXCEPTION 'La date ne peut pas être passée (%).', v_label USING ERRCODE = '22023';
    END IF;
    IF v_creneau NOT IN ('matin', 'apres_midi') THEN
      RAISE EXCEPTION 'Créneau invalide.' USING ERRCODE = '22023';
    END IF;
    IF v_tech IS NULL THEN
      RAISE EXCEPTION 'Choisissez le technicien (%).', v_label USING ERRCODE = '22023';
    END IF;
    IF v_e.cible = '20xx' THEN
      -- Littéral : technicien_id suit le type de la table techniciens.
      EXECUTE format('UPDATE public.planning_maintenance SET date_planification = %L, creneau = %L, technicien_id = %L, technicien_label = %L, updated_at = now()
                      WHERE id = %L AND statut = %L',
        v_date, v_creneau, v_tech, coalesce(v_tech_nom, v_tech), v_e.planning_ref, 'planifiee');
      GET DIAGNOSTICS v_rows = ROW_COUNT;
    ELSE
      UPDATE public.mobi_planning SET date_prevue = v_date, creneau = v_creneau, technicien_id = v_tech, technicien_nom = v_tech_nom,
        maj_par_nom = coalesce(v_auteur, maj_par_nom)
      WHERE id = v_e.planning_ref AND statut = 'planifiee';
      GET DIAGNOSTICS v_rows = ROW_COUNT;
    END IF;
    IF v_rows = 0 THEN
      RAISE EXCEPTION 'Le planning de cette intervention n''est plus modifiable (%).', v_label USING ERRCODE = '22023';
    END IF;
    UPDATE public.campagne_echeances SET technicien_id = v_tech, technicien_nom = coalesce(v_tech_nom, technicien_nom), updated_at = now() WHERE id = v_e.id;
    RETURN jsonb_build_object('statut', 'planifiee');
  END IF;

  -- deplanifier / annuler : le planning lié (s'il y en a un) est annulé.
  IF v_e.statut = 'planifiee' AND v_e.planning_ref IS NOT NULL THEN
    IF v_e.cible = '20xx' THEN
      UPDATE public.planning_maintenance SET statut = 'annulee', updated_at = now() WHERE id = v_e.planning_ref AND statut = 'planifiee';
    ELSE
      UPDATE public.mobi_planning SET statut = 'annulee', maj_par_nom = coalesce(v_auteur, maj_par_nom) WHERE id = v_e.planning_ref AND statut = 'planifiee';
    END IF;
  END IF;
  UPDATE public.campagne_echeances
  SET statut = CASE v_action WHEN 'annuler' THEN 'annulee' ELSE 'a_planifier' END,
      planning_ref = CASE v_action WHEN 'annuler' THEN planning_ref ELSE NULL END,
      updated_at = now()
  WHERE id = v_e.id;
  RETURN jsonb_build_object('statut', CASE v_action WHEN 'annuler' THEN 'annulee' ELSE 'a_planifier' END);
END
$$;
GRANT EXECUTE ON FUNCTION public.campagne_intervention(JSONB) TO authenticated;

-- ── 3. Réparer les périodes trop courtes créées par l'ancien découpage ──────
--  L'ancien découpage suivait le calendrier : une campagne du 30/11 au 30/12 « par mois » avait une
--  période d'un jour (30/11) puis décembre. Une période de moins de la moitié de la durée prévue
--  (semaine 7 j, mois 30 j, trimestre 91 j, semestre 182 j, année 365 j) rejoint la période suivante :
--  elle se termine avec elle (jamais après la fin de la campagne). Les interventions restent les
--  mêmes ; seule la fin de leur période change. Sans période suivante, rien ne change. Rejouable.
WITH courtes AS (
  SELECT e.id,
         c.date_fin AS campagne_fin,
         (SELECT min(n.periode_fin) FROM public.campagne_echeances n
          WHERE n.campagne_id = e.campagne_id AND n.periode_debut > e.periode_fin) AS suivante_fin
  FROM public.campagne_echeances e
  JOIN public.campagnes c ON c.id = e.campagne_id
  WHERE c.statut = 'lancee'
    AND e.statut <> 'annulee'
    AND (e.periode_fin - e.periode_debut + 1) * 2 < CASE c.periodicite
          WHEN 'semaine' THEN 7 WHEN 'mois' THEN 30 WHEN 'trimestre' THEN 91 WHEN 'semestre' THEN 182 ELSE 365 END
)
UPDATE public.campagne_echeances e
SET periode_fin = least(courtes.suivante_fin, courtes.campagne_fin), updated_at = now()
FROM courtes
WHERE e.id = courtes.id AND courtes.suivante_fin IS NOT NULL;
