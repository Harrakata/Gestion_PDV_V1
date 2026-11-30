-- ============================================================
-- Maintenance des terminaux MOBI : planification, interventions du technicien, remplacement, atelier.
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), après la création de terminaux_mobi et
-- points_vente_mobi (database_setup.md). Migration idempotente. Voir docs/SPEC-MAINTENANCE-MOBI.md.
-- ============================================================
--  - Un terminal Mobi a un état technique : opérationnel, défectueux (stock défectueux, à
--    réparer) ou hors service. Seul un terminal actif, opérationnel et sans point de vente actif
--    est « disponible » pour une affectation ou un remplacement.
--  - Intervention du technicien (préventive ou curative) sur un point de vente Mobi, signée par
--    le technicien et par le chef d'agence ou la guichetière. Avec remplacement : le point de vente reçoit un terminal
--    disponible (nouvelle version, comme dans Configurer), l'ancien passe au stock défectueux.
--  - Atelier : codes de panne et actions de réparation (modifiables), réparation d'un terminal
--    défectueux (diagnostic, actions, résultat : remis en stock ou hors service).
--  - Planification : l'Exploitation planifie une intervention (date, créneau, technicien) sur un
--    point de vente ; l'intervention réalisée depuis le planning le clôture (réalisée).
--  Remplacement et réparation passent par une fonction de la base : tout est fait ou rien.
-- ============================================================

