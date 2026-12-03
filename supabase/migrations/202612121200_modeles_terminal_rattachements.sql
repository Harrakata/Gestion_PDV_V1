-- ============================================================
-- Modèles de terminaux : fiche détaillée (fabricant, référence, photo) et rattachement des pièces
-- et des modèles de sous-ensembles aux modèles de terminaux.
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), APRÈS 202612101200_sous_ensembles_catalogue.sql.
-- Migration idempotente. Voir docs/SPEC-SOUS-ENSEMBLES.md.
-- ============================================================
--  Ordre : modèle de terminal → sous-ensemble → modèle de sous-ensemble / pièce.
--   - terminal_modeles : fabricant, reference_fabricant, photo_url (description existait déjà) ;
--   - terminal_modele_pieces : modèles de terminal de chaque pièce (une pièce peut en servir plusieurs :
--     un seul stock, un seul prix) ;
--   - terminal_modele_modeles_se : modèles de terminal de chaque modèle de sous-ensemble.
--  Cohérence contrôlée par la base :
--   - une pièce ou un modèle de sous-ensemble ne se rattache qu'à un modèle qui porte son sous-ensemble ;
--   - un sous-ensemble ne se retire pas d'un modèle tant que des pièces ou modèles de ce sous-ensemble
--     y sont rattachés ;
--   - le sous-ensemble d'une pièce (ou d'un modèle de sous-ensemble) ne change que vers un sous-ensemble
--     porté par tous ses modèles de terminal.
--  type_terminal des pièces et modèles de sous-ensembles suit leurs modèles de terminal (un seul type :
--  ce type ; plusieurs : « tous ») pour les écrans qui le lisent encore.
--  Reprise : chaque pièce ou modèle de sous-ensemble sans rattachement est rattaché aux modèles de terminal
--  qui portent son sous-ensemble et dont le type correspond (« tous » : tous). Son type_terminal ne change
--  pas à la reprise. Ceux qu'aucun modèle ne couvre restent à rattacher depuis l'écran (« Sans modèle »).
--  Sans les tables pieces_sous_ensembles / modeles_sous_ensembles, seule la fiche du modèle est installée.
-- ============================================================

-- ── 1. Fiche du modèle ──────────────────────────────────────────────────────
ALTER TABLE public.terminal_modeles
  ADD COLUMN IF NOT EXISTS fabricant TEXT,
  ADD COLUMN IF NOT EXISTS reference_fabricant TEXT,
  ADD COLUMN IF NOT EXISTS photo_url TEXT;

-- ── 2. Rattachements (identifiant des pièces : type de la base cliente) ─────
DO $$
DECLARE
  v_type TEXT;
