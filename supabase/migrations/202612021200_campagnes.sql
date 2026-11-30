-- ============================================================
-- Campagnes d'interventions (terminaux 20XX et MOBI) sur un ensemble d'agences.
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), APRÈS 202612011200_mobi_maintenance.sql
-- (planning MOBI) et la table planning_maintenance (database_setup.md). Migration idempotente.
-- Voir docs/SPEC-CAMPAGNES.md.
-- ============================================================
--  Une campagne : période, périmètre (régions, secteurs, agences), cibles (20XX, MOBI), type
--  d'intervention, nombre d'interventions par agence (20XX) ou par point de vente (MOBI) et par
--  période (semaine, mois, trimestre, semestre, année), mode de planification (Exploitation ou
--  techniciens des zones).
--  Lancer la campagne crée ses « échéances » : une ligne par intervention due (agence ou point de
--  vente, période, rang). Planifier une échéance crée une ligne du planning existant
--  (planning_maintenance pour les 20XX, mobi_planning pour les MOBI) marquée de la campagne.
--  L'exécution se lit sur ces plannings (intervention enregistrée).
--  Lancement, planification et clôture passent par des fonctions de la base : tout ou rien.
-- ============================================================

-- ── 1. Campagnes ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.campagnes (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nom                 TEXT NOT NULL CHECK (btrim(nom) <> ''),
  description         TEXT,
  date_debut          DATE NOT NULL,
  date_fin            DATE NOT NULL,
  cibles              TEXT[] NOT NULL CHECK (cardinality(cibles) > 0 AND cibles <@ ARRAY['20xx', 'mobi']),
  type_intervention   TEXT NOT NULL DEFAULT 'preventive' CHECK (type_intervention IN ('preventive', 'curative')),
  nb_interventions    INT NOT NULL DEFAULT 1 CHECK (nb_interventions BETWEEN 1 AND 31),
  periodicite         TEXT NOT NULL CHECK (periodicite IN ('semaine', 'mois', 'trimestre', 'semestre', 'annee')),
  mode_planification  TEXT NOT NULL CHECK (mode_planification IN ('exploitation', 'technicien')),
  perimetre           JSONB NOT NULL DEFAULT '{}'::jsonb,   -- { regions: [], secteurs: [], agences: [codePDV] }
  statut              TEXT NOT NULL DEFAULT 'brouillon' CHECK (statut IN ('brouillon', 'lancee', 'cloturee', 'annulee')),
  lancee_le           TIMESTAMPTZ,
  maj_par_nom         TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT campagnes_periode CHECK (date_fin >= date_debut)
);
CREATE INDEX IF NOT EXISTS campagnes_statut_idx ON public.campagnes (statut, date_debut DESC);

