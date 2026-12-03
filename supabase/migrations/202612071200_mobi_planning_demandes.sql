-- ============================================================
-- Demandes de modification du planning MOBI (comme le planning 20XX).
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), après 202612011200_mobi_maintenance.sql.
-- Migration idempotente. Voir docs/SPEC-MAINTENANCE-MOBI.md.
-- ============================================================
--  - Le technicien demande, pour une intervention MOBI planifiée à venir, une indisponibilité ou un
--    changement de date (avec un motif).
--  - Le chef d'agence du point de vente la valide (transmise à l'Exploitation) ou la refuse.
--  - L'Exploitation la valide ou la refuse. Validée : l'intervention planifiée est annulée
--    (indisponibilité) ou déplacée à la date souhaitée (changement de date).
--  Le traitement passe par mobi_demande_traiter : la demande et le planning changent ensemble.
-- ============================================================

-- ── 1. Demandes ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.mobi_planning_demandes (
  id                            BIGSERIAL PRIMARY KEY,
  mobi_planning_id              BIGINT NOT NULL REFERENCES public.mobi_planning(id) ON DELETE CASCADE,
  point_vente_uid               TEXT,
  code_point_vente              TEXT,
  agence_nom                    TEXT,
  region                        TEXT,
  terminal_reference            TEXT,
  technicien_id                 TEXT NOT NULL CHECK (btrim(technicien_id) <> ''),
  technicien_matricule          TEXT,
  technicien_nom                TEXT,
  date_prevue                   DATE NOT NULL,
  creneau                       TEXT NOT NULL CHECK (creneau IN ('matin', 'apres_midi')),
  type_demande                  TEXT NOT NULL CHECK (type_demande IN ('indisponibilite', 'changement_date')),
  date_souhaitee                DATE,
  motif                         TEXT,
  statut                        TEXT NOT NULL DEFAULT 'En attente chef d''agence' CHECK (statut IN (
                                  'En attente chef d''agence', 'En attente exploitation', 'Approuvée',
                                  'Refusée par le chef d''agence', 'Refusée par l''exploitation', 'Annulée')),
  commentaire_chef              TEXT,
  commentaire_exploitation      TEXT,
  traitee_par_chef              TEXT,
  traitee_par_exploitation      TEXT,
  date_traitement_chef          TIMESTAMPTZ,
  date_traitement_exploitation  TIMESTAMPTZ,
  created_at                    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mobi_planning_demandes_date_check CHECK (type_demande <> 'changement_date' OR date_souhaitee IS NOT NULL)
);
-- Une seule demande en cours par intervention planifiée.
CREATE UNIQUE INDEX IF NOT EXISTS mobi_planning_demandes_en_cours_uniq ON public.mobi_planning_demandes (mobi_planning_id)
  WHERE statut IN ('En attente chef d''agence', 'En attente exploitation');
