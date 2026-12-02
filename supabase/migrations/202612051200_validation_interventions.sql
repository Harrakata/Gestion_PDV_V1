-- ============================================================
-- Validation des interventions à distance (Terminaux 20XX et Terminaux MOBI).
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), APRÈS 202612011200_mobi_maintenance.sql.
-- Migration idempotente. Voir docs/SPEC-VALIDATION-INTERVENTIONS.md.
-- ============================================================
--  Fonctionnalités « validation-intervention-20xx » et « validation-intervention-mobi » (une par
--  type de terminal, désactivées par défaut). Activées :
--  - le technicien signe seul et ENVOIE l'intervention : c'est une demande de validation, rien
--    n'est encore écrit dans les interventions, le stock ni le parc ;
--  - le destinataire (chef d'agence ; pour MOBI, chef d'agence ou guichetière au choix du
--    technicien) signe et VALIDE : la base enregistre alors l'intervention, applique les
--    remplacements et clôt le planning, tout ou rien ; la fiche d'intervention est ensuite générée ;
--  - il peut aussi REFUSER, avec un motif : rien n'est écrit, le technicien est prévenu ;
--  - le technicien peut relancer une demande en attente (au plus une fois toutes les 30 minutes).
--  Une pièce ou un terminal de remplacement est réservé par la demande en attente.
-- ============================================================

-- ── 1. Demandes de validation ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.interventions_validations (
  id                     BIGSERIAL PRIMARY KEY,
  cible                  TEXT NOT NULL CHECK (cible IN ('20xx', 'mobi')),
  statut                 TEXT NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente', 'validee', 'refusee')),
  -- Où
  region                 TEXT,
  agence_id              TEXT,
  agence_nom             TEXT,
  agence_code_pdv        TEXT,
  terminal_id            TEXT,            -- 20XX : terminaux.id
  terminal_reference     TEXT,
  point_vente_uid        TEXT,            -- MOBI
  code_point_vente       TEXT,
  planning_id            BIGINT,          -- MOBI : mobi_planning.id (intervention planifiée)
  -- Quoi
  type_intervention      TEXT,
  resume                 TEXT,            -- une ligne, pour les listes
  payload                JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'), -- ce qui sera enregistré à la validation
  fiche                  JSONB NOT NULL DEFAULT '{}'::jsonb,                     -- données de la fiche d'intervention
  remplacements          TEXT[] NOT NULL DEFAULT '{}',                           -- références réservées (minuscules)
  date_intervention      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Qui
  technicien_id          TEXT,
  technicien_nom         TEXT,
  signature_technicien   TEXT NOT NULL CHECK (signature_technicien LIKE 'data:image/%'),
  destinataire_role      TEXT NOT NULL CHECK (destinataire_role IN ('chef_agence', 'guichetiere')),
  destinataire_id        TEXT,
  destinataire_matricule TEXT,
  destinataire_nom       TEXT NOT NULL CHECK (btrim(destinataire_nom) <> ''),
  -- Suite
  rappels                INT NOT NULL DEFAULT 0,
  dernier_rappel_le      TIMESTAMPTZ,
  signature_validation   TEXT CHECK (signature_validation IS NULL OR signature_validation LIKE 'data:image/%'),
  traitee_le             TIMESTAMPTZ,
  traitee_par_nom        TEXT,
  motif_refus            TEXT,
  refus_vu_le            TIMESTAMPTZ,
  intervention_id        TEXT,            -- interventions_maintenance.id ou mobi_interventions.id
  fiche_url              TEXT,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT interventions_validations_20xx CHECK (cible <> '20xx' OR (terminal_id IS NOT NULL AND destinataire_role = 'chef_agence')),
  CONSTRAINT interventions_validations_mobi CHECK (cible <> 'mobi' OR point_vente_uid IS NOT NULL),
  CONSTRAINT interventions_validations_validee CHECK (statut <> 'validee' OR (signature_validation IS NOT NULL AND intervention_id IS NOT NULL)),
  CONSTRAINT interventions_validations_refusee CHECK (statut <> 'refusee' OR btrim(coalesce(motif_refus, '')) <> '')
);
-- Le technicien a vu la validation (cloche « Intervention(s) validée(s) »).
ALTER TABLE public.interventions_validations ADD COLUMN IF NOT EXISTS validation_vue_le TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS interventions_validations_agence_idx ON public.interventions_validations (statut, agence_nom);
CREATE INDEX IF NOT EXISTS interventions_validations_technicien_idx ON public.interventions_validations (technicien_id, created_at DESC);
CREATE INDEX IF NOT EXISTS interventions_validations_destinataire_idx ON public.interventions_validations (destinataire_matricule, statut);
CREATE INDEX IF NOT EXISTS interventions_validations_planning_idx ON public.interventions_validations (planning_id) WHERE planning_id IS NOT NULL;

