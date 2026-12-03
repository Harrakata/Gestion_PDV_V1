-- ============================================================================
-- Vérification GPS sur site des interventions MOBI
-- À exécuter après 202612011200_mobi_maintenance.sql (relançable).
-- ============================================================================
--  * mobi_interventions : position capturée, distance à l'agence du point de vente, dans le rayon ou
--    non, justification hors rayon (mêmes colonnes que interventions_maintenance, cf. add_geolocation.sql).
--  * mobi_enregistrer_intervention : identique à 202612011200, accepte en plus latitude, longitude,
--    geo_distance_m, geo_verified, geo_justification (facultatifs). La validation à distance
--    (202612051200) transmet la charge utile telle quelle : la position suit l'intervention validée.
--  * Activation : Profil et Fonctionnalité → Vérification GPS sur site → GPS · Terminaux MOBI.
-- ============================================================================

ALTER TABLE public.mobi_interventions ADD COLUMN IF NOT EXISTS latitude          double precision;
ALTER TABLE public.mobi_interventions ADD COLUMN IF NOT EXISTS longitude         double precision;
ALTER TABLE public.mobi_interventions ADD COLUMN IF NOT EXISTS geo_distance_m    double precision;  -- distance à l'agence (mètres)
ALTER TABLE public.mobi_interventions ADD COLUMN IF NOT EXISTS geo_verified      boolean;           -- true si dans le rayon
ALTER TABLE public.mobi_interventions ADD COLUMN IF NOT EXISTS geo_justification text;              -- justification si hors rayon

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
    technicien_id, technicien_nom, signataire_role, signataire_nom, signature, signature_technicien, planning_id,
    latitude, longitude, geo_distance_m, geo_verified, geo_justification)
  VALUES (v_type, v_pdv."pointVenteUid", v_pdv."codePointVente", v_pdv."agenceNom", v_pdv."agenceCodePDV", v_pdv.region,
    v_pdv."terminalReference", v_code, v_panne, nullif(btrim(coalesce(p->>'commentaire', '')), ''), v_remplacer,
    CASE WHEN v_remplacer THEN v_new.reference END,
    nullif(p->>'technicien_id', ''), nullif(p->>'technicien_nom', ''), p->>'signataire_role', btrim(coalesce(p->>'signataire_nom', '')), p->>'signature',
    p->>'signature_technicien', v_planning_id,
    nullif(p->>'latitude', '')::double precision, nullif(p->>'longitude', '')::double precision,
    nullif(p->>'geo_distance_m', '')::double precision, nullif(p->>'geo_verified', '')::boolean,
    nullif(btrim(coalesce(p->>'geo_justification', '')), ''))
  RETURNING id INTO v_id;

  IF v_planning_id IS NOT NULL THEN
    UPDATE public.mobi_planning SET statut = 'realisee', intervention_id = v_id, realisee_le = now() WHERE id = v_planning_id;
  END IF;

  RETURN jsonb_build_object('id', v_id, 'point_vente_id', coalesce(v_point_id, v_pdv.id),
    'ancien_terminal', v_pdv."terminalReference", 'nouveau_terminal', CASE WHEN v_remplacer THEN v_new.reference END);
END
$$;
GRANT EXECUTE ON FUNCTION public.mobi_enregistrer_intervention(JSONB) TO authenticated;

SELECT 'Vérification GPS MOBI installée' AS resultat;
