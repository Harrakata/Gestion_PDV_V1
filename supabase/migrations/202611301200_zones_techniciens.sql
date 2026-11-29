-- ============================================================
-- Zones techniciens : périmètre de maintenance confié à un technicien
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), de préférence APRÈS
-- 202611261200_securite_lot_a.sql (contrôle des écritures) et add_tickets_intervention_link.sql.
-- ============================================================
--  Voir docs/SPEC-ZONES-TECHNICIENS.md.
--
--  Une zone regroupe des agences (avec leurs terminaux) et/ou des points de vente Mobi. Des
--  techniciens en ont la charge sur des périodes : un titulaire, et un remplaçant ponctuel
--  (congé, absence) qui prend la main pendant sa période. Les périodes se programment à l'avance
--  et se changent à tout moment.
--
--  Historique : périmètre et affectations sont des périodes (jamais effacées, seulement closes
--  ou annulées). Chaque changement est en plus journalisé PAR LA BASE dans
--  zones_techniciens_evenements (aucun oubli possible côté application).
--
--  Tickets : à la création d'un ticket, la base renseigne sa zone et, s'il n'est assigné à
--  personne, l'assigne au technicien responsable de la zone (fonctionnalité activée seulement).
--
--  Sécurité : écritures réservées à l'Exploitation en écriture sur « Zones techniciens »,
--  par un déclencheur ADDITIF, même mode observe / enforce que le lot A. Seul le calcul des droits
--  (app_security.exploitation_level) est remplacé, pour y ajouter ce menu. Sans lot A, les tables sont créées sans contrôle (avis affiché).
--  Migration idempotente.
-- ============================================================

-- ── 1. Tables ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.zones_techniciens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code         TEXT,
  nom          TEXT NOT NULL CHECK (btrim(nom) <> ''),
  description  TEXT,
  statut       TEXT NOT NULL DEFAULT 'active' CHECK (statut IN ('active', 'archivee')),
  maj_par_nom  TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS zones_techniciens_nom_actif_uniq
  ON public.zones_techniciens (lower(btrim(nom))) WHERE statut = 'active';

-- Composition de la zone, par périodes. Agence : clé = codePDV (stable quand l'agence est
-- renommée, contrairement à son id). Point de vente Mobi : clé = codePointVente.
CREATE TABLE IF NOT EXISTS public.zones_techniciens_perimetre (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id       UUID NOT NULL REFERENCES public.zones_techniciens(id) ON DELETE CASCADE,
  element_type  TEXT NOT NULL CHECK (element_type IN ('agence', 'point_vente_mobi')),
  element_cle   TEXT NOT NULL CHECK (btrim(element_cle) <> ''),
  element_nom   TEXT,
  agence_nom    TEXT,
  debut         TIMESTAMPTZ NOT NULL DEFAULT now(),
  fin           TIMESTAMPTZ,
  maj_par_nom   TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT zones_techniciens_perimetre_periode CHECK (fin IS NULL OR fin >= debut)
);
-- Un élément n'appartient qu'à une zone à la fois.
CREATE UNIQUE INDEX IF NOT EXISTS zones_techniciens_perimetre_ouvert_uniq
  ON public.zones_techniciens_perimetre (element_type, element_cle) WHERE fin IS NULL;
CREATE INDEX IF NOT EXISTS zones_techniciens_perimetre_zone_idx ON public.zones_techniciens_perimetre (zone_id);

-- Techniciens en charge, par périodes [debut, fin) ; fin NULL = sans fin prévue.
CREATE TABLE IF NOT EXISTS public.zones_techniciens_affectations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id         UUID NOT NULL REFERENCES public.zones_techniciens(id) ON DELETE CASCADE,
  technicien_id   TEXT NOT NULL CHECK (btrim(technicien_id) <> ''),
  technicien_nom  TEXT,
  role            TEXT NOT NULL DEFAULT 'titulaire' CHECK (role IN ('titulaire', 'remplacant')),
  debut           TIMESTAMPTZ NOT NULL,
  fin             TIMESTAMPTZ,
  motif           TEXT,
  annulee         BOOLEAN NOT NULL DEFAULT false,
  maj_par_nom     TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT zones_techniciens_affectations_periode CHECK (fin IS NULL OR fin > debut)
);
CREATE INDEX IF NOT EXISTS zones_techniciens_affectations_zone_idx ON public.zones_techniciens_affectations (zone_id, debut);
CREATE INDEX IF NOT EXISTS zones_techniciens_affectations_technicien_idx ON public.zones_techniciens_affectations (technicien_id);

