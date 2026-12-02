import { useRef } from 'react';
import SignatureCanvas from 'react-signature-canvas';
import { Eraser } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Zone de signature : la signature est envoyée (image PNG) dès que le trait est terminé.
 * @param {string}   value     signature actuelle (data:image/png…) ou null
 * @param {Function} onChange  (dataUrl | null) => void
 * @param {boolean}  bottomActions  libellé masqué, aide et « Effacer » sous la zone (présentation de la fiche 20XX)
 */
const SignaturePad = ({ value, onChange, label = 'Signature', disabled = false, bottomActions = false }) => {
  const ref = useRef(null);
  const clear = () => {
    ref.current?.clear();
    onChange(null);
  };
  const clearButton = (
    <Button type="button" variant={bottomActions ? 'outline' : 'ghost'} size="sm" onClick={clear} disabled={disabled}>
      <Eraser className="mr-1.5 h-4 w-4" /> Effacer
    </Button>
  );
  const help = (
    <p className={`text-xs ${value ? 'text-success' : 'text-muted-foreground'}`}>
      {value ? 'Signature enregistrée.' : 'Signez dans le cadre blanc.'}
    </p>
  );
  return (
    <div className="space-y-2">
      {bottomActions ? null : (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-foreground">{label}</p>
          {clearButton}
        </div>
      )}
      <div className="rounded-xl border border-border bg-muted/50 p-2" data-signature-pad>
        <SignatureCanvas
          ref={ref}
          penColor="#111827"
          // Garder le tracé si l'écran tourne : la signature enregistrée reste celle affichée.
          clearOnResize={false}
          onEnd={() => onChange(ref.current?.isEmpty() ? null : ref.current.toDataURL('image/png'))}
          canvasProps={{
            'aria-label': label,
            // Fond TOUJOURS blanc (encre foncée), y compris en mode sombre.
            // eslint-disable-next-line no-restricted-syntax
            className: `h-40 w-full rounded-lg bg-white ${disabled ? 'pointer-events-none opacity-60' : ''}`,
          }}
        />
      </div>
      {bottomActions ? (
        <div className="flex items-center justify-between gap-2">{help}{clearButton}</div>
      ) : help}
    </div>
  );
};

export default SignaturePad;
