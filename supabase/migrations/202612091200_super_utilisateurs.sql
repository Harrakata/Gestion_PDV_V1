-- ============================================================
-- Super utilisateurs (Espace Exploitation → Fonctionnalités → Super utilisateurs).
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh). Migration idempotente.
-- Voir docs/SUPER-UTILISATEURS.md.
-- ============================================================
--  Un super utilisateur est un profil Exploitation (profils_exploitation.super_utilisateur) :
--   - accès total : ses droits sont toujours « écriture » partout (imposé par la base) ;
--   - invisible des autres : seuls les super utilisateurs lisent les fiches des super utilisateurs ;
--   - protégé : seul un super utilisateur nomme, modifie, retire ou supprime un super utilisateur ;
--   - il fixe le plafond des droits que le client peut accorder à ses propres utilisateurs
--     (app_settings/droits_accordables : { plafond: { "<menu ou menu.section>": "none" | "read" } }) ;
--     un utilisateur du client ne peut pas enregistrer un profil au-delà de ce plafond.
--  L'éditeur SQL et les fonctions serveur (service_role) ne sont pas contrôlés ici : la fonction
--  admin-manage-user applique la même règle aux comptes (redéployer admin-manage-user).
--
--  Premier super utilisateur : tant qu'il n'en existe aucun, un profil Exploitation en écriture sur
--  « Utilisateurs et Fonctionnalités » le nomme depuis Fonctionnalités → Super utilisateurs (lui-même
--  compris). Ensuite, seuls les super utilisateurs en nomment d'autres. Aussi possible dans l'éditeur SQL :
--    update public.profils_exploitation set super_utilisateur = true where lower(email) = lower('<e-mail>');
-- ============================================================

ALTER TABLE public.profils_exploitation ADD COLUMN IF NOT EXISTS super_utilisateur BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_profils_exploitation_super ON public.profils_exploitation (super_utilisateur) WHERE super_utilisateur;

-- ── 1. Qui appelle ? ────────────────────────────────────────────────────────
-- Les fonctions lisent la table avec les droits du propriétaire (pas de boucle avec la règle de lecture).
CREATE OR REPLACE FUNCTION public.est_super_utilisateur()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profils_exploitation p
    WHERE p.auth_user_id::text = auth.uid()::text AND p.super_utilisateur AND p.statut = 'Actif'
  )
$$;

-- Mise en service de l'espace Exploitation : aucun profil n'est encore lié à un compte. Remplace le
-- comptage fait par l'application, qui ne voit plus les super utilisateurs.
CREATE OR REPLACE FUNCTION public.exploitation_mise_en_service()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.profils_exploitation WHERE auth_user_id IS NOT NULL)
$$;

-- Existe-t-il déjà un super utilisateur actif ? (Les autres ne voient pas leurs fiches.)
CREATE OR REPLACE FUNCTION public.super_utilisateurs_existent()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profils_exploitation WHERE super_utilisateur AND statut = 'Actif')
$$;