ALTER TABLE public.interventions_validations ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'interventions_validations' AND policyname = 'Allow app access on interventions_validations') THEN
    CREATE POLICY "Allow app access on interventions_validations" ON public.interventions_validations
      FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.interventions_validations_touch()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS zz_touch ON public.interventions_validations;
CREATE TRIGGER zz_touch BEFORE UPDATE ON public.interventions_validations FOR EACH ROW EXECUTE FUNCTION public.interventions_validations_touch();

-- Fiche d'intervention MOBI (générée à la validation à distance).
DO $$
BEGIN
  IF to_regclass('public.mobi_interventions') IS NOT NULL THEN
    ALTER TABLE public.mobi_interventions ADD COLUMN IF NOT EXISTS fiche_url TEXT;
  END IF;
END $$;

-- ── 2. Demander la validation ───────────────────────────────────────────────
-- p : { cible, region?, agence_id?, agence_nom?, agence_code_pdv?, terminal_id?, terminal_reference?,
--       point_vente_uid?, code_point_vente?, planning_id?, type_intervention?, resume?, payload, fiche?,
--       remplacements?: [référence], technicien_id?, technicien_nom?, signature_technicien,
--       destinataire_role, destinataire_id?, destinataire_matricule?, destinataire_nom }
-- Erreurs : 22023 (donnée invalide), P0002 (introuvable).
CREATE OR REPLACE FUNCTION public.validation_intervention_demander(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_cible TEXT := p->>'cible';
  v_role TEXT := p->>'destinataire_role';
  v_planning_id BIGINT := nullif(p->>'planning_id', '')::bigint;
  v_planning public.mobi_planning%ROWTYPE;
  v_refs TEXT[];
  v_id BIGINT;
BEGIN
  IF v_cible NOT IN ('20xx', 'mobi') THEN
    RAISE EXCEPTION 'Type de terminal invalide.' USING ERRCODE = '22023';
  END IF;
  IF v_role NOT IN ('chef_agence', 'guichetiere') OR (v_cible = '20xx' AND v_role <> 'chef_agence') THEN
    RAISE EXCEPTION 'Destinataire de la validation invalide.' USING ERRCODE = '22023';
  END IF;
  IF btrim(coalesce(p->>'destinataire_nom', '')) = '' THEN
    RAISE EXCEPTION 'Indiquez qui doit valider l''intervention.' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p->>'signature_technicien', '') NOT LIKE 'data:image/%' THEN
    RAISE EXCEPTION 'Le technicien doit signer l''intervention.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p->'payload') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Intervention incomplète.' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(array_agg(DISTINCT lower(btrim(value))) FILTER (WHERE btrim(value) <> ''), '{}')
  INTO v_refs
  FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p->'remplacements') = 'array' THEN p->'remplacements' ELSE '[]'::jsonb END);

  IF v_cible = '20xx' THEN
    IF nullif(btrim(coalesce(p->>'terminal_id', '')), '') IS NULL THEN
      RAISE EXCEPTION 'Choisissez le terminal.' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.interventions_validations
               WHERE statut = 'en_attente' AND cible = '20xx' AND terminal_id = btrim(p->>'terminal_id')) THEN
      RAISE EXCEPTION 'Une intervention sur ce terminal attend déjà sa validation.' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.points_vente_mobi WHERE "pointVenteUid" = p->>'point_vente_uid' AND statut = 'Actif') THEN
      RAISE EXCEPTION 'Point de vente Mobi introuvable ou clôturé.' USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM public.interventions_validations
               WHERE statut = 'en_attente' AND cible = 'mobi' AND point_vente_uid = p->>'point_vente_uid') THEN
      RAISE EXCEPTION 'Une intervention sur ce point de vente attend déjà sa validation.' USING ERRCODE = '22023';
    END IF;
    IF v_planning_id IS NOT NULL THEN
      SELECT * INTO v_planning FROM public.mobi_planning WHERE id = v_planning_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Intervention planifiée introuvable.' USING ERRCODE = 'P0002';
      END IF;
      IF v_planning.statut <> 'planifiee' THEN
        RAISE EXCEPTION 'Cette intervention planifiée est déjà réalisée ou annulée.' USING ERRCODE = '22023';
      END IF;
      IF v_planning.point_vente_uid <> p->>'point_vente_uid' THEN
        RAISE EXCEPTION 'L''intervention planifiée concerne un autre point de vente.' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  -- Une pièce ou un terminal de remplacement ne sert qu'à une demande en attente à la fois.
  IF cardinality(v_refs) > 0 AND EXISTS (
    SELECT 1 FROM public.interventions_validations WHERE statut = 'en_attente' AND cible = v_cible AND remplacements && v_refs) THEN
    RAISE EXCEPTION 'Le remplacement choisi est déjà réservé par une autre intervention en attente de validation.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.interventions_validations (cible, region, agence_id, agence_nom, agence_code_pdv, terminal_id, terminal_reference,
    point_vente_uid, code_point_vente, planning_id, type_intervention, resume, payload, fiche, remplacements,
    technicien_id, technicien_nom, signature_technicien, destinataire_role, destinataire_id, destinataire_matricule, destinataire_nom)
  VALUES (v_cible, nullif(p->>'region', ''), nullif(p->>'agence_id', ''), nullif(btrim(coalesce(p->>'agence_nom', '')), ''), nullif(p->>'agence_code_pdv', ''),
    nullif(btrim(coalesce(p->>'terminal_id', '')), ''), nullif(p->>'terminal_reference', ''),
    nullif(p->>'point_vente_uid', ''), nullif(p->>'code_point_vente', ''), v_planning_id, nullif(p->>'type_intervention', ''),
    nullif(p->>'resume', ''), p->'payload', CASE WHEN jsonb_typeof(p->'fiche') = 'object' THEN p->'fiche' ELSE '{}'::jsonb END, v_refs,
    nullif(p->>'technicien_id', ''), nullif(p->>'technicien_nom', ''), p->>'signature_technicien',
    v_role, nullif(p->>'destinataire_id', ''), nullif(btrim(coalesce(p->>'destinataire_matricule', '')), ''), btrim(p->>'destinataire_nom'))
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id);
END
$$;
GRANT EXECUTE ON FUNCTION public.validation_intervention_demander(JSONB) TO authenticated;