-- Rappels envoyés par l'Exploitation (le message lui-même est un message de l'exploitation ciblé
-- sur le technicien : cloche, push et accusé de lecture existants).
CREATE TABLE IF NOT EXISTS public.zones_techniciens_rappels (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id         UUID NOT NULL REFERENCES public.zones_techniciens(id) ON DELETE CASCADE,
  technicien_id   TEXT NOT NULL,
  technicien_nom  TEXT,
  action_type     TEXT,      -- ticket | planning | preventive | libre
  action_ref      TEXT,
  action_libelle  TEXT,
  message         TEXT NOT NULL,
  message_id      BIGINT,    -- messages_exploitation.id
  maj_par_nom     TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS zones_techniciens_rappels_zone_idx ON public.zones_techniciens_rappels (zone_id, created_at DESC);
CREATE INDEX IF NOT EXISTS zones_techniciens_rappels_technicien_idx ON public.zones_techniciens_rappels (technicien_id, created_at DESC);

-- Journal des changements, écrit uniquement par la base (déclencheurs ci-dessous).
CREATE TABLE IF NOT EXISTS public.zones_techniciens_evenements (
  id          BIGSERIAL PRIMARY KEY,
  zone_id     UUID NOT NULL REFERENCES public.zones_techniciens(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  acteur_nom  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS zones_techniciens_evenements_zone_idx ON public.zones_techniciens_evenements (zone_id, created_at DESC);

-- ── 2. RLS ──────────────────────────────────────────────────────────────────
-- Lecture : tout compte connecté (le chef d'agence et la guichetière voient leur technicien).
-- Écriture : contrôlée par la garde (section 6). Journal : lecture seule.
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['zones_techniciens', 'zones_techniciens_perimetre', 'zones_techniciens_affectations', 'zones_techniciens_rappels'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = 'Allow app access on ' || t) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (auth.role() = ''authenticated'') WITH CHECK (auth.role() = ''authenticated'')', 'Allow app access on ' || t, t);
    END IF;
  END LOOP;
  ALTER TABLE public.zones_techniciens_evenements ENABLE ROW LEVEL SECURITY;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'zones_techniciens_evenements' AND policyname = 'Read zones_techniciens_evenements') THEN
    CREATE POLICY "Read zones_techniciens_evenements" ON public.zones_techniciens_evenements
      FOR SELECT USING (auth.role() = 'authenticated');
  END IF;
END $$;

-- ── 3. Horodatage et règles de période ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.zones_techniciens_touch()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['zones_techniciens', 'zones_techniciens_perimetre', 'zones_techniciens_affectations'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS zz_touch ON public.%I', t);
    EXECUTE format('CREATE TRIGGER zz_touch BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.zones_techniciens_touch()', t);
  END LOOP;
END $$;

-- Deux titulaires (ou deux remplaçants) d'une même zone ne se chevauchent jamais. Le verrou par
-- zone évite que deux enregistrements simultanés passent tous les deux le contrôle.
CREATE OR REPLACE FUNCTION public.zones_techniciens_affectations_check()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  -- Période annulée, ou fin avant le début (refusée ensuite par la contrainte de période).
  IF NEW.annulee OR (NEW.fin IS NOT NULL AND NEW.fin <= NEW.debut) THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('zones_techniciens:' || NEW.zone_id::text));
  IF EXISTS (
    SELECT 1 FROM public.zones_techniciens_affectations a
    WHERE a.zone_id = NEW.zone_id AND a.role = NEW.role AND NOT a.annulee AND a.id <> NEW.id
      AND tstzrange(a.debut, a.fin, '[)') && tstzrange(NEW.debut, NEW.fin, '[)')
  ) THEN
    RAISE EXCEPTION 'Période en chevauchement : un autre % est déjà en charge de cette zone sur cette période.',
      CASE NEW.role WHEN 'titulaire' THEN 'titulaire' ELSE 'remplaçant' END
      USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS zz_affectations_check ON public.zones_techniciens_affectations;
CREATE TRIGGER zz_affectations_check BEFORE INSERT OR UPDATE OF debut, fin, role, annulee, zone_id
  ON public.zones_techniciens_affectations FOR EACH ROW EXECUTE FUNCTION public.zones_techniciens_affectations_check();

-- ── 4. Journal des changements ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.zones_techniciens_journal()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  n JSONB := to_jsonb(NEW);
  o JSONB := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END;
  v_zone UUID;
  v_type TEXT;
  v_details JSONB;
BEGIN
  IF TG_TABLE_NAME = 'zones_techniciens' THEN
    v_zone := NEW.id;
    v_details := jsonb_build_object('nom', n->>'nom', 'code', n->>'code');
    IF TG_OP = 'INSERT' THEN
      v_type := 'zone_creee';
    ELSIF n->>'statut' IS DISTINCT FROM o->>'statut' THEN
      v_type := CASE WHEN n->>'statut' = 'archivee' THEN 'zone_archivee' ELSE 'zone_reactivee' END;
    ELSIF (n->>'nom', n->>'code', n->>'description') IS DISTINCT FROM (o->>'nom', o->>'code', o->>'description') THEN
      v_type := 'zone_modifiee';
      v_details := jsonb_build_object(
        'avant', jsonb_build_object('nom', o->>'nom', 'code', o->>'code', 'description', o->>'description'),
        'apres', jsonb_build_object('nom', n->>'nom', 'code', n->>'code', 'description', n->>'description'));
    END IF;
  ELSIF TG_TABLE_NAME = 'zones_techniciens_perimetre' THEN
    v_zone := (n->>'zone_id')::uuid;
    v_details := jsonb_build_object('element_type', n->>'element_type', 'element_cle', n->>'element_cle', 'element_nom', n->>'element_nom');
    IF TG_OP = 'INSERT' THEN
      v_type := 'element_ajoute';
    ELSIF o->>'fin' IS NULL AND n->>'fin' IS NOT NULL THEN
      v_type := 'element_retire';
    ELSIF o->>'fin' IS NOT NULL AND n->>'fin' IS NULL THEN
      v_type := 'element_ajoute'; -- remis en place (enregistrement annulé)
    END IF;
  ELSIF TG_TABLE_NAME = 'zones_techniciens_affectations' THEN
    v_zone := (n->>'zone_id')::uuid;
    v_details := jsonb_build_object('technicien_id', n->>'technicien_id', 'technicien_nom', n->>'technicien_nom', 'role', n->>'role',
      'debut', n->'debut', 'fin', n->'fin', 'motif', n->>'motif');
    IF TG_OP = 'INSERT' THEN
      v_type := 'technicien_affecte';
    ELSIF (n->>'annulee')::boolean AND NOT (o->>'annulee')::boolean THEN
      v_type := 'affectation_annulee';
    ELSIF n->'debut' IS DISTINCT FROM o->'debut' OR n->'fin' IS DISTINCT FROM o->'fin' THEN
      v_type := 'affectation_modifiee';
      v_details := v_details || jsonb_build_object('avant', jsonb_build_object('debut', o->'debut', 'fin', o->'fin'));
    END IF;
  ELSIF TG_TABLE_NAME = 'zones_techniciens_rappels' THEN
    v_zone := (n->>'zone_id')::uuid;
    v_type := 'rappel_envoye';
    v_details := jsonb_build_object('technicien_id', n->>'technicien_id', 'technicien_nom', n->>'technicien_nom',
      'action_type', n->>'action_type', 'action_libelle', n->>'action_libelle', 'message_id', n->'message_id', 'rappel_id', n->>'id');
  END IF;

  IF v_type IS NOT NULL THEN
    INSERT INTO public.zones_techniciens_evenements (zone_id, type, details, acteur_nom)
    VALUES (v_zone, v_type, v_details, n->>'maj_par_nom');
  END IF;
  RETURN NULL;
END
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['zones_techniciens', 'zones_techniciens_perimetre', 'zones_techniciens_affectations', 'zones_techniciens_rappels'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS zz_journal ON public.%I', t);
    EXECUTE format('CREATE TRIGGER zz_journal AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.zones_techniciens_journal()', t);
  END LOOP;
END $$;

-- ── 5. Tickets : zone et technicien responsable à la création ───────────────
-- Responsable à un instant : le remplaçant en période, sinon le titulaire en période.
CREATE OR REPLACE FUNCTION public.zones_techniciens_responsable(p_zone UUID, p_at TIMESTAMPTZ DEFAULT now())
RETURNS TABLE (technicien_id TEXT, technicien_nom TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT a.technicien_id, a.technicien_nom
  FROM public.zones_techniciens_affectations a
  WHERE a.zone_id = p_zone AND NOT a.annulee AND a.debut <= p_at AND (a.fin IS NULL OR a.fin > p_at)
  ORDER BY (a.role = 'remplacant') DESC, a.debut DESC
  LIMIT 1
$$;
GRANT EXECUTE ON FUNCTION public.zones_techniciens_responsable(UUID, TIMESTAMPTZ) TO authenticated;

DO $$
BEGIN
  IF to_regclass('public.tickets_incidents') IS NULL THEN
    RAISE NOTICE 'Table tickets_incidents absente : routage des tickets non installé (relancer après add_tickets_incidents.sql).';
    RETURN;
  END IF;
  ALTER TABLE public.tickets_incidents ADD COLUMN IF NOT EXISTS zone_id UUID;
  ALTER TABLE public.tickets_incidents ADD COLUMN IF NOT EXISTS zone_nom TEXT;
  CREATE INDEX IF NOT EXISTS tickets_incidents_zone_idx ON public.tickets_incidents (zone_id);
  -- Colonne ajoutée par add_tickets_intervention_link.sql : la fonction ci-dessous la lit.
  ALTER TABLE public.tickets_incidents ADD COLUMN IF NOT EXISTS terminal_kind TEXT;
END $$;

-- Rien n'est fait tant que la fonctionnalité « zones-techniciens » n'est pas activée (Profil et
-- Fonctionnalité) : elle est désactivée par défaut, comme dans l'application.
CREATE OR REPLACE FUNCTION public.zones_techniciens_router_ticket()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_zone UUID;
  v_zone_nom TEXT;
  v_tech RECORD;
BEGIN
  IF NEW.zone_id IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM public.app_settings s
    WHERE s.key = 'functionalites_espaces' AND s.value::jsonb ->> 'zones-techniciens' = 'true'
  ) THEN
    RETURN NEW;
  END IF;

  -- Terminal Mobi : zone du point de vente s'il y est listé.
  IF NEW.terminal_kind = 'mobi' AND nullif(btrim(coalesce(NEW.terminal_reference, '')), '') IS NOT NULL
     AND to_regclass('public.points_vente_mobi') IS NOT NULL THEN
    SELECT p.zone_id INTO v_zone
    FROM public.zones_techniciens_perimetre p
    JOIN public.points_vente_mobi m ON btrim(m."codePointVente") = p.element_cle AND m.statut = 'Actif'
    WHERE p.element_type = 'point_vente_mobi' AND p.fin IS NULL AND btrim(m."terminalReference") = btrim(NEW.terminal_reference)
    LIMIT 1;
  END IF;

  -- Sinon : zone de l'agence (par son codePDV).
  IF v_zone IS NULL AND nullif(btrim(coalesce(NEW.agence_nom, '')), '') IS NOT NULL THEN
    SELECT p.zone_id INTO v_zone
    FROM public.zones_techniciens_perimetre p
    JOIN public.agences a ON btrim(a."codePDV"::text) = p.element_cle AND coalesce(a.is_current, true)
    WHERE p.element_type = 'agence' AND p.fin IS NULL AND lower(btrim(a.nom)) = lower(btrim(NEW.agence_nom))
    LIMIT 1;
  END IF;

  IF v_zone IS NULL THEN RETURN NEW; END IF;
  SELECT z.nom INTO v_zone_nom FROM public.zones_techniciens z WHERE z.id = v_zone AND z.statut = 'active';
  IF v_zone_nom IS NULL THEN RETURN NEW; END IF;

  NEW.zone_id := v_zone;
  NEW.zone_nom := v_zone_nom;
  IF nullif(btrim(coalesce(NEW.assigne_a_id, '')), '') IS NULL THEN
    SELECT * INTO v_tech FROM public.zones_techniciens_responsable(v_zone, now());
    IF v_tech.technicien_id IS NOT NULL THEN
      NEW.assigne_a_id := v_tech.technicien_id;
      NEW.assigne_a_nom := v_tech.technicien_nom;
    END IF;
  END IF;
  RETURN NEW;
END
$$;

DO $$
BEGIN
  IF to_regclass('public.tickets_incidents') IS NULL THEN RETURN; END IF;
  DROP TRIGGER IF EXISTS ab_zones_techniciens_router ON public.tickets_incidents;
  CREATE TRIGGER ab_zones_techniciens_router BEFORE INSERT ON public.tickets_incidents
    FOR EACH ROW EXECUTE FUNCTION public.zones_techniciens_router_ticket();
END $$;

-- ── 6. Sécurité (additive au lot A) ─────────────────────────────────────────
DO $migration$
BEGIN
  IF to_regnamespace('app_security') IS NULL THEN
    RAISE NOTICE 'Lot A absent : zones techniciens créées SANS contrôle des écritures. Installer 202611261200_securite_lot_a.sql puis relancer cette migration.';
    RETURN;
  END IF;

  -- Menu « Zones techniciens » (groupe Suivi et maintenance Terminaux) : même calcul que le lot A
  -- (src/lib/exploitationProfiles.js), avec ce menu dans le premier groupe de droits. Un profil
  -- sans droit enregistré sur ce menu reprend le plus haut droit des autres menus du groupe.
  -- Recopie exacte de la fonction du lot A (qui contient aussi ce menu : relancer le lot A ne le
  -- retire pas).
  EXECUTE $fn$
  CREATE OR REPLACE FUNCTION app_security.exploitation_level(p_permissions JSONB, p_menu TEXT)
  RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$
    WITH groups(paths) AS (VALUES
      (ARRAY['centre-operationnel', 'chiffres-daffaires', 'points-vente-mobi', 'maintenance-terminaux', 'zones-techniciens', 'suivi-pointage', 'controle-presence', 'autorisation-paiement-gain', 'etat-planning-general', 'rapports', 'tickets', 'activites-et-audit', 'notifications-exploitation']),
      (ARRAY['guichetieres', 'techniciens', 'chefs-agence', 'chefs-secteur', 'validation-paiement-gain', 'direction-generale', 'absences']),
      (ARRAY['regions', 'secteurs', 'agences', 'terminaux-mobi', 'referentiel-parametres']),
      (ARRAY['profils-exploitation', 'parametres'])
    ), legacy(menu, paths) AS (VALUES
      ('chiffres-daffaires', ARRAY['ccope', 'ccopeglob']),
      ('suivi-pointage', ARRAY['statistiques'])
    ), old_levels AS (
      SELECT p_permissions->>x AS l FROM legacy, unnest(legacy.paths) x WHERE legacy.menu = p_menu AND p_permissions ? x
    ), siblings AS (
      SELECT p_permissions->>x AS l FROM groups, unnest(groups.paths) x
      WHERE p_menu = ANY (groups.paths) AND x <> p_menu AND p_permissions ? x
    )
    SELECT CASE
      WHEN p_permissions IS NULL THEN 'none'
      WHEN p_permissions ? p_menu THEN CASE WHEN p_permissions->>p_menu IN ('read', 'write') THEN p_permissions->>p_menu ELSE 'none' END
      WHEN EXISTS (SELECT 1 FROM old_levels) THEN CASE WHEN EXISTS (SELECT 1 FROM old_levels WHERE l = 'write') THEN 'write' ELSE 'read' END
      WHEN EXISTS (SELECT 1 FROM siblings WHERE l = 'write') THEN 'write'
      WHEN EXISTS (SELECT 1 FROM siblings WHERE l = 'read') THEN 'read'
      ELSE 'none'
    END
  $$;
  $fn$;

  -- Règle : NULL (autorisé) ou raison du refus. Zones, périmètre, affectations et rappels :
  -- Exploitation en écriture sur Zones techniciens. Un rappel ne se modifie pas.
  EXECUTE $fn$
  CREATE OR REPLACE FUNCTION app_security.rule_zone(p_table TEXT, p_op TEXT)
  RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
  BEGIN
    IF NOT app_security.can_write('zones-techniciens') THEN
      RETURN 'écriture requise sur zones-techniciens';
    END IF;
    IF p_table = 'zones_techniciens_rappels' AND p_op = 'UPDATE' THEN
      RETURN 'un rappel envoyé ne se modifie pas';
    END IF;
    RETURN NULL;
  END
  $$;
  $fn$;

  -- Même squelette que les gardes du lot A (appelant, mode, journal des refus).
  EXECUTE $fn$
  CREATE OR REPLACE FUNCTION app_security.guard_zones()
  RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' -- droits de l'appelant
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
        v_reason := app_security.rule_zone(TG_TABLE_NAME, TG_OP);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_reason := 'erreur interne de la garde : ' || SQLERRM; -- en observation, l'action passe
    END;
    IF v_reason IS NOT NULL THEN
      IF app_security.enforcing() THEN
        RAISE EXCEPTION 'Action non autorisée : %', v_reason USING ERRCODE = '42501';
      END IF;
      PERFORM app_security.note(TG_TABLE_NAME, TG_OP, v_caller, v_reason, array_to_string(c, ', '), coalesce(n, o)->>'id');
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END
  $$;
  $fn$;

  GRANT EXECUTE ON FUNCTION app_security.rule_zone(TEXT, TEXT) TO PUBLIC;
  GRANT EXECUTE ON FUNCTION app_security.guard_zones() TO PUBLIC;
END
$migration$;

DO $$
DECLARE
  t TEXT;
BEGIN
  IF to_regnamespace('app_security') IS NULL THEN RETURN; END IF;
  FOREACH t IN ARRAY ARRAY['zones_techniciens', 'zones_techniciens_perimetre', 'zones_techniciens_affectations', 'zones_techniciens_rappels'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS aa_app_security_zones ON public.%I', t);
    EXECUTE format('CREATE TRIGGER aa_app_security_zones BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_security.guard_zones()', t);
  END LOOP;
END $$;

-- ── 7. Temps réel (écrans de suivi) ─────────────────────────────────────────
-- Tables écrites rarement (par l'Exploitation) : elles peuvent être écoutées.
DO $$
DECLARE
  t TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publication supabase_realtime absente : les écrans de zones reliront les données chaque minute.';
    RETURN;
  END IF;
  FOREACH t IN ARRAY ARRAY['zones_techniciens', 'zones_techniciens_perimetre', 'zones_techniciens_affectations', 'zones_techniciens_rappels'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

SELECT 'Zones techniciens installées' || CASE WHEN to_regnamespace('app_security') IS NULL
  THEN ' (sans contrôle des écritures : lot A absent)' ELSE ', écritures contrôlées par le lot A' END AS resultat;