BEGIN
  IF to_regclass('public.pieces_sous_ensembles') IS NOT NULL THEN
    SELECT format_type(a.atttypid, a.atttypmod) INTO v_type FROM pg_attribute a
    WHERE a.attrelid = 'public.pieces_sous_ensembles'::regclass AND a.attname = 'id' AND NOT a.attisdropped;
    EXECUTE format($f$CREATE TABLE IF NOT EXISTS public.terminal_modele_pieces (
      modele_id  BIGINT NOT NULL REFERENCES public.terminal_modeles(id) ON DELETE CASCADE,
      piece_id   %s NOT NULL REFERENCES public.pieces_sous_ensembles(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (modele_id, piece_id))$f$, v_type);
    EXECUTE 'CREATE INDEX IF NOT EXISTS terminal_modele_pieces_piece_idx ON public.terminal_modele_pieces (piece_id)';
  END IF;
  IF to_regclass('public.modeles_sous_ensembles') IS NOT NULL THEN
    SELECT format_type(a.atttypid, a.atttypmod) INTO v_type FROM pg_attribute a
    WHERE a.attrelid = 'public.modeles_sous_ensembles'::regclass AND a.attname = 'id' AND NOT a.attisdropped;
    EXECUTE format($f$CREATE TABLE IF NOT EXISTS public.terminal_modele_modeles_se (
      modele_id    BIGINT NOT NULL REFERENCES public.terminal_modeles(id) ON DELETE CASCADE,
      modele_se_id %s NOT NULL REFERENCES public.modeles_sous_ensembles(id) ON DELETE CASCADE,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (modele_id, modele_se_id))$f$, v_type);
    EXECUTE 'CREATE INDEX IF NOT EXISTS terminal_modele_modeles_se_idx ON public.terminal_modele_modeles_se (modele_se_id)';
  END IF;
END $$;

-- ── 3. Règles ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.modele_porte_sous_ensemble(p_modele BIGINT, p_code TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.terminal_modele_sous_ensembles WHERE modele_id = p_modele AND type_code = p_code) $$;

CREATE OR REPLACE FUNCTION public.libelle_sous_ensemble(p_code TEXT)
RETURNS TEXT LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT coalesce((SELECT libelle FROM public.sous_ensemble_types WHERE code = p_code), p_code) $$;

-- Rattachement : le modèle de terminal porte le sous-ensemble de la pièce (ou du modèle de sous-ensemble).
CREATE OR REPLACE FUNCTION public.garde_rattachement_modele()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_code TEXT;
  v_nom TEXT;
BEGIN
  IF TG_TABLE_NAME = 'terminal_modele_pieces' THEN
    SELECT sous_ensemble, nom INTO v_code, v_nom FROM public.pieces_sous_ensembles WHERE id = NEW.piece_id;
  ELSE
    SELECT sous_ensemble, nom INTO v_code, v_nom FROM public.modeles_sous_ensembles WHERE id = NEW.modele_se_id;
  END IF;
  IF NOT public.modele_porte_sous_ensemble(NEW.modele_id, v_code) THEN
    RAISE EXCEPTION 'Ce modèle de terminal ne porte pas le sous-ensemble « % » (« % »)', public.libelle_sous_ensemble(v_code), v_nom
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

-- Sous-ensemble d'une pièce (ou d'un modèle de sous-ensemble) : porté par tous ses modèles de terminal.
CREATE OR REPLACE FUNCTION public.garde_sous_ensemble_rattache()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_bloque BOOLEAN;
BEGIN
  IF NEW.sous_ensemble IS NOT DISTINCT FROM OLD.sous_ensemble THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'pieces_sous_ensembles' THEN
    SELECT EXISTS (SELECT 1 FROM public.terminal_modele_pieces l WHERE l.piece_id = NEW.id
                   AND NOT public.modele_porte_sous_ensemble(l.modele_id, NEW.sous_ensemble)) INTO v_bloque;
  ELSE
    SELECT EXISTS (SELECT 1 FROM public.terminal_modele_modeles_se l WHERE l.modele_se_id = NEW.id
                   AND NOT public.modele_porte_sous_ensemble(l.modele_id, NEW.sous_ensemble)) INTO v_bloque;
  END IF;
  IF v_bloque THEN
    RAISE EXCEPTION 'Un de ses modèles de terminal ne porte pas le sous-ensemble « % » : retirez-le d''abord', public.libelle_sous_ensemble(NEW.sous_ensemble)
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

-- Sous-ensemble retiré d'un modèle : plus aucune pièce ni aucun modèle de ce sous-ensemble rattaché.
-- (Suppression du modèle lui-même : les rattachements partent avec lui.)
CREATE OR REPLACE FUNCTION public.garde_sous_ensemble_modele()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_nombre INT := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.terminal_modeles WHERE id = OLD.modele_id) THEN RETURN OLD; END IF;
  IF to_regclass('public.terminal_modele_pieces') IS NOT NULL THEN
    SELECT v_nombre + count(*) INTO v_nombre FROM public.terminal_modele_pieces l
    JOIN public.pieces_sous_ensembles p ON p.id = l.piece_id
    WHERE l.modele_id = OLD.modele_id AND p.sous_ensemble = OLD.type_code;
  END IF;
  IF to_regclass('public.terminal_modele_modeles_se') IS NOT NULL THEN
    SELECT v_nombre + count(*) INTO v_nombre FROM public.terminal_modele_modeles_se l
    JOIN public.modeles_sous_ensembles s ON s.id = l.modele_se_id
    WHERE l.modele_id = OLD.modele_id AND s.sous_ensemble = OLD.type_code;
  END IF;
  IF v_nombre > 0 THEN
    RAISE EXCEPTION 'Sous-ensemble « % » encore utilisé par % pièce(s) ou modèle(s) de ce modèle de terminal', public.libelle_sous_ensemble(OLD.type_code), v_nombre
      USING ERRCODE = '23503';
  END IF;
  RETURN OLD;