CREATE INDEX IF NOT EXISTS mobi_planning_demandes_technicien_idx ON public.mobi_planning_demandes (technicien_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mobi_planning_demandes_agence_idx ON public.mobi_planning_demandes (agence_nom);
CREATE INDEX IF NOT EXISTS mobi_planning_demandes_statut_idx ON public.mobi_planning_demandes (statut);

ALTER TABLE public.mobi_planning_demandes ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mobi_planning_demandes' AND policyname = 'Allow app access on mobi_planning_demandes') THEN
    CREATE POLICY "Allow app access on mobi_planning_demandes" ON public.mobi_planning_demandes
      FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');
  END IF;
END $$;

DROP TRIGGER IF EXISTS zz_touch ON public.mobi_planning_demandes;
CREATE TRIGGER zz_touch BEFORE UPDATE ON public.mobi_planning_demandes FOR EACH ROW EXECUTE FUNCTION public.mobi_codes_touch();

-- ── 2. Traiter une demande ──────────────────────────────────────────────────
-- p : { id, niveau: 'chef' | 'exploitation', approuver: bool, auteur? }
-- Chef : « En attente chef d'agence » → « En attente exploitation » ou refusée.
-- Exploitation : « En attente exploitation » → « Approuvée » (planning annulé ou déplacé) ou refusée.
-- Erreurs : 22023 (donnée invalide, déjà traitée, date prise), P0002 (introuvable).
CREATE OR REPLACE FUNCTION public.mobi_demande_traiter(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_demande   public.mobi_planning_demandes%ROWTYPE;
  v_planning  public.mobi_planning%ROWTYPE;
  v_niveau    TEXT := lower(btrim(coalesce(p->>'niveau', '')));
  v_approuver BOOLEAN := coalesce((p->>'approuver')::BOOLEAN, false);
  v_auteur    TEXT := nullif(btrim(coalesce(p->>'auteur', '')), '');
BEGIN
  IF v_niveau NOT IN ('chef', 'exploitation') THEN
    RAISE EXCEPTION 'Niveau de traitement inconnu.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_demande FROM public.mobi_planning_demandes WHERE id = (p->>'id')::BIGINT FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande introuvable.' USING ERRCODE = 'P0002';
  END IF;

  IF v_niveau = 'chef' THEN
    IF v_demande.statut <> 'En attente chef d''agence' THEN
      RAISE EXCEPTION 'Cette demande a déjà été traitée.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.mobi_planning_demandes SET
      statut = CASE WHEN v_approuver THEN 'En attente exploitation' ELSE 'Refusée par le chef d''agence' END,
      commentaire_chef = CASE
        WHEN NOT v_approuver THEN 'Demande refusée par le chef d''agence.'
        WHEN v_demande.type_demande = 'indisponibilite' THEN 'Demande transmise à l''Exploitation après validation du chef d''agence.'
        ELSE 'Changement de date transmis à l''Exploitation pour le ' || to_char(v_demande.date_souhaitee, 'DD/MM/YYYY') || '.'
      END,
      traitee_par_chef = coalesce(v_auteur, 'Chef d''agence'),
      date_traitement_chef = now()
    WHERE id = v_demande.id
    RETURNING * INTO v_demande;
    RETURN to_jsonb(v_demande);
  END IF;

  IF v_demande.statut <> 'En attente exploitation' THEN
    RAISE EXCEPTION 'Cette demande n''attend pas l''Exploitation.' USING ERRCODE = '22023';
  END IF;

  IF v_approuver THEN
    SELECT * INTO v_planning FROM public.mobi_planning WHERE id = v_demande.mobi_planning_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'L''intervention planifiée liée à cette demande est introuvable.' USING ERRCODE = 'P0002';
    END IF;
    IF v_planning.statut <> 'planifiee' THEN
      RAISE EXCEPTION 'L''intervention n''est plus planifiée (réalisée ou annulée).' USING ERRCODE = '22023';
    END IF;
    IF v_demande.type_demande = 'indisponibilite' THEN
      UPDATE public.mobi_planning SET statut = 'annulee', maj_par_nom = coalesce(v_auteur, 'Exploitation') WHERE id = v_planning.id;
    ELSE
      IF v_demande.date_souhaitee IS NULL OR v_demande.date_souhaitee < current_date THEN
        RAISE EXCEPTION 'La date souhaitée est passée.' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM public.mobi_planning WHERE id <> v_planning.id AND statut = 'planifiee'
                 AND point_vente_uid = v_planning.point_vente_uid AND date_prevue = v_demande.date_souhaitee) THEN
        RAISE EXCEPTION 'Ce point de vente a déjà une intervention planifiée à la date souhaitée.' USING ERRCODE = '22023';
      END IF;
      UPDATE public.mobi_planning SET date_prevue = v_demande.date_souhaitee, maj_par_nom = coalesce(v_auteur, 'Exploitation') WHERE id = v_planning.id;
    END IF;
  END IF;

  UPDATE public.mobi_planning_demandes SET
    statut = CASE WHEN v_approuver THEN 'Approuvée' ELSE 'Refusée par l''exploitation' END,
    commentaire_exploitation = CASE
      WHEN NOT v_approuver THEN 'Demande refusée par l''Exploitation.'
      WHEN v_demande.type_demande = 'indisponibilite' THEN 'Demande validée par l''Exploitation et intervention retirée du planning.'
      ELSE 'Demande validée par l''Exploitation, nouvelle date fixée au ' || to_char(v_demande.date_souhaitee, 'DD/MM/YYYY') || '.'
    END,
    traitee_par_exploitation = coalesce(v_auteur, 'Exploitation'),
    date_traitement_exploitation = now()
  WHERE id = v_demande.id
  RETURNING * INTO v_demande;
  RETURN to_jsonb(v_demande);
END $$;
GRANT EXECUTE ON FUNCTION public.mobi_demande_traiter(JSONB) TO authenticated;

-- ── 3. Temps réel (chef d'agence, Exploitation, technicien) ──────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publication supabase_realtime absente : les demandes MOBI seront relues chaque minute.';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mobi_planning_demandes') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.mobi_planning_demandes;
  END IF;
END $$;

SELECT 'Demandes de modification du planning MOBI installées' AS resultat;