-- ── 3. Relancer le destinataire (au plus une fois toutes les 30 minutes) ─────
-- p : { id }
CREATE OR REPLACE FUNCTION public.validation_intervention_relancer(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_row public.interventions_validations%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.interventions_validations WHERE id = (p->>'id')::bigint FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande de validation introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF v_row.statut <> 'en_attente' THEN
    RAISE EXCEPTION 'Cette intervention n''attend plus de validation.' USING ERRCODE = '22023';
  END IF;
  IF coalesce(v_row.dernier_rappel_le, v_row.created_at) > now() - interval '30 minutes' THEN
    RAISE EXCEPTION 'Rappel déjà envoyé il y a moins de 30 minutes.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.interventions_validations SET rappels = rappels + 1, dernier_rappel_le = now() WHERE id = v_row.id;
  RETURN jsonb_build_object('id', v_row.id, 'rappels', v_row.rappels + 1);
END
$$;
GRANT EXECUTE ON FUNCTION public.validation_intervention_relancer(JSONB) TO authenticated;

-- ── 4. Refuser (avec motif) : rien n'est enregistré ─────────────────────────
-- p : { id, motif, par_nom? }
CREATE OR REPLACE FUNCTION public.validation_intervention_refuser(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_row public.interventions_validations%ROWTYPE;
  v_motif TEXT := btrim(coalesce(p->>'motif', ''));
BEGIN
  IF v_motif = '' THEN
    RAISE EXCEPTION 'Indiquez le motif du refus.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.interventions_validations WHERE id = (p->>'id')::bigint FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande de validation introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF v_row.statut <> 'en_attente' THEN
    RAISE EXCEPTION 'Cette intervention a déjà été validée ou refusée.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.interventions_validations
  SET statut = 'refusee', motif_refus = v_motif, traitee_le = now(), traitee_par_nom = nullif(btrim(coalesce(p->>'par_nom', '')), ''), remplacements = '{}'
  WHERE id = v_row.id;
  RETURN jsonb_build_object('id', v_row.id, 'statut', 'refusee');
END
$$;
GRANT EXECUTE ON FUNCTION public.validation_intervention_refuser(JSONB) TO authenticated;

-- ── 5. Enregistrer une intervention 20XX validée (usage interne) ────────────
-- payload : { intervention: { colonnes de interventions_maintenance }, agence_id?, type_terminal?,
--             remplacements: [{ type, sous_ensemble, remplacement }] }
-- Mêmes écritures que l'enregistrement direct (MaintenanceTab), mais tout ou rien.
CREATE OR REPLACE FUNCTION public.validation_intervention_enregistrer_20xx(v_req public.interventions_validations)
RETURNS TEXT LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_allowed CONSTANT TEXT[] := ARRAY['terminal_id', 'technicien_id', 'type_intervention', 'sous_ensemble', 'commentaire',
    'description_panne', 'equipement_remplace', 'reference_remplacement', 'code_panne_id', 'code_intervention_id',
    'piece_remplacee_id', 'photos', 'latitude', 'longitude', 'geo_distance_m', 'geo_verified', 'geo_justification'];
  v_row JSONB;
  v_default TEXT;
  v_id_type TEXT;
  v_cols TEXT;
  v_id TEXT;
  v_r JSONB;
  v_field TEXT;
  v_table TEXT;
  v_old TEXT;
  v_new TEXT;
  v_current TEXT;
  v_taken BOOLEAN;
  v_statut TEXT;
  v_exists BOOLEAN;
BEGIN
  SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb) INTO v_row
  FROM jsonb_each(CASE WHEN jsonb_typeof(v_req.payload->'intervention') = 'object' THEN v_req.payload->'intervention' ELSE '{}'::jsonb END)
  WHERE key = ANY (v_allowed);
  -- Le terminal est celui de la demande ; l'intervention date du passage du technicien.
  v_row := v_row || jsonb_build_object('terminal_id', v_req.terminal_id, 'statut', 'Terminée',
    'date_intervention', v_req.date_intervention, 'date_fin', v_req.date_intervention);

  -- Anciennes bases sans valeur par défaut sur id : même règle que l'application (UUID, sinon nombre).
  SELECT c.column_default, c.data_type INTO v_default, v_id_type
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'interventions_maintenance' AND c.column_name = 'id';
  IF v_default IS NULL THEN
    v_row := v_row || jsonb_build_object('id', CASE WHEN v_id_type = 'uuid' THEN gen_random_uuid()::text
      ELSE ((floor(extract(epoch FROM clock_timestamp()) * 1000))::bigint * 1000 + floor(random() * 1000)::bigint)::text END);
  END IF;

  -- Seules les colonnes présentes dans la base sont écrites (photos, GPS : selon les migrations faites).
  SELECT string_agg(quote_ident(c.column_name), ', ' ORDER BY c.ordinal_position) INTO v_cols
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'interventions_maintenance' AND v_row ? c.column_name;
  EXECUTE format('INSERT INTO public.interventions_maintenance (%1$s) SELECT %1$s FROM jsonb_populate_record(NULL::public.interventions_maintenance, $1) RETURNING id::text', v_cols)
    INTO v_id USING v_row;

  -- Remplacements : un mouvement par sous-ensemble remplacé.
  FOR v_r IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_req.payload->'remplacements') = 'array' THEN v_req.payload->'remplacements' ELSE '[]'::jsonb END) LOOP
    SELECT m.field, m.tbl INTO v_field, v_table
    FROM (VALUES
      ('imprimante', 'imprimante_reference', 'equipments_imprimantes'),
      ('lecteur', 'lecteur_reference', 'equipments_lecteurs'),
      ('ecran', 'ecran_reference', 'equipments_ecrans'),
      ('afficheur', 'afficheur_reference', 'equipments_afficheurs'),
      ('buc', 'buc_reference', 'equipments_bucs'),
      ('carrosserie', 'carrosserie_reference', 'equipments_carrosseries'),
      ('alimentation', 'alimentation_reference', 'equipments_alimentations'),
      ('bouton_marche_arret', 'bouton_marche_arret_reference', 'equipments_boutons_marche_arret'),
      ('afficheur_terminal', 'afficheur_terminal_reference', 'equipments_afficheurs_terminal'),
      ('circuit_afficheur_client', 'circuit_afficheur_client_reference', 'equipments_circuits_afficheur_client'),
      ('circuit_bac_uc', 'circuit_bac_uc_reference', 'equipments_circuits_bac_uc'),
      ('carte_mere_bac_uc', 'carte_mere_bac_uc_reference', 'equipments_cartes_meres_bac_uc'),
      ('ssd', 'ssd_reference', 'equipments_ssd')
    ) AS m(type, field, tbl)
    WHERE m.type = v_r->>'type';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Type de sous-ensemble inconnu : %.', v_r->>'type' USING ERRCODE = '22023';
    END IF;
    v_old := btrim(coalesce(v_r->>'sous_ensemble', ''));
    v_new := btrim(coalesce(v_r->>'remplacement', ''));
    IF v_old = '' OR v_new = '' OR lower(v_old) = lower(v_new) THEN
      RAISE EXCEPTION 'Remplacement incomplet.' USING ERRCODE = '22023';
    END IF;

    EXECUTE format('SELECT %I::text FROM public.terminaux WHERE id::text = $1 FOR UPDATE', v_field) INTO v_current USING v_req.terminal_id;
    IF lower(btrim(coalesce(v_current, ''))) <> lower(v_old) THEN
      RAISE EXCEPTION 'Le sous-ensemble % n''est plus monté sur ce terminal.', v_old USING ERRCODE = '22023';
    END IF;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.terminaux WHERE id::text <> $1 AND lower(btrim(%I::text)) = lower($2))', v_field)
      INTO v_taken USING v_req.terminal_id, v_new;
    IF v_taken THEN
      RAISE EXCEPTION 'La pièce % est déjà montée sur un autre terminal.', v_new USING ERRCODE = '22023';
    END IF;
    EXECUTE format('SELECT statut::text FROM public.%I WHERE lower(btrim(reference)) = lower($1) LIMIT 1', v_table) INTO v_statut USING v_new;
    IF lower(btrim(coalesce(v_statut, ''))) IN ('en panne', 'hors service', 'en maintenance') THEN
      RAISE EXCEPTION 'La pièce % n''est pas disponible (%).', v_new, v_statut USING ERRCODE = '22023';
    END IF;

    EXECUTE format('UPDATE public.terminaux SET %I = $1 WHERE id::text = $2', v_field) USING v_new, v_req.terminal_id;
    EXECUTE format('UPDATE public.%I SET statut = %L WHERE reference = $1', v_table, 'En maintenance') USING v_old;
    EXECUTE format('UPDATE public.%I SET statut = %L WHERE reference = $1', v_table, 'En service') USING v_new;

    -- Stock défectueux : une seule ligne active par pièce (comme ajouterAuStockDefectueux).
    IF to_regclass('public.stock_defectueux') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.stock_defectueux WHERE type_sous_ensemble = $1 AND statut <> ''repare''
                 AND upper(btrim(reference_sous_ensemble)) = upper($2))'
        INTO v_exists USING v_r->>'type', v_old;
      IF NOT v_exists THEN
        EXECUTE 'INSERT INTO public.stock_defectueux (reference_sous_ensemble, type_sous_ensemble, type_terminal, statut, agence_provenance_id, date_entree, intervention_id)
                 SELECT r.reference_sous_ensemble, r.type_sous_ensemble, r.type_terminal, r.statut, r.agence_provenance_id, r.date_entree, r.intervention_id
                 FROM jsonb_populate_record(NULL::public.stock_defectueux, $1) r'
          USING jsonb_build_object('reference_sous_ensemble', v_old, 'type_sous_ensemble', v_r->>'type',
            'type_terminal', nullif(v_req.payload->>'type_terminal', ''), 'statut', 'defectueux',
            'agence_provenance_id', coalesce(nullif(v_req.payload->>'agence_id', ''), v_req.agence_id),
            'date_entree', now(), 'intervention_id', v_id);
      END IF;
    END IF;
  END LOOP;

  RETURN v_id;
