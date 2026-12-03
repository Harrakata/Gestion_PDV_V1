-- ============================================================
-- Paramètres → Notification SMS : SMS envoyés au parieur (paiement de gain), étape par étape.
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), après 202611291200_securite_sections.sql.
-- Migration idempotente. Voir supabase/functions/notify-parieur-sms/README.md.
-- ============================================================
--  Le réglage app_settings/sms_parieur ({ etapes: { <étape>: { actif, message } } }) est écrit par
--  l'Exploitation en écriture sur Paramètres (règle du lot A, inchangée). Cette migration le
--  rattache à la section « sms » de Paramètres : un profil en Lecture sur cette section ne peut
--  pas le modifier. Seule la fonction app_security.section_of est remplacée (même contenu + 1 ligne).
--  Sans les sections (202611291200 absente) : rien à faire.
-- ============================================================

DO $migration$
BEGIN
  IF to_regprocedure('app_security.section_of(text, text)') IS NULL THEN
    RAISE NOTICE 'Sections de sécurité absentes (202611291200) : rien à faire.';
    RETURN;
  END IF;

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
END
$migration$;

SELECT 'Notification SMS : section de Paramètres contrôlée par la base' AS resultat;