-- Nomination du premier super utilisateur : aucun n'existe, et l'appelant gère les profils
-- Exploitation (écriture sur profils-exploitation selon le lot A, s'il est installé).
CREATE OR REPLACE FUNCTION public.premier_super_possible()
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_ok BOOLEAN := true;
BEGIN
  IF auth.uid() IS NULL OR public.super_utilisateurs_existent() THEN RETURN false; END IF;
  IF to_regprocedure('app_security.can_write(text[])') IS NOT NULL THEN
    EXECUTE 'SELECT app_security.can_write(VARIADIC ARRAY[''profils-exploitation''])' INTO v_ok;
  END IF;
  RETURN coalesce(v_ok, false);
END
$$;

-- Droits complets d'un super utilisateur (menus de EXPLOITATION_MENU_PERMISSIONS, src/lib/exploitationProfiles.js).
CREATE OR REPLACE FUNCTION public.droits_super_utilisateur()
RETURNS JSONB LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT '{"tableau-de-bord":"write","centre-operationnel":"write","guichetieres":"write","techniciens":"write","maintenance-terminaux":"write","zones-techniciens":"write","campagnes":"write","suivi-pointage":"write","controle-presence":"write","points-vente-mobi":"write","regions":"write","secteurs":"write","chefs-secteur":"write","validation-paiement-gain":"write","direction-generale":"write","autorisation-paiement-gain":"write","referentiel-parametres":"write","chefs-agence":"write","agences":"write","etat-planning-general":"write","activites-et-audit":"write","parametres":"write","profils-exploitation":"write","chiffres-daffaires":"write","notifications-exploitation":"write","rapports":"write","absences":"write","tickets":"write","sante-synchro":"write","performance":"write"}'::jsonb
$$;

-- ── 2. Plafond des droits accordables ───────────────────────────────────────
-- Première clé du plafond dépassée par ces droits, ou NULL. Niveau effectif d'une clé : sa valeur,
-- sinon celle de son menu (règle des groupes du lot A quand elle est installée).
CREATE OR REPLACE FUNCTION public.droits_hors_plafond(p_permissions JSONB)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_plafond JSONB;
  v_entry RECORD;
  v_menu TEXT;
  v_level TEXT;
  v_rank JSONB := '{"none":0,"read":1,"write":2}';
  v_with_groups BOOLEAN := to_regprocedure('app_security.exploitation_level(jsonb,text)') IS NOT NULL;
BEGIN
  SELECT value->'plafond' INTO v_plafond FROM public.app_settings WHERE key = 'droits_accordables' ORDER BY id DESC LIMIT 1;
  IF v_plafond IS NULL OR jsonb_typeof(v_plafond) <> 'object' THEN RETURN NULL; END IF;
  FOR v_entry IN SELECT key, value #>> '{}' AS max FROM jsonb_each(v_plafond) LOOP
    CONTINUE WHEN NOT (v_rank ? v_entry.max);
    v_menu := split_part(v_entry.key, '.', 1);
    IF v_with_groups THEN
      EXECUTE 'SELECT app_security.exploitation_level($1, $2)' INTO v_level USING coalesce(p_permissions, '{}'::jsonb), v_menu;
    ELSE
      v_level := coalesce(p_permissions->>v_menu, 'none');
    END IF;
    IF v_entry.key <> v_menu AND p_permissions ? v_entry.key THEN v_level := p_permissions->>v_entry.key; END IF;
    IF (v_rank->>coalesce(v_level, 'none'))::INT > (v_rank->>v_entry.max)::INT THEN RETURN v_entry.key; END IF;
  END LOOP;
  RETURN NULL;
END
$$;

-- ── 3. Garde des écritures (toujours appliquée) ─────────────────────────────
-- Fiches Exploitation.
CREATE OR REPLACE FUNCTION public.garde_super_utilisateurs()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' -- droits de l'appelant ; les fonctions ci-dessus lisent la table
AS $$
DECLARE
  v_key TEXT;
BEGIN
  -- Les fiches d'un super utilisateur portent toujours tous les droits.
  IF TG_OP <> 'DELETE' AND NEW.super_utilisateur THEN
    NEW.permissions := coalesce(NEW.permissions, '{}'::jsonb) || public.droits_super_utilisateur();
  END IF;
  -- Éditeur SQL, fonctions serveur, ou super utilisateur : rien à contrôler ici.
  IF auth.uid() IS NULL OR public.est_super_utilisateur() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  -- Première connexion d'un super utilisateur : rattachement de sa fiche (même e-mail), rien d'autre.
  IF TG_OP = 'UPDATE' AND OLD.super_utilisateur AND NEW.super_utilisateur AND OLD.auth_user_id IS NULL
     AND NEW.auth_user_id::text = auth.uid()::text
     AND lower(btrim(OLD.email)) = lower(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'email')
     AND (to_jsonb(NEW) - ARRAY['auth_user_id', 'permissions', 'updated_at']) = (to_jsonb(OLD) - ARRAY['auth_user_id', 'permissions', 'updated_at']) THEN
    RETURN NEW;
  END IF;
  -- Premier super utilisateur : nommé (sans autre changement) tant qu'il n'en existe aucun.
  IF TG_OP = 'UPDATE' AND NOT OLD.super_utilisateur AND NEW.super_utilisateur AND public.premier_super_possible()
     AND (to_jsonb(NEW) - ARRAY['super_utilisateur', 'permissions', 'updated_at']) = (to_jsonb(OLD) - ARRAY['super_utilisateur', 'permissions', 'updated_at']) THEN
    RETURN NEW;
  END IF;
  IF (TG_OP <> 'INSERT' AND OLD.super_utilisateur) OR (TG_OP <> 'DELETE' AND NEW.super_utilisateur) THEN
    RAISE EXCEPTION 'Action non autorisée : fiche réservée aux super utilisateurs' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.permissions IS DISTINCT FROM OLD.permissions) THEN
    v_key := public.droits_hors_plafond(NEW.permissions);
    IF v_key IS NOT NULL THEN
      RAISE EXCEPTION 'Action non autorisée : droit « % » au-delà du plafond fixé par les super utilisateurs', v_key USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;

