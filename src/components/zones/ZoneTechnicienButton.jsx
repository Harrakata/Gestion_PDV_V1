import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HardHat, Loader2, MapPinned } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import EmptyState from '@/components/ui/empty-state';
import { supabase } from '@/lib/supabaseClient';
import { reportError } from '@/lib/errors';
import { resources } from '@/lib/resourceMode';
import { useFeature } from '@/hooks/useFeatureFlags';
import { createZonesRepository } from '@/features/zones/zonesRepository';
import { ROLES } from '@/features/zones/zonesModel';
import { formatZoneDate } from '@/hooks/useZonesTechniciens';
import { TechnicienContact } from '@/components/zones/zoneUi';

// La zone change rarement : relue à l'ouverture si la dernière lecture date un peu.
const STALE_MS = resources.blockedDevices || 15 * 60 * 1000;

/**
 * Bouton d'en-tête des espaces d'agence (chef d'agence, guichetière) : nom de la zone et
 * technicien en charge, avec ses coordonnées. Rien n'est affiché (ni lu) si la fonctionnalité
 * est désactivée ou si l'agence n'est dans aucune zone.
 */
const ZoneTechnicienButton = ({ agenceNom, className = '' }) => {
  const enabled = useFeature('zones-techniciens');
  const repository = useMemo(() => createZonesRepository(supabase), []);
  const [info, setInfo] = useState(undefined); // undefined : pas encore lu ; null : aucune zone
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const readAt = useRef(0);

  const load = useCallback(async () => {
    if (!enabled || !agenceNom) return;
    setLoading(true);
    try {
      setInfo(await repository.zoneOfAgence(agenceNom));
      readAt.current = Date.now();
    } catch (error) {
      reportError(error, { where: 'ZoneTechnicienButton' });
      setInfo((previous) => (previous === undefined ? null : previous));
    } finally {
      setLoading(false);
    }
  }, [enabled, agenceNom, repository]);

  useEffect(() => { load(); }, [load]);

  if (!enabled || !info) return null;

  const openDialog = () => {
    setOpen(true);
    if (Date.now() - readAt.current > STALE_MS) load();
  };
  const { zone, responsable, titulaire, technicien, next } = info;
  const subtitle = responsable
    ? [
      responsable.role === ROLES.REMPLACANT ? `Remplace ${titulaire?.technicien_nom || 'le titulaire'}` : 'Technicien titulaire',
      responsable.fin ? `jusqu'au ${formatZoneDate(responsable.fin, { withTime: true })}` : null,
    ].filter(Boolean).join(' · ')
    : null;

  return (
    <>
      <Button variant="outline" size="sm" className={className} onClick={openDialog} title={`Technicien de la zone ${zone.nom}`} aria-label="Technicien de ma zone">
        <HardHat className="h-4 w-4" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><MapPinned className="h-5 w-5 text-primary" /> Zone {zone.nom}</DialogTitle>
            <DialogDescription>Technicien en charge de la maintenance de votre agence. Vos incidents lui sont transmis.</DialogDescription>
          </DialogHeader>
          {loading && !technicien && !responsable ? (
            <div className="flex justify-center py-6"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : responsable ? (
            <div className="space-y-3">
              <TechnicienContact technicien={technicien} fallbackName={responsable.technicien_nom} subtitle={subtitle} />
              {next?.type === 'debut' ? (
                <p className="text-sm text-muted-foreground">
                  À partir du {formatZoneDate(next.at, { withTime: true })} : <span translate="no">{next.affectation.technicien_nom || '—'}</span>
                  {next.affectation.role === ROLES.REMPLACANT ? ' (remplaçant)' : ''}.
                </p>
              ) : null}
            </div>
          ) : (
            <EmptyState compact icon={HardHat} title="Aucun technicien en charge actuellement" description="Pour une urgence, contactez l'exploitation." />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ZoneTechnicienButton;
