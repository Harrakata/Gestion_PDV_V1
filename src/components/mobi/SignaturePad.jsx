import { useRef } from 'react';
import SignatureCanvas from 'react-signature-canvas';
import { Eraser } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Zone de signature : la signature est envoyée (image PNG) dès que le trait est terminé.
 * @param {string}   value     signature actuelle (data:image/png…) ou null
 * @param {Function} onChange  (dataUrl | null) => void
 */
const SignaturePad = ({ value, onChange, label = 'Signature', disabled = false }) => {
  const ref = useRef(null);
  const clear = () => {
    ref.current?.clear();
    onChange(null);
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-foreground">{label}</p>
        <Button type="button" variant="ghost" size="sm" onClick={clear} disabled={disabled}>
          <Eraser className="mr-1.5 h-4 w-4" /> Effacer
        </Button>
      </div>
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
      <p className={`text-xs ${value ? 'text-success' : 'text-muted-foreground'}`}>
        {value ? 'Signature enregistrée.' : 'Signez dans le cadre blanc.'}
      </p>
    </div>
  );
};

export default SignaturePad;