-- ── 1. État technique du terminal ───────────────────────────────────────────
ALTER TABLE public.terminaux_mobi ADD COLUMN IF NOT EXISTS etat_technique TEXT NOT NULL DEFAULT 'operationnel';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'terminaux_mobi_etat_technique_check') THEN
    ALTER TABLE public.terminaux_mobi ADD CONSTRAINT terminaux_mobi_etat_technique_check
      CHECK (etat_technique IN ('operationnel', 'defectueux', 'hors_service'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_terminaux_mobi_etat_technique ON public.terminaux_mobi (etat_technique);

-- ── 2. Codes : pannes et actions de réparation ──────────────────────────────
CREATE TABLE IF NOT EXISTS public.mobi_codes (
  id          BIGSERIAL PRIMARY KEY,
  type        TEXT NOT NULL CHECK (type IN ('panne', 'reparation')),
  code        TEXT NOT NULL CHECK (btrim(code) <> ''),
  libelle     TEXT NOT NULL CHECK (btrim(libelle) <> ''),
  description TEXT,
  actif       BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS mobi_codes_type_code_uniq ON public.mobi_codes (type, lower(btrim(code)));

INSERT INTO public.mobi_codes (type, code, libelle, description) VALUES
  ('panne', 'MP-01', 'Ne démarre pas', 'Le terminal ne s''allume pas ou reste bloqué au démarrage'),
  ('panne', 'MP-02', 'Batterie défectueuse', 'Autonomie faible, batterie gonflée ou ne charge plus'),
  ('panne', 'MP-03', 'Écran cassé ou tactile inopérant', NULL),
  ('panne', 'MP-04', 'Réseau ou carte SIM', 'Pas de connexion, carte SIM non reconnue'),
  ('panne', 'MP-05', 'Imprimante', 'Bourrage, impression illisible ou absente'),
  ('panne', 'MP-06', 'Application bloquée', NULL),
  ('reparation', 'MR-01', 'Redémarrer', 'Redémarrage complet du terminal'),
  ('reparation', 'MR-02', 'Remplacer la batterie', NULL)
ON CONFLICT DO NOTHING;

-- ── 3. Planification des interventions ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.mobi_planning (
  id                  BIGSERIAL PRIMARY KEY,
  date_prevue         DATE NOT NULL,
  creneau             TEXT NOT NULL DEFAULT 'matin' CHECK (creneau IN ('matin', 'apres_midi')),
  point_vente_uid     TEXT NOT NULL,
  code_point_vente    TEXT,
  agence_nom          TEXT,
  region              TEXT,
  terminal_reference  TEXT,
  type                TEXT NOT NULL DEFAULT 'preventive' CHECK (type IN ('preventive', 'curative')),
  technicien_id       TEXT NOT NULL CHECK (btrim(technicien_id) <> ''),
  technicien_nom      TEXT,
  notes               TEXT,
  statut              TEXT NOT NULL DEFAULT 'planifiee' CHECK (statut IN ('planifiee', 'realisee', 'annulee')),
  intervention_id     BIGINT,
  realisee_le         TIMESTAMPTZ,
  campagne_id         UUID,      -- campagne d'interventions à l'origine du planning (lot Campagnes)
  maj_par_nom         TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Un point de vente n'a qu'une intervention planifiée par jour.
CREATE UNIQUE INDEX IF NOT EXISTS mobi_planning_point_jour_uniq ON public.mobi_planning (point_vente_uid, date_prevue) WHERE statut = 'planifiee';
CREATE INDEX IF NOT EXISTS mobi_planning_date_idx ON public.mobi_planning (date_prevue);
CREATE INDEX IF NOT EXISTS mobi_planning_technicien_idx ON public.mobi_planning (technicien_id, date_prevue);
CREATE INDEX IF NOT EXISTS mobi_planning_campagne_idx ON public.mobi_planning (campagne_id);

-- ── 3 bis. Interventions du technicien ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.mobi_interventions (
  id                          BIGSERIAL PRIMARY KEY,
  type                        TEXT NOT NULL CHECK (type IN ('preventive', 'curative')),
  point_vente_uid             TEXT NOT NULL,
  code_point_vente            TEXT,
  agence_nom                  TEXT,
  agence_code_pdv             TEXT,
  region                      TEXT,
  terminal_reference          TEXT NOT NULL,
  code_panne                  TEXT,
  panne_libelle               TEXT,
  commentaire                 TEXT,
  remplacement                BOOLEAN NOT NULL DEFAULT false,
  nouveau_terminal_reference  TEXT,
  technicien_id               TEXT,
  technicien_nom              TEXT,
  signataire_role             TEXT NOT NULL CHECK (signataire_role IN ('chef_agence', 'guichetiere')),
  signataire_nom              TEXT NOT NULL CHECK (btrim(signataire_nom) <> ''),
  signature                   TEXT NOT NULL CHECK (signature LIKE 'data:image/%'),
  date_intervention           TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mobi_interventions_remplacement CHECK (NOT remplacement OR nouveau_terminal_reference IS NOT NULL),
  CONSTRAINT mobi_interventions_curative CHECK (type = 'preventive' OR code_panne IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS mobi_interventions_date_idx ON public.mobi_interventions (date_intervention DESC);
CREATE INDEX IF NOT EXISTS mobi_interventions_terminal_idx ON public.mobi_interventions (terminal_reference);
CREATE INDEX IF NOT EXISTS mobi_interventions_technicien_idx ON public.mobi_interventions (technicien_id, date_intervention DESC);
CREATE INDEX IF NOT EXISTS mobi_interventions_point_idx ON public.mobi_interventions (point_vente_uid);
-- Intervention réalisée depuis le planning.
ALTER TABLE public.mobi_interventions ADD COLUMN IF NOT EXISTS planning_id BIGINT REFERENCES public.mobi_planning(id) ON DELETE SET NULL;
-- Signature du technicien (en plus de celle du chef d'agence ou de la guichetière).
ALTER TABLE public.mobi_interventions ADD COLUMN IF NOT EXISTS signature_technicien TEXT
  CHECK (signature_technicien IS NULL OR signature_technicien LIKE 'data:image/%');

-- ── 4. Réparations à l'atelier ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.mobi_reparations (
  id                  BIGSERIAL PRIMARY KEY,
  terminal_reference  TEXT NOT NULL,
  diagnostic_code     TEXT,
  diagnostic_libelle  TEXT,
  diagnostic_note     TEXT,
  actions             JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(actions) = 'array'),
  resultat            TEXT NOT NULL CHECK (resultat IN ('repare', 'hors_service')),
  acteur_nom          TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mobi_reparations_terminal_idx ON public.mobi_reparations (terminal_reference, created_at DESC);

-- ── 5. RLS (comptes connectés) ──────────────────────────────────────────────
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['mobi_codes', 'mobi_interventions', 'mobi_reparations', 'mobi_planning'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = 'Allow app access on ' || t) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (auth.role() = ''authenticated'') WITH CHECK (auth.role() = ''authenticated'')', 'Allow app access on ' || t, t);
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.mobi_codes_touch()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS zz_touch ON public.mobi_codes;
CREATE TRIGGER zz_touch BEFORE UPDATE ON public.mobi_codes FOR EACH ROW EXECUTE FUNCTION public.mobi_codes_touch();
DROP TRIGGER IF EXISTS zz_touch ON public.mobi_planning;
CREATE TRIGGER zz_touch BEFORE UPDATE ON public.mobi_planning FOR EACH ROW EXECUTE FUNCTION public.mobi_codes_touch();

-- ── 6. Enregistrer une intervention (avec remplacement éventuel) ─────────────
-- p : { type, point_vente_uid, code_panne?, commentaire?, remplacer?, nouveau_terminal_reference?,
--       technicien_id?, technicien_nom?, signataire_role, signataire_nom, signature, signature_technicien,
--       planning_id? }
-- Avec planning_id : l'intervention planifiée (du même point de vente) passe « réalisée ».
-- Droits de l'appelant (RLS). Erreurs : 22023 (donnée invalide), P0002 (introuvable).
CREATE OR REPLACE FUNCTION public.mobi_enregistrer_intervention(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_pdv public.points_vente_mobi%ROWTYPE;
  v_new public.terminaux_mobi%ROWTYPE;
  v_type TEXT := p->>'type';
  v_remplacer BOOLEAN := coalesce((p->>'remplacer')::boolean, false);
  v_nouveau TEXT := nullif(btrim(coalesce(p->>'nouveau_terminal_reference', '')), '');
  v_code TEXT := nullif(btrim(coalesce(p->>'code_panne', '')), '');
  v_panne TEXT;
  v_today DATE := current_date;
  v_point_id BIGINT;
  v_id BIGINT;
  v_planning public.mobi_planning%ROWTYPE;
  v_planning_id BIGINT := nullif(p->>'planning_id', '')::bigint;
BEGIN
  IF v_type NOT IN ('preventive', 'curative') THEN
    RAISE EXCEPTION 'Type d''intervention invalide.' USING ERRCODE = '22023';
  END IF;
  IF v_type = 'curative' AND v_code IS NULL THEN
    RAISE EXCEPTION 'Une intervention curative demande un code de panne.' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p->>'signature_technicien', '') NOT LIKE 'data:image/%' THEN
    RAISE EXCEPTION 'Le technicien doit signer l''intervention.' USING ERRCODE = '22023';
  END IF;
  IF v_code IS NOT NULL THEN
    SELECT c.libelle INTO v_panne FROM public.mobi_codes c
    WHERE c.type = 'panne' AND lower(btrim(c.code)) = lower(v_code) AND c.actif;
    IF v_panne IS NULL THEN
      RAISE EXCEPTION 'Code de panne inconnu : %.', v_code USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT * INTO v_pdv FROM public.points_vente_mobi
  WHERE "pointVenteUid" = p->>'point_vente_uid' AND statut = 'Actif'
  ORDER BY "dateDebutValidite" DESC, id DESC LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Point de vente Mobi introuvable ou clôturé.' USING ERRCODE = 'P0002';
  END IF;

  IF v_planning_id IS NOT NULL THEN
    SELECT * INTO v_planning FROM public.mobi_planning WHERE id = v_planning_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Intervention planifiée introuvable.' USING ERRCODE = 'P0002';
    END IF;
    IF v_planning.statut <> 'planifiee' THEN
      RAISE EXCEPTION 'Cette intervention planifiée est déjà réalisée ou annulée.' USING ERRCODE = '22023';
    END IF;
    IF v_planning.point_vente_uid <> v_pdv."pointVenteUid" THEN
      RAISE EXCEPTION 'L''intervention planifiée concerne un autre point de vente.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_remplacer THEN
    IF v_nouveau IS NULL OR lower(v_nouveau) = lower(btrim(v_pdv."terminalReference")) THEN
      RAISE EXCEPTION 'Choisissez un autre terminal pour le remplacement.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_new FROM public.terminaux_mobi WHERE lower(btrim(reference)) = lower(v_nouveau) FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Terminal % introuvable.', v_nouveau USING ERRCODE = 'P0002';
    END IF;
    IF v_new.statut <> 'Actif' OR v_new.etat_technique <> 'operationnel' OR EXISTS (
      SELECT 1 FROM public.points_vente_mobi o WHERE o.statut = 'Actif' AND lower(btrim(o."terminalReference")) = lower(btrim(v_new.reference))
    ) THEN
      RAISE EXCEPTION 'Le terminal % n''est pas disponible (déjà affecté, inactif ou défectueux).', v_new.reference USING ERRCODE = '22023';
    END IF;

    -- Même règle que Configurer : nouvelle version datée du jour, l'ancienne s'arrête la veille ;
    -- une version commencée aujourd'hui est corrigée sur place.
    IF v_pdv."dateDebutValidite" >= v_today THEN
      UPDATE public.points_vente_mobi SET "terminalReference" = v_new.reference, "terminalModele" = v_new.modele WHERE id = v_pdv.id;
      v_point_id := v_pdv.id;
    ELSE
      UPDATE public.points_vente_mobi SET statut = 'Inactif', "dateFinValidite" = v_today - 1 WHERE id = v_pdv.id;
      INSERT INTO public.points_vente_mobi ("pointVenteUid", "codePointVente", region, "agenceNom", "agenceCodePDV",
        "terminalReference", "terminalModele", "guichetiereMatricule", "guichetiereNom", "dateDebutValidite", "dateFinValidite", statut)
      VALUES (v_pdv."pointVenteUid", v_pdv."codePointVente", v_pdv.region, v_pdv."agenceNom", v_pdv."agenceCodePDV",
        v_new.reference, v_new.modele, v_pdv."guichetiereMatricule", v_pdv."guichetiereNom", v_today, NULL, 'Actif')
      RETURNING id INTO v_point_id;
    END IF;
    UPDATE public.terminaux_mobi SET etat_technique = 'defectueux' WHERE lower(btrim(reference)) = lower(btrim(v_pdv."terminalReference"));
  END IF;

  INSERT INTO public.mobi_interventions (type, point_vente_uid, code_point_vente, agence_nom, agence_code_pdv, region,
    terminal_reference, code_panne, panne_libelle, commentaire, remplacement, nouveau_terminal_reference,
    technicien_id, technicien_nom, signataire_role, signataire_nom, signature, signature_technicien, planning_id)
  VALUES (v_type, v_pdv."pointVenteUid", v_pdv."codePointVente", v_pdv."agenceNom", v_pdv."agenceCodePDV", v_pdv.region,
    v_pdv."terminalReference", v_code, v_panne, nullif(btrim(coalesce(p->>'commentaire', '')), ''), v_remplacer,
    CASE WHEN v_remplacer THEN v_new.reference END,
    nullif(p->>'technicien_id', ''), nullif(p->>'technicien_nom', ''), p->>'signataire_role', btrim(coalesce(p->>'signataire_nom', '')), p->>'signature',
    p->>'signature_technicien', v_planning_id)
  RETURNING id INTO v_id;

  IF v_planning_id IS NOT NULL THEN
    UPDATE public.mobi_planning SET statut = 'realisee', intervention_id = v_id, realisee_le = now() WHERE id = v_planning_id;
  END IF;

  RETURN jsonb_build_object('id', v_id, 'point_vente_id', coalesce(v_point_id, v_pdv.id),
    'ancien_terminal', v_pdv."terminalReference", 'nouveau_terminal', CASE WHEN v_remplacer THEN v_new.reference END);
END
$$;
GRANT EXECUTE ON FUNCTION public.mobi_enregistrer_intervention(JSONB) TO authenticated;

-- ── 7. Enregistrer une réparation à l'atelier ───────────────────────────────
-- p : { terminal_reference, diagnostic_code?, diagnostic_note?, actions: [code...], resultat, acteur_nom? }
-- Réparé : le terminal revient au stock (opérationnel, disponible). Hors service : il est désactivé.
CREATE OR REPLACE FUNCTION public.mobi_enregistrer_reparation(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_terminal public.terminaux_mobi%ROWTYPE;
  v_resultat TEXT := p->>'resultat';
  v_diag_code TEXT := nullif(btrim(coalesce(p->>'diagnostic_code', '')), '');
  v_diag_libelle TEXT;
  v_actions JSONB;
  v_wanted INT := coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(p->'actions') = 'array' THEN p->'actions' END), 0);
  v_id BIGINT;
BEGIN
  IF v_resultat NOT IN ('repare', 'hors_service') THEN
    RAISE EXCEPTION 'Résultat de réparation invalide.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_terminal FROM public.terminaux_mobi WHERE lower(btrim(reference)) = lower(btrim(coalesce(p->>'terminal_reference', ''))) FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Terminal introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF v_terminal.etat_technique <> 'defectueux' THEN
    RAISE EXCEPTION 'Le terminal % n''est pas au stock défectueux.', v_terminal.reference USING ERRCODE = '22023';
  END IF;
  IF v_diag_code IS NOT NULL THEN
    SELECT c.libelle INTO v_diag_libelle FROM public.mobi_codes c WHERE c.type = 'panne' AND lower(btrim(c.code)) = lower(v_diag_code);
    IF v_diag_libelle IS NULL THEN
      RAISE EXCEPTION 'Code de panne inconnu : %.', v_diag_code USING ERRCODE = '22023';
    END IF;
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'libelle', c.libelle) ORDER BY c.code), '[]'::jsonb) INTO v_actions
  FROM public.mobi_codes c
  WHERE c.type = 'reparation' AND lower(btrim(c.code)) IN (
    SELECT lower(btrim(value)) FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p->'actions') = 'array' THEN p->'actions' ELSE '[]'::jsonb END));
  IF jsonb_array_length(v_actions) <> v_wanted THEN
    RAISE EXCEPTION 'Action de réparation inconnue.' USING ERRCODE = '22023';
  END IF;
  IF v_resultat = 'repare' AND jsonb_array_length(v_actions) = 0 THEN
    RAISE EXCEPTION 'Indiquez au moins une action de réparation.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.mobi_reparations (terminal_reference, diagnostic_code, diagnostic_libelle, diagnostic_note, actions, resultat, acteur_nom)
  VALUES (v_terminal.reference, v_diag_code, v_diag_libelle, nullif(btrim(coalesce(p->>'diagnostic_note', '')), ''), v_actions, v_resultat, nullif(p->>'acteur_nom', ''))
  RETURNING id INTO v_id;

  IF v_resultat = 'repare' THEN
    UPDATE public.terminaux_mobi SET etat_technique = 'operationnel' WHERE id = v_terminal.id;
  ELSE
    UPDATE public.terminaux_mobi SET etat_technique = 'hors_service', statut = 'Inactif' WHERE id = v_terminal.id;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'terminal', v_terminal.reference, 'resultat', v_resultat);
END
$$;
GRANT EXECUTE ON FUNCTION public.mobi_enregistrer_reparation(JSONB) TO authenticated;

-- ── 8. Temps réel (planning suivi par l'Exploitation et le technicien) ────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publication supabase_realtime absente : le planning MOBI sera relu chaque minute.';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mobi_planning') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.mobi_planning;
  END IF;
END $$;

SELECT 'Maintenance MOBI installée' AS resultat;