-- ── 2. Échéances : les interventions dues ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.campagne_echeances (
  id                BIGSERIAL PRIMARY KEY,
  campagne_id       UUID NOT NULL REFERENCES public.campagnes(id) ON DELETE CASCADE,
  cible             TEXT NOT NULL CHECK (cible IN ('20xx', 'mobi')),
  agence_code       TEXT NOT NULL,          -- codePDV
  agence_id         TEXT,                   -- agences.id (planning 20XX)
  agence_nom        TEXT,
  region            TEXT,
  secteur           TEXT,
  point_vente_uid   TEXT,                   -- MOBI : point de vente concerné
  code_point_vente  TEXT,
  periode_debut     DATE NOT NULL,
  periode_fin       DATE NOT NULL,
  rang              INT NOT NULL DEFAULT 1,
  zone_id           UUID,
  zone_nom          TEXT,
  technicien_id     TEXT,                   -- responsable prévu (zone), puis technicien planifié
  technicien_nom    TEXT,
  statut            TEXT NOT NULL DEFAULT 'a_planifier' CHECK (statut IN ('a_planifier', 'planifiee', 'annulee')),
  planning_ref      BIGINT,                 -- planning_maintenance.id (20XX) ou mobi_planning.id (MOBI)
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT campagne_echeances_periode CHECK (periode_fin >= periode_debut),
  CONSTRAINT campagne_echeances_mobi CHECK (cible = '20xx' OR point_vente_uid IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS campagne_echeances_uniq
  ON public.campagne_echeances (campagne_id, cible, agence_code, coalesce(point_vente_uid, ''), periode_debut, rang);
CREATE INDEX IF NOT EXISTS campagne_echeances_technicien_idx ON public.campagne_echeances (technicien_id, statut);
CREATE INDEX IF NOT EXISTS campagne_echeances_campagne_idx ON public.campagne_echeances (campagne_id, statut);

-- ── 3. Lien avec les plannings existants ────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.planning_maintenance') IS NOT NULL THEN
    ALTER TABLE public.planning_maintenance ADD COLUMN IF NOT EXISTS campagne_id UUID;
    CREATE INDEX IF NOT EXISTS idx_planning_maintenance_campagne ON public.planning_maintenance (campagne_id);
  ELSE
    RAISE NOTICE 'Table planning_maintenance absente : campagnes 20XX impossibles (créer la table, cf. database_setup.md, puis relancer).';
  END IF;
  IF to_regclass('public.mobi_planning') IS NULL THEN
    RAISE NOTICE 'Table mobi_planning absente : campagnes MOBI impossibles (appliquer 202612011200_mobi_maintenance.sql, puis relancer).';
  END IF;
END $$;

-- ── 4. RLS et horodatage ────────────────────────────────────────────────────
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['campagnes', 'campagne_echeances'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = 'Allow app access on ' || t) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (auth.role() = ''authenticated'') WITH CHECK (auth.role() = ''authenticated'')', 'Allow app access on ' || t, t);
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.campagnes_touch()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS zz_touch ON public.campagnes;
CREATE TRIGGER zz_touch BEFORE UPDATE ON public.campagnes FOR EACH ROW EXECUTE FUNCTION public.campagnes_touch();
DROP TRIGGER IF EXISTS zz_touch ON public.campagne_echeances;
CREATE TRIGGER zz_touch BEFORE UPDATE ON public.campagne_echeances FOR EACH ROW EXECUTE FUNCTION public.campagnes_touch();

-- ── 5. Lancer : créer les échéances ─────────────────────────────────────────
-- p : { campagne_id, echeances: [{ cible, agence_code, agence_id, agence_nom, region, secteur,
--       point_vente_uid, code_point_vente, periode_debut, periode_fin, rang, zone_id, zone_nom,
--       technicien_id, technicien_nom }], auteur }
CREATE OR REPLACE FUNCTION public.campagne_lancer(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_campagne public.campagnes%ROWTYPE;
  v_count INT;
BEGIN
  SELECT * INTO v_campagne FROM public.campagnes WHERE id = (p->>'campagne_id')::uuid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Campagne introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF v_campagne.statut <> 'brouillon' THEN
    RAISE EXCEPTION 'Cette campagne est déjà lancée, clôturée ou annulée.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p->'echeances') <> 'array' OR jsonb_array_length(p->'echeances') = 0 THEN
    RAISE EXCEPTION 'Aucune intervention à créer : vérifiez le périmètre.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.campagne_echeances (campagne_id, cible, agence_code, agence_id, agence_nom, region, secteur, point_vente_uid,
    code_point_vente, periode_debut, periode_fin, rang, zone_id, zone_nom, technicien_id, technicien_nom)
  SELECT v_campagne.id, e->>'cible', e->>'agence_code', nullif(e->>'agence_id', ''), e->>'agence_nom', e->>'region', e->>'secteur',
    nullif(e->>'point_vente_uid', ''), nullif(e->>'code_point_vente', ''), (e->>'periode_debut')::date, (e->>'periode_fin')::date,
    coalesce((e->>'rang')::int, 1), nullif(e->>'zone_id', '')::uuid, nullif(e->>'zone_nom', ''), nullif(e->>'technicien_id', ''), nullif(e->>'technicien_nom', '')
  FROM jsonb_array_elements(p->'echeances') e
  WHERE (e->>'cible') = ANY (v_campagne.cibles);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> jsonb_array_length(p->'echeances') THEN
    RAISE EXCEPTION 'Interventions hors des cibles de la campagne.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.campagne_echeances WHERE campagne_id = v_campagne.id
             AND (periode_debut < v_campagne.date_debut OR periode_fin > v_campagne.date_fin)) THEN
    RAISE EXCEPTION 'Interventions hors de la période de la campagne.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.campagnes SET statut = 'lancee', lancee_le = now(), maj_par_nom = coalesce(nullif(p->>'auteur', ''), maj_par_nom) WHERE id = v_campagne.id;
  RETURN jsonb_build_object('campagne_id', v_campagne.id, 'echeances', v_count);
END
$$;
GRANT EXECUTE ON FUNCTION public.campagne_lancer(JSONB) TO authenticated;

-- ── 6. Planifier des échéances (Exploitation ou technicien de la zone) ───────
-- p : { campagne_id, lignes: [{ echeance_id, date, creneau, technicien_id, technicien_nom }], auteur }
-- Crée les lignes de planning (planning_maintenance / mobi_planning) ; les contraintes de ces
-- plannings s'appliquent (agence et technicien par créneau en 20XX, point de vente par jour en MOBI).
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
    IF v_date IS NULL OR v_date < v_e.periode_debut OR v_date > v_e.periode_fin THEN
      RAISE EXCEPTION 'Date hors de la période prévue pour % (du % au %).', coalesce(v_e.code_point_vente, v_e.agence_nom), v_e.periode_debut, v_e.periode_fin USING ERRCODE = '22023';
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

-- ── 7. Clôturer ou annuler ──────────────────────────────────────────────────
-- Clôturer : les interventions non planifiées sont abandonnées ; le planning reste.
-- Annuler : en plus, les interventions planifiées à venir sont annulées dans les plannings.
CREATE OR REPLACE FUNCTION public.campagne_terminer(p_campagne UUID, p_action TEXT, p_auteur TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_campagne public.campagnes%ROWTYPE;
  v_annulees INT := 0;
BEGIN
  IF p_action NOT IN ('cloturer', 'annuler') THEN
    RAISE EXCEPTION 'Action invalide.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_campagne FROM public.campagnes WHERE id = p_campagne FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Campagne introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF v_campagne.statut IN ('cloturee', 'annulee') THEN
    RAISE EXCEPTION 'Campagne déjà clôturée ou annulée.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.campagne_echeances SET statut = 'annulee' WHERE campagne_id = p_campagne AND statut = 'a_planifier';
  IF p_action = 'annuler' THEN
    IF to_regclass('public.planning_maintenance') IS NOT NULL THEN
      UPDATE public.planning_maintenance SET statut = 'annulee'
      WHERE campagne_id = p_campagne AND statut = 'planifiee' AND date_planification >= current_date;
    END IF;
    IF to_regclass('public.mobi_planning') IS NOT NULL THEN
      UPDATE public.mobi_planning SET statut = 'annulee', maj_par_nom = coalesce(p_auteur, maj_par_nom)
      WHERE campagne_id = p_campagne AND statut = 'planifiee' AND date_prevue >= current_date;
      GET DIAGNOSTICS v_annulees = ROW_COUNT;
    END IF;
  END IF;
  UPDATE public.campagnes SET statut = CASE p_action WHEN 'cloturer' THEN 'cloturee' ELSE 'annulee' END,
    maj_par_nom = coalesce(p_auteur, maj_par_nom) WHERE id = p_campagne;
  RETURN jsonb_build_object('statut', CASE p_action WHEN 'cloturer' THEN 'cloturee' ELSE 'annulee' END);
END
$$;
GRANT EXECUTE ON FUNCTION public.campagne_terminer(UUID, TEXT, TEXT) TO authenticated;

-- ── 8. Temps réel (suivi de la planification par les techniciens) ───────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publication supabase_realtime absente : les campagnes seront relues chaque minute.';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'campagne_echeances') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.campagne_echeances;
  END IF;
END $$;

SELECT 'Campagnes installées' AS resultat;