END
$$;
-- Appelée par validation_intervention_valider avec les droits de l'appelant (RLS).
GRANT EXECUTE ON FUNCTION public.validation_intervention_enregistrer_20xx(public.interventions_validations) TO authenticated;

-- ── 6. Valider (signature du destinataire) : l'intervention est enregistrée ──
-- p : { id, signature, signataire_nom }
-- 20XX : intervention + remplacements. MOBI : mobi_enregistrer_intervention (remplacement du
-- terminal, planning réalisé). Tout ou rien : un refus de la base laisse la demande en attente.
CREATE OR REPLACE FUNCTION public.validation_intervention_valider(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_row public.interventions_validations%ROWTYPE;
  v_signature TEXT := p->>'signature';
  v_nom TEXT := btrim(coalesce(p->>'signataire_nom', ''));
  v_result JSONB;
  v_intervention TEXT;
BEGIN
  IF coalesce(v_signature, '') NOT LIKE 'data:image/%' THEN
    RAISE EXCEPTION 'Signez pour valider l''intervention.' USING ERRCODE = '22023';
  END IF;
  IF v_nom = '' THEN
    RAISE EXCEPTION 'Indiquez le nom du signataire.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.interventions_validations WHERE id = (p->>'id')::bigint FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande de validation introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF v_row.statut <> 'en_attente' THEN
    RAISE EXCEPTION 'Cette intervention a déjà été validée ou refusée.' USING ERRCODE = '22023';
  END IF;

  IF v_row.cible = 'mobi' THEN
    v_result := public.mobi_enregistrer_intervention(v_row.payload || jsonb_build_object(
      'point_vente_uid', v_row.point_vente_uid,
      'planning_id', v_row.planning_id,
      'signature_technicien', v_row.signature_technicien,
      'signataire_role', v_row.destinataire_role,
      'signataire_nom', v_nom,
      'signature', v_signature));
    v_intervention := v_result->>'id';
    -- L'intervention date du passage du technicien, pas de la validation.
    UPDATE public.mobi_interventions SET date_intervention = v_row.date_intervention WHERE id = v_intervention::bigint;
  ELSE
    v_intervention := public.validation_intervention_enregistrer_20xx(v_row);
  END IF;

  UPDATE public.interventions_validations
  SET statut = 'validee', signature_validation = v_signature, traitee_le = now(), traitee_par_nom = v_nom,
      intervention_id = v_intervention, remplacements = '{}'
  WHERE id = v_row.id;
  RETURN jsonb_build_object('id', v_row.id, 'cible', v_row.cible, 'intervention_id', v_intervention);
END
$$;
GRANT EXECUTE ON FUNCTION public.validation_intervention_valider(JSONB) TO authenticated;

-- ── 7. Fiche d'intervention générée après la validation ─────────────────────
-- p : { id, fiche_url }
CREATE OR REPLACE FUNCTION public.validation_intervention_fiche(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_row public.interventions_validations%ROWTYPE;
  v_url TEXT := nullif(btrim(coalesce(p->>'fiche_url', '')), '');
BEGIN
  IF v_url IS NULL THEN
    RAISE EXCEPTION 'Adresse de la fiche manquante.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.interventions_validations WHERE id = (p->>'id')::bigint FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande de validation introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF v_row.statut <> 'validee' THEN
    RAISE EXCEPTION 'La fiche n''est générée qu''après la validation.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.interventions_validations SET fiche_url = v_url WHERE id = v_row.id;
  IF v_row.cible = 'mobi' THEN
    UPDATE public.mobi_interventions SET fiche_url = v_url WHERE id = v_row.intervention_id::bigint;
  ELSE
    UPDATE public.interventions_maintenance SET fiche_url = v_url WHERE id::text = v_row.intervention_id;
  END IF;
  RETURN jsonb_build_object('id', v_row.id, 'fiche_url', v_url);
END
$$;
GRANT EXECUTE ON FUNCTION public.validation_intervention_fiche(JSONB) TO authenticated;

-- ── 8. Temps réel (cloche, planning du chef d'agence, liste du technicien) ──
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publication supabase_realtime absente : les demandes de validation seront relues chaque minute.';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'interventions_validations') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.interventions_validations;
  END IF;
END $$;

SELECT 'Validation des interventions installée' AS resultat;