END
$$;

-- type_terminal d'une pièce / d'un modèle de sous-ensemble : celui de ses modèles de terminal.
CREATE OR REPLACE FUNCTION public.sync_type_terminal_rattachement()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_lien RECORD;
BEGIN
  IF current_setting('app.rattachement_reprise', true) = 'on' THEN RETURN NULL; END IF;
  IF TG_OP = 'DELETE' THEN v_lien := OLD; ELSE v_lien := NEW; END IF;
  IF TG_TABLE_NAME = 'terminal_modele_pieces' THEN
    UPDATE public.pieces_sous_ensembles p SET type_terminal = s.type_terminal
    FROM (SELECT CASE WHEN count(DISTINCT m.type_terminal) = 1 THEN min(m.type_terminal) ELSE 'tous' END AS type_terminal
          FROM public.terminal_modele_pieces l JOIN public.terminal_modeles m ON m.id = l.modele_id
          WHERE l.piece_id = v_lien.piece_id HAVING count(*) > 0) s
    WHERE p.id = v_lien.piece_id AND p.type_terminal IS DISTINCT FROM s.type_terminal;
  ELSE
    UPDATE public.modeles_sous_ensembles p SET type_terminal = s.type_terminal
    FROM (SELECT CASE WHEN count(DISTINCT m.type_terminal) = 1 THEN min(m.type_terminal) ELSE 'tous' END AS type_terminal
          FROM public.terminal_modele_modeles_se l JOIN public.terminal_modeles m ON m.id = l.modele_id
          WHERE l.modele_se_id = v_lien.modele_se_id HAVING count(*) > 0) s
    WHERE p.id = v_lien.modele_se_id AND p.type_terminal IS DISTINCT FROM s.type_terminal;
  END IF;
  RETURN NULL;
END
$$;

-- Type d'un modèle de terminal changé : ses pièces et modèles de sous-ensembles suivent.
CREATE OR REPLACE FUNCTION public.sync_type_terminal_modele()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.type_terminal IS NOT DISTINCT FROM OLD.type_terminal THEN RETURN NULL; END IF;
  IF to_regclass('public.terminal_modele_pieces') IS NOT NULL THEN
    UPDATE public.pieces_sous_ensembles p SET type_terminal = s.type_terminal
    FROM (SELECT l.piece_id, CASE WHEN count(DISTINCT m.type_terminal) = 1 THEN min(m.type_terminal) ELSE 'tous' END AS type_terminal
          FROM public.terminal_modele_pieces l JOIN public.terminal_modeles m ON m.id = l.modele_id
          WHERE l.piece_id IN (SELECT piece_id FROM public.terminal_modele_pieces WHERE modele_id = NEW.id)
          GROUP BY l.piece_id) s
    WHERE p.id = s.piece_id AND p.type_terminal IS DISTINCT FROM s.type_terminal;
  END IF;
  IF to_regclass('public.terminal_modele_modeles_se') IS NOT NULL THEN
    UPDATE public.modeles_sous_ensembles p SET type_terminal = s.type_terminal
    FROM (SELECT l.modele_se_id, CASE WHEN count(DISTINCT m.type_terminal) = 1 THEN min(m.type_terminal) ELSE 'tous' END AS type_terminal
          FROM public.terminal_modele_modeles_se l JOIN public.terminal_modeles m ON m.id = l.modele_id
          WHERE l.modele_se_id IN (SELECT modele_se_id FROM public.terminal_modele_modeles_se WHERE modele_id = NEW.id)
          GROUP BY l.modele_se_id) s
    WHERE p.id = s.modele_se_id AND p.type_terminal IS DISTINCT FROM s.type_terminal;
  END IF;
  RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS tm_garde_sous_ensemble ON public.terminal_modele_sous_ensembles;
