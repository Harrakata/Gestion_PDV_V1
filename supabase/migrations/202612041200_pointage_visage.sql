-- ============================================================
-- Vérification du visage au pointage : résultat enregistré avec le pointage.
-- À exécuter dans Supabase SQL Editor (ou via migrate.sh), après add_geo_refusal.sql.
-- Migration idempotente. Voir docs/POINTAGE-VISAGE.md.
-- ============================================================
--  La comparaison se fait sur l'appareil. La base ne garde QUE le résultat : ni photo, ni score,
--  ni empreinte du visage.
--  visage_resultat : reconnu | non_reconnu | indisponible (photo absente, comparaison impossible)
--  visage_statut   : conforme (reconnu) | a_verifier (en attente du chef d'agence)
--                    | valide_chef (autorisé sur place par le chef) | accepte | refuse
--  Un refus pose aussi geo_refused (marqueur commun des pointages annulés).
-- ============================================================

ALTER TABLE public.pointages ADD COLUMN IF NOT EXISTS visage_resultat     TEXT;
ALTER TABLE public.pointages ADD COLUMN IF NOT EXISTS visage_statut       TEXT;
ALTER TABLE public.pointages ADD COLUMN IF NOT EXISTS visage_decision_par TEXT;
ALTER TABLE public.pointages ADD COLUMN IF NOT EXISTS visage_decision_at  TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pointages_visage_resultat_check') THEN
    ALTER TABLE public.pointages ADD CONSTRAINT pointages_visage_resultat_check
      CHECK (visage_resultat IS NULL OR visage_resultat IN ('reconnu', 'non_reconnu', 'indisponible'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pointages_visage_statut_check') THEN
    ALTER TABLE public.pointages ADD CONSTRAINT pointages_visage_statut_check
      CHECK (visage_statut IS NULL OR visage_statut IN ('conforme', 'a_verifier', 'valide_chef', 'accepte', 'refuse'));
  END IF;
END $$;

-- Pointages en attente de décision (liste du chef d'agence).
CREATE INDEX IF NOT EXISTS pointages_visage_a_verifier_idx
  ON public.pointages (agence, date) WHERE visage_statut = 'a_verifier';
