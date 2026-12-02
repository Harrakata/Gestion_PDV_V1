import { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { translateHtml } from '@/i18n/translate';

/** Fiche d'intervention enregistrée (HTML), rendue dans une fenêtre (même rendu que l'onglet Planning). */
const FicheInterventionDialog = ({ url, onClose }) => {
  const [state, setState] = useState({ html: '', loading: false });
  useEffect(() => {
    if (!url) return undefined;
    let active = true;
    setState({ html: '', loading: true });
    fetch(url)
      .then((res) => res.text())
      .then((html) => { if (active) setState({ html: translateHtml(html), loading: false }); })
      .catch(() => {
        if (!active) return;
        setState({ html: '', loading: false });
        onClose();
        window.open(url, '_blank', 'noreferrer');
      });
    return () => { active = false; };
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Dialog open={Boolean(url)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex h-[90vh] w-full max-w-4xl flex-col p-0">
        <DialogHeader className="shrink-0 border-b px-5 pb-3 pt-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4 text-primary" />
            Fiche d'intervention
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 overflow-hidden">
          {state.loading ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Chargement de la fiche...</div>
          ) : (
            <iframe srcDoc={state.html} className="h-full w-full border-0" title="Fiche d'intervention" sandbox="allow-same-origin" />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default FicheInterventionDialog;
