-- ============================================================
-- Sécurité — sections de Paramètres et de Profil et Fonctionnalité
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), APRÈS 202611261200_securite_lot_a.sql
-- ============================================================
--  Voir docs/SECURITE-LOT-A.md, section « Sections d'onglet ».
--
--  Un profil Exploitation peut être en Lecture (ou Aucun accès) sur une section d'un onglet tout
--  en ayant l'écriture sur l'onglet. L'application masque alors les enregistrements ; cette
--  migration fait appliquer la même règle par la base :
--
--  Paramètres (menu parametres)
--    pointage         general
--    formules         salaire_guichetiere_config, prelevements_config, custom_salary_formulas*,
--                     table salaire_config_historique
--    powerbi          powerbi_ccope_url
--    langue           app_language
--    ressources       resource_mode, activity_retention
--    cloture-caisse   cloture_caisse
--    sms              sms_parieur (Notification SMS, ajouté par 202612081200)
--    theme            theme_colors
--    mobile           mobile_customization
--    * aussi modifiable par l'Exploitation en écriture sur État comptable, comme avant.
--
--  Profil et Fonctionnalité (menu profils-exploitation)
--    profils          profils_espaces_utilisateurs, table profils_exploitation**
--    modeles          profils_espaces_templates, table profil_utilisateur_templates
--    identite         client_branding
--    structure        org_structure
--    fonctionnalites  functionalites_espaces, functionalites_espaces_onglets
--    ** chacun garde ses coordonnées et sa photo, et le rattachement de première connexion,
--       comme le prévoit le lot A.
--
--  Les comptes de connexion (fonction admin-manage-user) appliquent la même règle pour la section
--  profils : redéployer cette fonction.
--
--  Additive : un déclencheur « ab_app_security_sections » s'ajoute à la garde du lot A
--  (« aa_app_security »), qui reste seule juge des autres règles. Aucune fonction du lot A n'est
--  remplacée : relancer le lot A n'annule pas ce contrôle. Même mode observe / enforce que le lot A.
--  Migration idempotente.
-- ============================================================