-- Réglages : le plafond des droits ne s'écrit que par un super utilisateur.
CREATE OR REPLACE FUNCTION public.garde_plafond_droits()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_key TEXT := CASE WHEN TG_OP = 'DELETE' THEN OLD.key ELSE NEW.key END;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.key = 'droits_accordables' THEN v_key := OLD.key; END IF;
  IF v_key = 'droits_accordables' AND auth.uid() IS NOT NULL AND NOT public.est_super_utilisateur() THEN
    RAISE EXCEPTION 'Action non autorisée : plafond des droits réservé aux super utilisateurs' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS ac_super_utilisateurs ON public.profils_exploitation;
CREATE TRIGGER ac_super_utilisateurs BEFORE INSERT OR UPDATE OR DELETE ON public.profils_exploitation
  FOR EACH ROW EXECUTE FUNCTION public.garde_super_utilisateurs();
DROP TRIGGER IF EXISTS ac_super_utilisateurs ON public.app_settings;
CREATE TRIGGER ac_super_utilisateurs BEFORE INSERT OR UPDATE OR DELETE ON public.app_settings
  FOR EACH ROW EXECUTE FUNCTION public.garde_plafond_droits();

-- ── 4. Lecture : fiches des super utilisateurs visibles par eux seuls ───────
-- Règle restrictive, ajoutée aux règles existantes (qui restent juges du reste). Exception : la
-- première connexion d'un super utilisateur, qui rattache sa fiche à son compte (même e-mail).
DROP POLICY IF EXISTS "Super utilisateurs reserves" ON public.profils_exploitation;
CREATE POLICY "Super utilisateurs reserves" ON public.profils_exploitation AS RESTRICTIVE FOR ALL
  USING (
    NOT super_utilisateur
    OR public.est_super_utilisateur()
    OR ((auth_user_id IS NULL OR auth_user_id::text = auth.uid()::text)
        AND lower(btrim(email)) = lower(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'email'))
  )
  WITH CHECK (
    NOT super_utilisateur
    OR public.est_super_utilisateur()
    OR public.premier_super_possible()
    OR (auth_user_id::text = auth.uid()::text AND lower(btrim(email)) = lower(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'email'))
  );

GRANT EXECUTE ON FUNCTION public.est_super_utilisateur() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.exploitation_mise_en_service() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.super_utilisateurs_existent() TO authenticated;
GRANT EXECUTE ON FUNCTION public.premier_super_possible() TO authenticated;
GRANT EXECUTE ON FUNCTION public.droits_hors_plafond(JSONB) TO authenticated;

SELECT 'Super utilisateurs installés' AS resultat;
