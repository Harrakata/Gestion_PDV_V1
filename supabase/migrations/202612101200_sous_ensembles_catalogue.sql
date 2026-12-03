-- ============================================================
-- Sous-ensembles des terminaux 20XX : catalogue de types et modèles de terminaux (étape 1 : extension).
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), après 202611201200_terminal_sous_ensembles_historique.sql.
-- Migration idempotente. Voir docs/SPEC-SOUS-ENSEMBLES.md.
-- ============================================================
--  Avant : 13 types figés (une colonne *_reference sur terminaux / terminaux_assembles et une table
--  equipments_* par type). Après la migration complète : structure générique.
--   - sous_ensemble_types            catalogue (les 13 types d'origine + ceux ajoutés), activables
--   - terminal_modeles               modèles de terminaux ; terminal_modele_sous_ensembles : leurs types
--   - terminaux(.modele_id), terminaux_assembles(.modele_id)   modèle de chaque terminal
--   - terminal_sous_ensembles        référence de chaque sous-ensemble d'un terminal (parc ou stock)
--   - equipements_sous_ensembles     stock des sous-ensembles, tous types confondus
--  Étape 1 (ce fichier) : les tables sont créées et remplies à partir des données actuelles ; les
--  anciennes colonnes et tables restent en place et sont tenues à jour DANS LES DEUX SENS par des
--  déclencheurs : écrans et fonctions actuels continuent de fonctionner pendant la bascule.
--  L'historique des types ajoutés est journalisé comme celui des types d'origine.
--  Rien n'est supprimé.
-- ============================================================

-- ── 1. Catalogue des types ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.sous_ensemble_types (
  code            TEXT PRIMARY KEY CHECK (code ~ '^[a-z0-9_]{2,40}$'),
  libelle         TEXT NOT NULL CHECK (btrim(libelle) <> ''),
  colonne_legacy  TEXT UNIQUE,     -- colonne *_reference d'origine (13 types d'origine)
  table_legacy    TEXT,            -- table equipments_* d'origine
  actif           BOOLEAN NOT NULL DEFAULT true,
  ordre           INT NOT NULL DEFAULT 100,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.sous_ensemble_types (code, libelle, colonne_legacy, table_legacy, ordre) VALUES
  ('imprimante', 'Imprimante', 'imprimante_reference', 'equipments_imprimantes', 10),
  ('lecteur', 'Lecteur', 'lecteur_reference', 'equipments_lecteurs', 20),
  ('ecran', 'Écran', 'ecran_reference', 'equipments_ecrans', 30),
  ('afficheur', 'Afficheur client', 'afficheur_reference', 'equipments_afficheurs', 40),
  ('buc', 'BUC', 'buc_reference', 'equipments_bucs', 50),
  ('carrosserie', 'Carrosserie', 'carrosserie_reference', 'equipments_carrosseries', 60),
  ('alimentation', 'Alimentation', 'alimentation_reference', 'equipments_alimentations', 70),
  ('bouton_marche_arret', 'Bouton marche/arrêt', 'bouton_marche_arret_reference', 'equipments_boutons_marche_arret', 80),
  ('afficheur_terminal', 'Afficheur', 'afficheur_terminal_reference', 'equipments_afficheurs_terminal', 90),
  ('circuit_afficheur_client', 'Circuit afficheur client', 'circuit_afficheur_client_reference', 'equipments_circuits_afficheur_client', 100),
  ('circuit_bac_uc', 'Circuit BAC UC', 'circuit_bac_uc_reference', 'equipments_circuits_bac_uc', 110),
  ('carte_mere_bac_uc', 'Carte mère BAC UC', 'carte_mere_bac_uc_reference', 'equipments_cartes_meres_bac_uc', 120),
  ('ssd', 'SSD', 'ssd_reference', 'equipments_ssd', 130)
ON CONFLICT (code) DO NOTHING;

-- ── 2. Modèles de terminaux ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.terminal_modeles (
  id             BIGSERIAL PRIMARY KEY,
  nom            TEXT NOT NULL UNIQUE CHECK (btrim(nom) <> ''),
  type_terminal  TEXT NOT NULL DEFAULT '2020',
  description    TEXT,
  par_defaut     BOOLEAN NOT NULL DEFAULT false,  -- modèle donné aux terminaux créés sans modèle
  actif          BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS terminal_modeles_par_defaut_uniq ON public.terminal_modeles (par_defaut) WHERE par_defaut;
CREATE TABLE IF NOT EXISTS public.terminal_modele_sous_ensembles (
  modele_id  BIGINT NOT NULL REFERENCES public.terminal_modeles(id) ON DELETE CASCADE,
  type_code  TEXT NOT NULL REFERENCES public.sous_ensemble_types(code) ON UPDATE CASCADE,
  ordre      INT NOT NULL DEFAULT 100,
  PRIMARY KEY (modele_id, type_code)
);
-- Modèle de départ : les 13 types d'origine (tous les terminaux actuels).
INSERT INTO public.terminal_modeles (nom, type_terminal, description, par_defaut)
SELECT 'Standard 20XX', '2020', 'Modèle de départ : les 13 sous-ensembles d''origine.', NOT EXISTS (SELECT 1 FROM public.terminal_modeles WHERE par_defaut)
WHERE NOT EXISTS (SELECT 1 FROM public.terminal_modeles WHERE nom = 'Standard 20XX');
INSERT INTO public.terminal_modele_sous_ensembles (modele_id, type_code, ordre)
SELECT m.id, t.code, t.ordre FROM public.terminal_modeles m CROSS JOIN public.sous_ensemble_types t
WHERE m.nom = 'Standard 20XX' AND t.colonne_legacy IS NOT NULL
ON CONFLICT DO NOTHING;

-- ── 3. Sous-ensembles d'un terminal, stock générique ────────────────────────
CREATE TABLE IF NOT EXISTS public.terminal_sous_ensembles (
  id                  BIGSERIAL PRIMARY KEY,
  origine             TEXT NOT NULL CHECK (origine IN ('parc', 'stock')),  -- terminaux | terminaux_assembles
  terminal_id         TEXT NOT NULL,   -- id du terminal en texte : entier ou UUID selon les bases
  terminal_reference  TEXT,
  type_code           TEXT NOT NULL REFERENCES public.sous_ensemble_types(code) ON UPDATE CASCADE,
  reference           TEXT NOT NULL CHECK (btrim(reference) <> ''),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (origine, terminal_id, type_code)
);
-- Table créée par une version précédente avec un id entier : passée en texte.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'terminal_sous_ensembles'
             AND column_name = 'terminal_id' AND data_type <> 'text') THEN
    ALTER TABLE public.terminal_sous_ensembles ALTER COLUMN terminal_id TYPE TEXT USING terminal_id::text;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS terminal_sous_ensembles_reference_idx ON public.terminal_sous_ensembles (type_code, reference);
CREATE INDEX IF NOT EXISTS terminal_sous_ensembles_terminal_ref_idx ON public.terminal_sous_ensembles (terminal_reference);

CREATE TABLE IF NOT EXISTS public.equipements_sous_ensembles (
  id           BIGSERIAL PRIMARY KEY,
  type_code    TEXT NOT NULL REFERENCES public.sous_ensemble_types(code) ON UPDATE CASCADE,
  reference    TEXT NOT NULL CHECK (btrim(reference) <> ''),
  modele       TEXT,
  marque       TEXT,
  statut       TEXT NOT NULL DEFAULT 'Disponible',
  description  TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (type_code, reference)
);
CREATE INDEX IF NOT EXISTS equipements_sous_ensembles_statut_idx ON public.equipements_sous_ensembles (type_code, statut);

-- ── 4. Modèle de chaque terminal ────────────────────────────────────────────
DO $$
DECLARE
  t TEXT;
  v_default BIGINT := (SELECT id FROM public.terminal_modeles WHERE par_defaut LIMIT 1);
BEGIN
  FOREACH t IN ARRAY ARRAY['terminaux', 'terminaux_assembles'] LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS modele_id BIGINT REFERENCES public.terminal_modeles(id) ON DELETE SET NULL', t);
    EXECUTE format('UPDATE public.%I SET modele_id = $1 WHERE modele_id IS NULL', t) USING v_default;
  END LOOP;
END $$;

-- Terminal créé sans modèle (écrans actuels) : modèle par défaut.
CREATE OR REPLACE FUNCTION public.terminal_modele_par_defaut()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.modele_id IS NULL THEN
    NEW.modele_id := (SELECT id FROM public.terminal_modeles WHERE par_defaut LIMIT 1);
  END IF;
  RETURN NEW;
END $$;

-- ── 5. Reprise des données actuelles ────────────────────────────────────────
DO $$
DECLARE
  v_type RECORD;
  t TEXT;
BEGIN
  FOR v_type IN SELECT code, colonne_legacy, table_legacy FROM public.sous_ensemble_types WHERE colonne_legacy IS NOT NULL LOOP
    FOREACH t IN ARRAY ARRAY['terminaux', 'terminaux_assembles'] LOOP
      CONTINUE WHEN to_regclass('public.' || t) IS NULL;
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = v_type.colonne_legacy);
      EXECUTE format(
        'INSERT INTO public.terminal_sous_ensembles (origine, terminal_id, terminal_reference, type_code, reference)
         SELECT %L, id::text, reference, %L, btrim(%I) FROM public.%I WHERE nullif(btrim(%I), '''') IS NOT NULL
         ON CONFLICT (origine, terminal_id, type_code) DO UPDATE SET reference = EXCLUDED.reference, terminal_reference = EXCLUDED.terminal_reference',
        CASE WHEN t = 'terminaux' THEN 'parc' ELSE 'stock' END, v_type.code, v_type.colonne_legacy, t, v_type.colonne_legacy);
    END LOOP;
    IF to_regclass('public.' || v_type.table_legacy) IS NOT NULL THEN
      EXECUTE format(
        'INSERT INTO public.equipements_sous_ensembles (type_code, reference, modele, marque, statut, description)
         SELECT %L, btrim(e.reference), to_jsonb(e)->>''modele'', to_jsonb(e)->>''marque'', coalesce(to_jsonb(e)->>''statut'', ''Disponible''), to_jsonb(e)->>''description''
         FROM public.%I e WHERE nullif(btrim(e.reference), '''') IS NOT NULL
         ON CONFLICT (type_code, reference) DO UPDATE SET modele = EXCLUDED.modele, marque = EXCLUDED.marque, statut = EXCLUDED.statut, description = EXCLUDED.description',
        v_type.code, v_type.table_legacy);
    END IF;
  END LOOP;
END $$;

-- ── 6. Synchronisation dans les deux sens (pendant la bascule) ───────────────
-- Garde-fou contre les boucles : une écriture faite par la synchronisation ne se resynchronise pas.
CREATE OR REPLACE FUNCTION public.se_sync_en_cours()
RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT coalesce(current_setting('app.se_sync', true), '') = 'on' $$;

-- Anciennes colonnes → terminal_sous_ensembles (écrans et fonctions actuels).
CREATE OR REPLACE FUNCTION public.se_sync_colonnes_vers_generique()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_origine TEXT := CASE WHEN TG_TABLE_NAME = 'terminaux' THEN 'parc' ELSE 'stock' END;
  v_new JSONB;
  v_old JSONB;
  v_type RECORD;
  v_ref TEXT;
BEGIN
  IF public.se_sync_en_cours() THEN RETURN NULL; END IF;
  PERFORM set_config('app.se_sync', 'on', true);
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.terminal_sous_ensembles WHERE origine = v_origine AND terminal_id = OLD.id::text;
  ELSE
    v_new := to_jsonb(NEW);
    v_old := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
    FOR v_type IN SELECT code, colonne_legacy FROM public.sous_ensemble_types WHERE colonne_legacy IS NOT NULL LOOP
      CONTINUE WHEN NOT (v_new ? v_type.colonne_legacy);
      v_ref := nullif(btrim(v_new->>v_type.colonne_legacy), '');
      CONTINUE WHEN TG_OP = 'UPDATE' AND v_ref IS NOT DISTINCT FROM nullif(btrim(v_old->>v_type.colonne_legacy), '')
        AND (v_new->>'reference') IS NOT DISTINCT FROM (v_old->>'reference');
      IF v_ref IS NULL THEN
        DELETE FROM public.terminal_sous_ensembles WHERE origine = v_origine AND terminal_id = NEW.id::text AND type_code = v_type.code;
      ELSE
        INSERT INTO public.terminal_sous_ensembles (origine, terminal_id, terminal_reference, type_code, reference)
        VALUES (v_origine, NEW.id::text, v_new->>'reference', v_type.code, v_ref)
        ON CONFLICT (origine, terminal_id, type_code) DO UPDATE SET reference = EXCLUDED.reference, terminal_reference = EXCLUDED.terminal_reference, updated_at = now();
      END IF;
    END LOOP;
  END IF;
  PERFORM set_config('app.se_sync', 'off', true);
  RETURN NULL;
END $$;

-- terminal_sous_ensembles → anciennes colonnes (types d'origine) ; historique des types ajoutés.
CREATE OR REPLACE FUNCTION public.se_sync_generique_vers_colonnes()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_row public.terminal_sous_ensembles%ROWTYPE;
  v_colonne TEXT;
  v_table TEXT;
  v_old TEXT;
  v_newref TEXT;
  v_idtype TEXT;
BEGIN
  IF public.se_sync_en_cours() THEN RETURN NULL; END IF;
  IF TG_OP = 'DELETE' THEN v_row := OLD; ELSE v_row := NEW; END IF;
  IF TG_OP <> 'INSERT' THEN v_old := OLD.reference; END IF;
  IF TG_OP <> 'DELETE' THEN v_newref := NEW.reference; END IF;
  v_table := CASE WHEN v_row.origine = 'parc' THEN 'terminaux' ELSE 'terminaux_assembles' END;
  SELECT colonne_legacy INTO v_colonne FROM public.sous_ensemble_types WHERE code = v_row.type_code;
  IF v_colonne IS NOT NULL THEN
    -- Type d'origine : l'ancienne colonne suit (son déclencheur journalise l'historique).
    IF to_regclass('public.' || v_table) IS NOT NULL
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = v_table AND column_name = v_colonne) THEN
      PERFORM set_config('app.se_sync', 'on', true);
      -- Identifiant converti vers le type de la colonne (uuid ou entier) : l'index de la clé sert.
      SELECT format_type(a.atttypid, a.atttypmod) INTO v_idtype FROM pg_attribute a
      WHERE a.attrelid = ('public.' || v_table)::regclass AND a.attname = 'id' AND NOT a.attisdropped;
      EXECUTE format('UPDATE public.%I SET %I = $1 WHERE id = CAST($2 AS %s)', v_table, v_colonne, v_idtype) USING v_newref, v_row.terminal_id;
      PERFORM set_config('app.se_sync', 'off', true);
    END IF;
  ELSIF v_old IS DISTINCT FROM v_newref AND to_regclass('public.terminal_sous_ensembles_historique') IS NOT NULL THEN
    -- Type ajouté : journalisé ici (même table que les types d'origine).
    INSERT INTO public.terminal_sous_ensembles_historique (terminal_reference, terminal_id, origine, sous_ensemble, ancienne_reference, nouvelle_reference, type_changement)
    VALUES (v_row.terminal_reference, CASE WHEN v_row.origine = 'parc' THEN v_row.terminal_id END, v_row.origine, v_row.type_code, v_old, v_newref,
            CASE WHEN v_row.origine = 'parc' THEN 'configuration' ELSE 'stock' END);
  END IF;
  RETURN NULL;
END $$;

-- Stock : anciennes tables equipments_* ↔ equipements_sous_ensembles.
CREATE OR REPLACE FUNCTION public.se_sync_stock_vers_generique()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_code TEXT := (SELECT code FROM public.sous_ensemble_types WHERE table_legacy = TG_TABLE_NAME);
  v_row JSONB;
BEGIN
  IF TG_OP = 'DELETE' THEN v_row := to_jsonb(OLD); ELSE v_row := to_jsonb(NEW); END IF;
  IF v_code IS NULL OR public.se_sync_en_cours() THEN RETURN NULL; END IF;
  PERFORM set_config('app.se_sync', 'on', true);
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.equipements_sous_ensembles WHERE type_code = v_code AND reference = btrim(OLD.reference);
  ELSE
    IF TG_OP = 'UPDATE' AND btrim(OLD.reference) IS DISTINCT FROM btrim(NEW.reference) THEN
      DELETE FROM public.equipements_sous_ensembles WHERE type_code = v_code AND reference = btrim(OLD.reference);
    END IF;
    INSERT INTO public.equipements_sous_ensembles (type_code, reference, modele, marque, statut, description)
    VALUES (v_code, btrim(v_row->>'reference'), v_row->>'modele', v_row->>'marque', coalesce(v_row->>'statut', 'Disponible'), v_row->>'description')
    ON CONFLICT (type_code, reference) DO UPDATE SET modele = EXCLUDED.modele, marque = EXCLUDED.marque, statut = EXCLUDED.statut, description = EXCLUDED.description, updated_at = now();
  END IF;
  PERFORM set_config('app.se_sync', 'off', true);
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.se_sync_stock_vers_colonnes()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_row public.equipements_sous_ensembles%ROWTYPE;
  v_table TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN v_row := OLD; ELSE v_row := NEW; END IF;
  v_table := (SELECT table_legacy FROM public.sous_ensemble_types WHERE code = v_row.type_code);
  IF v_table IS NULL OR to_regclass('public.' || v_table) IS NULL OR public.se_sync_en_cours() THEN RETURN NULL; END IF;
  PERFORM set_config('app.se_sync', 'on', true);
  IF TG_OP = 'DELETE' THEN
    EXECUTE format('DELETE FROM public.%I WHERE btrim(reference) = $1', v_table) USING OLD.reference;
  ELSE
    IF TG_OP = 'UPDATE' AND OLD.reference IS DISTINCT FROM NEW.reference THEN
      EXECUTE format('UPDATE public.%I SET reference = $1 WHERE btrim(reference) = $2', v_table) USING NEW.reference, OLD.reference;
    END IF;
    EXECUTE format(
      'INSERT INTO public.%I (reference, modele, marque, statut, description) VALUES ($1, coalesce($2, ''''), coalesce($3, ''''), $4, $5)
       ON CONFLICT (reference) DO UPDATE SET modele = EXCLUDED.modele, marque = EXCLUDED.marque, statut = EXCLUDED.statut, description = EXCLUDED.description', v_table)
      USING NEW.reference, NEW.modele, NEW.marque, NEW.statut, NEW.description;
  END IF;
  PERFORM set_config('app.se_sync', 'off', true);
  RETURN NULL;
END $$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['terminaux', 'terminaux_assembles'] LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    EXECUTE format('DROP TRIGGER IF EXISTS se_modele_par_defaut ON public.%I', t);
    EXECUTE format('CREATE TRIGGER se_modele_par_defaut BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.terminal_modele_par_defaut()', t);
    EXECUTE format('DROP TRIGGER IF EXISTS zz_se_sync ON public.%I', t);
    EXECUTE format('CREATE TRIGGER zz_se_sync AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.se_sync_colonnes_vers_generique()', t);
  END LOOP;
  FOR t IN SELECT table_legacy FROM public.sous_ensemble_types WHERE table_legacy IS NOT NULL LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    EXECUTE format('DROP TRIGGER IF EXISTS zz_se_sync ON public.%I', t);
    EXECUTE format('CREATE TRIGGER zz_se_sync AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.se_sync_stock_vers_generique()', t);
  END LOOP;
END $$;
DROP TRIGGER IF EXISTS zz_se_sync ON public.terminal_sous_ensembles;
CREATE TRIGGER zz_se_sync AFTER INSERT OR UPDATE OR DELETE ON public.terminal_sous_ensembles
  FOR EACH ROW EXECUTE FUNCTION public.se_sync_generique_vers_colonnes();
DROP TRIGGER IF EXISTS zz_se_sync ON public.equipements_sous_ensembles;
CREATE TRIGGER zz_se_sync AFTER INSERT OR UPDATE OR DELETE ON public.equipements_sous_ensembles
  FOR EACH ROW EXECUTE FUNCTION public.se_sync_stock_vers_colonnes();

-- ── 7. Mise à jour de updated_at, RLS (comptes connectés, comme le parc) ──────
CREATE OR REPLACE FUNCTION public.se_touch()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['sous_ensemble_types', 'terminal_modeles', 'terminal_sous_ensembles', 'equipements_sous_ensembles'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS se_touch ON public.%I', t);
    EXECUTE format('CREATE TRIGGER se_touch BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.se_touch()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['sous_ensemble_types', 'terminal_modeles', 'terminal_modele_sous_ensembles', 'terminal_sous_ensembles', 'equipements_sous_ensembles'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = 'Allow app access on ' || t) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (auth.role() = ''authenticated'') WITH CHECK (auth.role() = ''authenticated'')', 'Allow app access on ' || t, t);
    END IF;
  END LOOP;
END $$;

-- Un type d'origine ne se supprime pas (il porte encore une ancienne colonne) ; un type ajouté
-- utilisé par un terminal ou un modèle non plus (clés étrangères).
CREATE OR REPLACE FUNCTION public.se_type_protege()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF OLD.colonne_legacy IS NOT NULL THEN
    RAISE EXCEPTION 'Type d''origine : désactivez-le plutôt que de le supprimer.' USING ERRCODE = '22023';
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS se_type_protege ON public.sous_ensemble_types;
CREATE TRIGGER se_type_protege BEFORE DELETE ON public.sous_ensemble_types FOR EACH ROW EXECUTE FUNCTION public.se_type_protege();

SELECT 'Catalogue des sous-ensembles et modèles de terminaux installés (étape 1)' AS resultat;