CREATE TRIGGER tm_garde_sous_ensemble BEFORE DELETE ON public.terminal_modele_sous_ensembles
  FOR EACH ROW EXECUTE FUNCTION public.garde_sous_ensemble_modele();
DROP TRIGGER IF EXISTS tm_sync_type_terminal ON public.terminal_modeles;
CREATE TRIGGER tm_sync_type_terminal AFTER UPDATE OF type_terminal ON public.terminal_modeles
  FOR EACH ROW EXECUTE FUNCTION public.sync_type_terminal_modele();

DO $$
DECLARE
  v_lien TEXT;
  v_objet TEXT;
BEGIN
  FOR v_lien, v_objet IN SELECT * FROM (VALUES ('terminal_modele_pieces', 'pieces_sous_ensembles'), ('terminal_modele_modeles_se', 'modeles_sous_ensembles')) AS t(lien, objet) LOOP
    CONTINUE WHEN to_regclass('public.' || v_lien) IS NULL;
    EXECUTE format('DROP TRIGGER IF EXISTS tm_garde_rattachement ON public.%I', v_lien);
    EXECUTE format('CREATE TRIGGER tm_garde_rattachement BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.garde_rattachement_modele()', v_lien);
    EXECUTE format('DROP TRIGGER IF EXISTS tm_sync_type_terminal ON public.%I', v_lien);
    EXECUTE format('CREATE TRIGGER tm_sync_type_terminal AFTER INSERT OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.sync_type_terminal_rattachement()', v_lien);
    EXECUTE format('DROP TRIGGER IF EXISTS tm_garde_sous_ensemble ON public.%I', v_objet);
    EXECUTE format('CREATE TRIGGER tm_garde_sous_ensemble BEFORE UPDATE OF sous_ensemble ON public.%I FOR EACH ROW EXECUTE FUNCTION public.garde_sous_ensemble_rattache()', v_objet);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_lien);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_lien AND policyname = 'Allow app access on ' || v_lien) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (auth.role() = ''authenticated'') WITH CHECK (auth.role() = ''authenticated'')', 'Allow app access on ' || v_lien, v_lien);
    END IF;
  END LOOP;
END $$;

-- ── 4. Reprise (éléments encore sans rattachement ; type_terminal inchangé) ──
DO $$
BEGIN
  PERFORM set_config('app.rattachement_reprise', 'on', true);
  IF to_regclass('public.terminal_modele_pieces') IS NOT NULL THEN
    INSERT INTO public.terminal_modele_pieces (modele_id, piece_id)
    SELECT m.id, p.id FROM public.pieces_sous_ensembles p
    JOIN public.terminal_modeles m ON coalesce(nullif(p.type_terminal, ''), 'tous') = 'tous' OR m.type_terminal = p.type_terminal
    WHERE public.modele_porte_sous_ensemble(m.id, p.sous_ensemble)
      AND NOT EXISTS (SELECT 1 FROM public.terminal_modele_pieces l WHERE l.piece_id = p.id)
    ON CONFLICT DO NOTHING;
  END IF;
  IF to_regclass('public.terminal_modele_modeles_se') IS NOT NULL THEN
    INSERT INTO public.terminal_modele_modeles_se (modele_id, modele_se_id)
    SELECT m.id, s.id FROM public.modeles_sous_ensembles s
    JOIN public.terminal_modeles m ON coalesce(nullif(s.type_terminal, ''), 'tous') = 'tous' OR m.type_terminal = s.type_terminal
    WHERE public.modele_porte_sous_ensemble(m.id, s.sous_ensemble)
      AND NOT EXISTS (SELECT 1 FROM public.terminal_modele_modeles_se l WHERE l.modele_se_id = s.id)
    ON CONFLICT DO NOTHING;
  END IF;
  PERFORM set_config('app.rattachement_reprise', 'off', true);
END $$;

SELECT 'Modèles de terminaux : fiche détaillée et rattachements installés' AS resultat;
