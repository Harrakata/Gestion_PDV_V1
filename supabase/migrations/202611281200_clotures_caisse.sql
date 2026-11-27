-- ============================================================
-- Clôture de caisse des guichetières
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), APRÈS 202611261200_securite_lot_a.sql
-- ============================================================
--  Voir docs/SPEC-CLOTURE-CAISSE.md.
--
--  1. La guichetière déclare chaque soir le montant qu'elle remet (statut « declaree »).
--  2. Le chef d'agence confirme le montant reçu (statut « recue ») : le versement du jour est
--     alors remplacé par ce montant dans versements_guichetieres (déclencheur ci-dessous).
--  3. L'application compare au montant dû d'après l'état du système (CCOPE) et enregistre
--     l'écart (« rapprochement ») : montant_du, ecart, hors_tolerance.
--  4. Écart hors tolérance : la guichetière justifie, le chef valide ou refuse. Définitif.
--
--  Sécurité : si le lot A est installé, les écritures sont contrôlées par sa garde (même mode
--  observe / enforce). Sinon la table est créée sans contrôle : installer le lot A puis
--  relancer cette migration. Si le lot A est relancé plus tard, relancer aussi celle-ci.
--  Migration idempotente.
-- ============================================================

-- ── 1. Table ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.clotures_caisse (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code_prepose          TEXT NOT NULL,
  guichetiere_id        TEXT,
  guichetiere_nom       TEXT,
  agence                TEXT NOT NULL,          -- agence au moment de la clôture
  secteur               TEXT,
  region                TEXT,
  date_caisse           DATE NOT NULL,
  -- Déclaration
  montant_declare       NUMERIC(18,2) NOT NULL CHECK (montant_declare >= 0),
  commentaire           TEXT,
  declare_par_role      TEXT NOT NULL DEFAULT 'guichetiere'
                          CHECK (declare_par_role IN ('guichetiere', 'chef_agence', 'exploitation')),
  declare_par_nom       TEXT,
  declare_le            TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Réception par le chef d'agence
  statut                TEXT NOT NULL DEFAULT 'declaree' CHECK (statut IN ('declaree', 'recue')),
  montant_recu          NUMERIC(18,2) CHECK (montant_recu >= 0),
  recu_le               TIMESTAMPTZ,
  recu_par_nom          TEXT,
  -- Rapprochement avec l'état du système
  montant_du            NUMERIC(18,2),
  ecart                 NUMERIC(18,2),
  hors_tolerance        BOOLEAN,
  rapproche_le          TIMESTAMPTZ,
  -- Justification par la guichetière
  motif_ecart           TEXT,
  justification         TEXT,
  justifie_le           TIMESTAMPTZ,
  -- Décision du chef d'agence
  decision              TEXT CHECK (decision IN ('validee', 'refusee')),
  decision_commentaire  TEXT,
  decide_le             TIMESTAMPTZ,
  decide_par_nom        TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT clotures_caisse_une_par_jour UNIQUE (code_prepose, date_caisse),
  CONSTRAINT clotures_caisse_recue CHECK (statut = 'declaree' OR montant_recu IS NOT NULL),
  CONSTRAINT clotures_caisse_decision CHECK (
    decision IS NULL OR (statut = 'recue' AND nullif(btrim(coalesce(justification, '')), '') IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS clotures_caisse_agence_date_idx ON public.clotures_caisse (agence, date_caisse DESC);
CREATE INDEX IF NOT EXISTS clotures_caisse_date_idx ON public.clotures_caisse (date_caisse DESC);
CREATE INDEX IF NOT EXISTS clotures_caisse_secteur_date_idx ON public.clotures_caisse (secteur, date_caisse DESC);

-- ── 2. RLS (permissive, comme les autres tables de l'application) ───────────
ALTER TABLE public.clotures_caisse ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'clotures_caisse' AND policyname = 'Allow app access on clotures_caisse'
  ) THEN
    CREATE POLICY "Allow app access on clotures_caisse" ON public.clotures_caisse
      FOR ALL USING (auth.role() IN ('anon', 'authenticated'))
      WITH CHECK (auth.role() IN ('anon', 'authenticated'));
  END IF;
END $$;

-- ── 3. Horodatage et versement du jour ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.clotures_caisse_touch()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

DROP TRIGGER IF EXISTS zz_clotures_caisse_touch ON public.clotures_caisse;
CREATE TRIGGER zz_clotures_caisse_touch BEFORE UPDATE ON public.clotures_caisse
  FOR EACH ROW EXECUTE FUNCTION public.clotures_caisse_touch();

-- Montant reçu → versement du jour (remplace celui saisi pour ce jour). S'exécute avec les
-- droits de l'appelant : la garde des versements s'applique aussi.
CREATE OR REPLACE FUNCTION public.clotures_caisse_versement()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.montant_recu IS NULL OR to_regclass('public.versements_guichetieres') IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.montant_recu IS NOT DISTINCT FROM OLD.montant_recu THEN RETURN NEW; END IF;
  DELETE FROM public.versements_guichetieres
  WHERE btrim(guichetiere_code::text) = btrim(NEW.code_prepose) AND date_versement::date = NEW.date_caisse;
  IF NEW.montant_recu > 0 THEN
    INSERT INTO public.versements_guichetieres (guichetiere_code, date_versement, montant)
    VALUES (NEW.code_prepose, NEW.date_caisse, NEW.montant_recu);
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS zz_clotures_caisse_versement ON public.clotures_caisse;
CREATE TRIGGER zz_clotures_caisse_versement AFTER INSERT OR UPDATE OF montant_recu ON public.clotures_caisse
  FOR EACH ROW EXECUTE FUNCTION public.clotures_caisse_versement();

-- ── 4. Temps réel (cloche des chefs d'agence et des guichetières) ───────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publication supabase_realtime absente : la cloche relira la table chaque minute.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'clotures_caisse'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.clotures_caisse;
  END IF;
  ALTER TABLE public.clotures_caisse REPLICA IDENTITY FULL;
END $$;

-- ── 5. Sécurité (lot A) ─────────────────────────────────────────────────────
DO $migration$
BEGIN
  IF to_regnamespace('app_security') IS NULL THEN
    RAISE NOTICE 'Lot A absent : clotures_caisse créée SANS contrôle des écritures. Installer 202611261200_securite_lot_a.sql puis relancer cette migration.';
    RETURN;
  END IF;

  -- Guichetière connectée : codes préposé et agences de ses fiches en cours.
  EXECUTE $fn$
  CREATE OR REPLACE FUNCTION app_security.my_teller(OUT codes TEXT[], OUT agences TEXT[])
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
    SELECT array_agg(DISTINCT btrim(g."codePrepose"::text)) FILTER (WHERE btrim(coalesce(g."codePrepose"::text, '')) <> ''),
           array_agg(DISTINCT app_security.norm(g."agenceAssigne")) FILTER (WHERE app_security.norm(g."agenceAssigne") <> '')
    FROM public.guichetieres g
    WHERE coalesce(g.is_current, true) AND app_security.is_me(g.auth_user_id::text, g.email)
      AND app_security.space_active('espace-guichetiere', g.id::text)
  $$;
  $fn$;

  -- Règle : Exploitation (État comptable) ; la guichetière pour sa déclaration et sa
  -- justification ; le chef de l'agence de la clôture pour la réception, le rapprochement et
  -- la décision. Aucune modification après la décision, aucune suppression.
  EXECUTE $fn$
  CREATE OR REPLACE FUNCTION app_security.rule_cloture(p_op TEXT, o JSONB, n JSONB, c TEXT[])
  RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
  DECLARE
    chef RECORD;
    me RECORD;
    d JSONB := coalesce(n, o);
    v_chef BOOLEAN;
    v_mine BOOLEAN;
    c_identity CONSTANT TEXT[] := ARRAY['code_prepose', 'date_caisse', 'agence', 'guichetiere_id', 'declare_par_role'];
    c_declare CONSTANT TEXT[] := ARRAY['montant_declare', 'commentaire', 'declare_le', 'guichetiere_nom', 'declare_par_nom', 'secteur', 'region'];
    c_justify CONSTANT TEXT[] := ARRAY['motif_ecart', 'justification', 'justifie_le'];
    c_receive CONSTANT TEXT[] := ARRAY['statut', 'montant_recu', 'recu_le', 'recu_par_nom'];
    c_match CONSTANT TEXT[] := ARRAY['montant_du', 'ecart', 'hors_tolerance', 'rapproche_le'];
    c_decide CONSTANT TEXT[] := ARRAY['decision', 'decision_commentaire', 'decide_le', 'decide_par_nom'];
  BEGIN
    IF app_security.can_write('chiffres-daffaires') THEN RETURN NULL; END IF;
    IF p_op = 'DELETE' THEN RETURN 'suppression de clôture réservée à l''Exploitation'; END IF;

    SELECT * INTO chef FROM app_security.my_chef();
    SELECT * INTO me FROM app_security.my_teller();
    v_chef := chef.agences IS NOT NULL AND app_security.norm(d->>'agence') = ANY (chef.agences)
      AND (o IS NULL OR app_security.norm(o->>'agence') = ANY (chef.agences));
    v_mine := me.codes IS NOT NULL AND btrim(d->>'code_prepose') = ANY (me.codes)
      AND (o IS NULL OR btrim(o->>'code_prepose') = ANY (me.codes));

    IF p_op = 'INSERT' THEN
      IF n->>'decision' IS NOT NULL THEN RETURN 'clôture créée déjà décidée'; END IF;
      IF v_mine THEN
        IF n->>'declare_par_role' <> 'guichetiere' OR n->>'statut' <> 'declaree' OR n->>'montant_recu' IS NOT NULL
           OR n->>'montant_du' IS NOT NULL OR n->>'ecart' IS NOT NULL OR n->>'hors_tolerance' IS NOT NULL THEN
          RETURN 'la guichetière déclare seulement le montant remis';
        END IF;
        IF NOT (app_security.norm(n->>'agence') = ANY (coalesce(me.agences, '{}'))) THEN
          RETURN 'clôture déclarée pour une autre agence que la sienne';
        END IF;
        RETURN NULL;
      END IF;
      IF v_chef AND app_security.agencies_of_teller(n->>'code_prepose') && chef.agences THEN
        IF n->>'declare_par_role' <> 'chef_agence' THEN RETURN 'déclarant incohérent'; END IF;
        RETURN NULL;
      END IF;
      RETURN 'clôture d''une guichetière hors de son périmètre';
    END IF;

    -- UPDATE
    IF c && c_identity THEN RETURN 'guichetière, date ou agence d''une clôture non modifiables'; END IF;
    IF o->>'decision' IS NOT NULL THEN RETURN 'clôture déjà tranchée'; END IF;
    IF v_mine THEN
      IF c <@ c_justify THEN RETURN NULL; END IF;
      IF o->>'statut' = 'declaree' AND c <@ (c_declare || c_justify) THEN RETURN NULL; END IF;
      RETURN 'réception, rapprochement et décision réservés au chef d''agence';
    END IF;
    IF v_chef THEN
      IF NOT c <@ (c_receive || c_match || c_decide) THEN RETURN 'la déclaration et la justification appartiennent à la guichetière'; END IF;
      IF c && c_receive AND (n->>'statut' <> 'recue' OR n->>'montant_recu' IS NULL) THEN RETURN 'réception incomplète'; END IF;
      IF c && c_decide AND (n->>'decision' IS NULL OR n->>'decide_le' IS NULL) THEN RETURN 'décision incomplète'; END IF;
      RETURN NULL;
    END IF;
    RETURN 'clôture hors de son périmètre';
  END
  $$;
  $fn$;

  -- Garde commune du lot A, avec la clôture de caisse (reste identique pour les autres tables).
  EXECUTE $fn$
  CREATE OR REPLACE FUNCTION app_security.guard()
  RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
  AS $$
  DECLARE
    v_caller TEXT := app_security.caller(current_user);
    o JSONB := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
    n JSONB := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
    c TEXT[] := CASE WHEN TG_OP = 'UPDATE' THEN app_security.changed(to_jsonb(OLD), to_jsonb(NEW)) ELSE '{}' END;
    v_reason TEXT;
  BEGIN
    IF v_caller IN ('service_role', 'direct') OR (TG_OP = 'UPDATE' AND c = '{}') THEN
      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END IF;

    BEGIN
      IF v_caller = 'anon' OR app_security.uid() IS NULL THEN
        v_reason := 'sans connexion';
      ELSE
        v_reason := CASE TG_TABLE_NAME
          WHEN 'profils_exploitation' THEN app_security.rule_person(TG_OP, o, n, c, ARRAY['profils-exploitation'], '{}')
          WHEN 'profil_utilisateur_templates' THEN CASE WHEN NOT app_security.can_write('profils-exploitation') THEN 'écriture requise sur profils-exploitation' END
          WHEN 'chefs_agence' THEN app_security.rule_person(TG_OP, o, n, c, ARRAY['chefs-agence'], '{"agences": "agenceEnCharge"}')
          WHEN 'guichetieres' THEN app_security.rule_person(TG_OP, o, n, c, ARRAY['guichetieres'], '{"agences": "agenceAssigne"}')
          WHEN 'chefs_secteur' THEN app_security.rule_person(TG_OP, o, n, c, ARRAY['chefs-secteur'], '{"secteurs": "secteurEnCharge"}')
          WHEN 'techniciens' THEN app_security.rule_person(TG_OP, o, n, c, ARRAY['techniciens'], '{}')
          WHEN 'validateurs_paiement_gain' THEN app_security.rule_person(TG_OP, o, n, c,
            CASE WHEN coalesce(n, o)->>'fonction' = 'Directeur général' OR o->>'fonction' = 'Directeur général' THEN ARRAY['direction-generale'] ELSE ARRAY['validation-paiement-gain'] END, '{}')
          WHEN 'paiement_gain_workflow_config' THEN CASE WHEN NOT app_security.can_write('autorisation-paiement-gain') THEN 'écriture requise sur autorisation-paiement-gain' END
          WHEN 'paiement_gain_workflow_events' THEN app_security.rule_gain_event(TG_OP)
          WHEN 'demandes_paiement_gain' THEN app_security.rule_gain(TG_OP, o, n, c)
          WHEN 'app_settings' THEN app_security.rule_setting(TG_OP, o, n)
          WHEN 'salaire_config_historique' THEN CASE WHEN NOT app_security.can_write('parametres') THEN 'écriture requise sur parametres' END
          WHEN 'objectifs_salaire' THEN app_security.rule_objective(o, n)
          WHEN 'versements_guichetieres' THEN app_security.rule_payment(o, n)
          WHEN 'guichetiere_agence_history' THEN app_security.rule_assignment(TG_OP, c)
          WHEN 'clotures_caisse' THEN app_security.rule_cloture(TG_OP, o, n, c)
          ELSE 'table non prévue'
        END;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_reason := 'erreur interne de la garde : ' || SQLERRM; -- en observation, l'action passe
    END;

    IF v_reason IS NOT NULL THEN
      IF app_security.enforcing() THEN
        RAISE EXCEPTION 'Action non autorisée : %', v_reason USING ERRCODE = '42501';
      END IF;
      PERFORM app_security.note(TG_TABLE_NAME, TG_OP, v_caller, v_reason, array_to_string(c, ', '),
        coalesce(coalesce(n, o)->>'id', coalesce(n, o)->>'key'));
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END
  $$;
  $fn$;

  GRANT EXECUTE ON FUNCTION app_security.my_teller() TO PUBLIC;
  GRANT EXECUTE ON FUNCTION app_security.rule_cloture(TEXT, JSONB, JSONB, TEXT[]) TO PUBLIC;

  DROP TRIGGER IF EXISTS aa_app_security ON public.clotures_caisse;
  CREATE TRIGGER aa_app_security BEFORE INSERT OR UPDATE OR DELETE ON public.clotures_caisse
    FOR EACH ROW EXECUTE FUNCTION app_security.guard();
END
$migration$;

SELECT 'Clôture de caisse installée' || CASE WHEN to_regnamespace('app_security') IS NULL THEN ' (sans contrôle : lot A absent)' ELSE ', contrôlée par le lot A' END AS resultat;