DO $migration$
BEGIN
  IF to_regnamespace('app_security') IS NULL THEN
    RAISE NOTICE 'Lot A absent : rien n''est installé. Installer 202611261200_securite_lot_a.sql puis relancer cette migration.';
    RETURN;
  END IF;

  -- Section (« menu.section ») d'une écriture ; NULL : hors sections.
  EXECUTE $fn$
  CREATE OR REPLACE FUNCTION app_security.section_of(p_table TEXT, p_key TEXT)
  RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$
    SELECT CASE p_table
      WHEN 'salaire_config_historique' THEN 'parametres.formules'
      WHEN 'profils_exploitation' THEN 'profils-exploitation.profils'
      WHEN 'profil_utilisateur_templates' THEN 'profils-exploitation.modeles'
      WHEN 'app_settings' THEN CASE
        WHEN p_key = 'general' THEN 'parametres.pointage'
        WHEN p_key IN ('salaire_guichetiere_config', 'prelevements_config', 'custom_salary_formulas') THEN 'parametres.formules'
        WHEN p_key = 'powerbi_ccope_url' THEN 'parametres.powerbi'
        WHEN p_key = 'app_language' THEN 'parametres.langue'
        WHEN p_key IN ('resource_mode', 'activity_retention') THEN 'parametres.ressources'
        WHEN p_key = 'cloture_caisse' THEN 'parametres.cloture-caisse'
        WHEN p_key = 'sms_parieur' THEN 'parametres.sms'
        WHEN p_key = 'theme_colors' THEN 'parametres.theme'
        WHEN p_key = 'mobile_customization' THEN 'parametres.mobile'
        WHEN p_key = 'profils_espaces_utilisateurs' THEN 'profils-exploitation.profils'
        WHEN p_key = 'profils_espaces_templates' THEN 'profils-exploitation.modeles'
        WHEN p_key = 'client_branding' THEN 'profils-exploitation.identite'
        WHEN p_key = 'org_structure' THEN 'profils-exploitation.structure'
        WHEN p_key IN ('functionalites_espaces', 'functionalites_espaces_onglets') THEN 'profils-exploitation.fonctionnalites'
      END
    END
  $$;
  $fn$;

  -- Écriture sur une section : le même profil actif doit avoir l'écriture sur le menu ET sur la
  -- section (une section jamais réglée vaut Écriture, comme dans l'application). Mise en service :
  -- tant qu'aucun profil n'est lié à un compte, tout compte connecté a les droits (comme can_write).
  EXECUTE $fn$
  CREATE OR REPLACE FUNCTION app_security.can_write_section(p_menu TEXT, p_section TEXT)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
    SELECT app_security.uid() IS NOT NULL AND (
      EXISTS (
        SELECT 1 FROM public.profils_exploitation p
        WHERE p.auth_user_id::text = app_security.uid() AND p.statut = 'Actif'
          AND app_security.exploitation_level(p.permissions::jsonb, p_menu) = 'write'
          AND (NOT (p.permissions::jsonb ? (p_menu || '.' || p_section))
               OR p.permissions::jsonb ->> (p_menu || '.' || p_section) = 'write')
      )
      OR NOT EXISTS (SELECT 1 FROM public.profils_exploitation WHERE auth_user_id IS NOT NULL)
    )
  $$;
  $fn$;

  -- Règle : NULL (autorisé) ou raison du refus. Elle ne s'applique qu'à qui tient son droit de
  -- l'onglet : les autres cas (sans droit, sa propre fiche…) restent jugés par le lot A.
  EXECUTE $fn$
  CREATE OR REPLACE FUNCTION app_security.rule_section(p_table TEXT, p_op TEXT, o JSONB, n JSONB, c TEXT[])
  RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
  DECLARE
    v_key TEXT := coalesce(n->>'key', o->>'key');
    v_target TEXT := app_security.section_of(p_table, v_key);
    v_menu TEXT := split_part(v_target, '.', 1);
    v_section TEXT := split_part(v_target, '.', 2);
  BEGIN
    IF v_target IS NULL OR NOT app_security.can_write(v_menu) THEN RETURN NULL; END IF;
    IF p_table = 'profils_exploitation' AND p_op = 'UPDATE' THEN
      -- Sa propre fiche (coordonnées, photo) et le rattachement de première connexion.
      IF app_security.is_me(o->>'auth_user_id', o->>'email') AND c <@ ARRAY['nom', 'prenom', 'telephone', 'photo_url'] THEN RETURN NULL; END IF;
      IF c = ARRAY['auth_user_id'] AND n->>'auth_user_id' = app_security.uid() THEN RETURN NULL; END IF;
    END IF;
    IF app_security.can_write_section(v_menu, v_section) THEN RETURN NULL; END IF;
    IF v_key = 'custom_salary_formulas' AND app_security.can_write('chiffres-daffaires') THEN RETURN NULL; END IF;
    RETURN coalesce(v_key, p_table) || ' : section ' || v_section || ' de ' || v_menu || ' non modifiable par ce profil';
  END
  $$;
  $fn$;

  -- Garde des sections : même squelette que la garde du lot A (appelant, mode, journal des refus).
  EXECUTE $fn$
  CREATE OR REPLACE FUNCTION app_security.guard_sections()
  RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' -- droits de l'appelant
  AS $$
  DECLARE
    v_caller TEXT := app_security.caller(current_user);
    o JSONB := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
    n JSONB := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
    c TEXT[] := CASE WHEN TG_OP = 'UPDATE' THEN app_security.changed(to_jsonb(OLD), to_jsonb(NEW)) ELSE '{}' END;
    v_reason TEXT;
  BEGIN
    -- Éditeur SQL, Edge Functions, mise à jour sans changement, ou sans connexion (refusé par la
    -- garde du lot A) : rien à contrôler ici.
    IF v_caller IN ('service_role', 'direct', 'anon') OR app_security.uid() IS NULL OR (TG_OP = 'UPDATE' AND c = '{}') THEN
      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END IF;
    BEGIN
      v_reason := app_security.rule_section(TG_TABLE_NAME, TG_OP, o, n, c);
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

  GRANT EXECUTE ON FUNCTION app_security.section_of(TEXT, TEXT) TO PUBLIC;
  GRANT EXECUTE ON FUNCTION app_security.can_write_section(TEXT, TEXT) TO PUBLIC;
  GRANT EXECUTE ON FUNCTION app_security.rule_section(TEXT, TEXT, JSONB, JSONB, TEXT[]) TO PUBLIC;
  GRANT EXECUTE ON FUNCTION app_security.guard_sections() TO PUBLIC;
END
$migration$;

-- Installation sur les tables présentes (après la garde du lot A : ordre alphabétique).
DO $$
DECLARE
  t TEXT;
BEGIN
  IF to_regnamespace('app_security') IS NULL THEN RETURN; END IF;
  FOREACH t IN ARRAY ARRAY['app_settings', 'salaire_config_historique', 'profils_exploitation', 'profil_utilisateur_templates'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE 'Table % absente : ignorée.', t;
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS ab_app_security_sections ON public.%I', t);
    EXECUTE format('CREATE TRIGGER ab_app_security_sections BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_security.guard_sections()', t);
  END LOOP;
END
$$;

SELECT CASE WHEN to_regnamespace('app_security') IS NULL
  THEN 'Sections d''onglet : rien installé (lot A absent)'
  ELSE 'Sections de Paramètres et de Profil et Fonctionnalité contrôlées par le lot A (même mode)' END AS resultat;
