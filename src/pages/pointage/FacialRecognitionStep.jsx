import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Camera, CheckCircle, Loader2, RefreshCw, RotateCcw, ScanFace, ShieldCheck, User, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CardDescription, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar.jsx';
import { FormField } from '@/components/ui/form-field';
import { PasswordInput } from '@/components/ui/password-input';
import { useToast } from '@/components/ui/use-toast';
import { CHEF_AGENCE_AUTH_STORAGE_KEY, publicSupabase, supabase } from '@/lib/supabaseClient';
import { describeError } from '@/lib/errors';
import { compareFaceToProfile } from '@/lib/faceEngine';
import { chefAgenceAccountEmail, createPointageVisageRepository } from '@/features/pointageVisage/visageRepository';
import {
  DEFAULT_VISAGE_SETTINGS, VISAGE_RESULTATS, pointageVisageFields, visageNextAction,
} from '@/features/pointageVisage/visageModel';

const MESSAGES = {
  aucun_visage: 'Aucun visage détecté : placez-vous face à la caméra, dans un endroit éclairé, puis reprenez la photo.',
  photo: 'La photo de profil est absente ou ne montre pas de visage net : la comparaison est impossible.',
  moteur: 'La comparaison n’a pas pu se faire sur cet appareil (connexion ou appareil).',
};

/**
 * Étape 2 du pointage : la guichetière se présente devant la caméra ; son visage est comparé, SUR
 * L'APPAREIL, à sa photo de profil. Seul le résultat est enregistré avec le pointage.
 * Visage non reconnu : suite selon Paramètres → Pointage (bloquer, à vérifier, validation du chef).
 * @param onSubmit (champs visage du pointage) => void
 */
const FacialRecognitionStep = ({ guichetiereInfo, settings = DEFAULT_VISAGE_SETTINGS, chefNom, onSubmit, onReset, isLoading: parentLoading }) => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const { toast } = useToast();
  const repository = useMemo(() => createPointageVisageRepository(supabase, publicSupabase), []);
  const photoUrl = guichetiereInfo?.photo_url || null;
  // Sans photo de profil, la comparaison est impossible : la suite dépend directement du réglage.
  const [outcome, setOutcome] = useState(() => (photoUrl ? null : { resultat: VISAGE_RESULTATS.INDISPONIBLE, raison: 'photo' }));
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [capturedImage, setCapturedImage] = useState(null);
  const [analysing, setAnalysing] = useState(false);
  const [chefPassword, setChefPassword] = useState('');
  const [checkingChef, setCheckingChef] = useState(false);

  useEffect(() => {
    if (!isCameraActive) return undefined;
    setCameraReady(false);
    let stream;
    let cancelled = false;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user' } })
      .then((value) => {
        stream = value;
        if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return; }
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch(() => {
        toast({ title: 'Caméra indisponible', description: 'Autorisez l’accès à la caméra pour vérifier le visage.', variant: 'destructive' });
        setIsCameraActive(false);
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [isCameraActive, toast]);

  const startCamera = () => {
    setOutcome(null);
    setCapturedImage(null);
    setChefPassword('');
    setIsCameraActive(true);
  };

  const captureAndCompare = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) {
      toast({ title: 'Caméra en préparation', description: 'Patientez une seconde puis reprenez la photo.' });
      return;
    }
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    setCapturedImage(canvas.toDataURL('image/jpeg', 0.8)); // affichée ici seulement, jamais envoyée
    setIsCameraActive(false);
    setAnalysing(true);
    try {
      setOutcome(await compareFaceToProfile(photoUrl, canvas, settings.exigence));
    } finally {
      setAnalysing(false);
    }
  };

  const action = outcome?.resultat ? visageNextAction(outcome.resultat, settings.mode) : null;

  const authoriseByChef = async (event) => {
    event.preventDefault();
    if (!chefPassword) return;
    setCheckingChef(true);
    try {
      await repository.verifyChefPassword(chefAgenceAccountEmail(localStorage, CHEF_AGENCE_AUTH_STORAGE_KEY), chefPassword);
      onSubmit(pointageVisageFields(outcome.resultat, { nom: chefNom || 'Chef d’agence' }));
    } catch (error) {
      toast({
        title: 'Validation refusée',
        description: error?.code === 'invalid_credentials' ? 'Mot de passe du chef d’agence incorrect.'
          : error?.code === 'no_session' ? 'Le chef d’agence doit être connecté à son espace sur cet appareil.'
            : describeError(error, 'FacialRecognitionStep'),
        variant: 'destructive',
      });
    } finally {
      setCheckingChef(false);
      setChefPassword('');
    }
  };

  const busy = parentLoading || analysing || checkingChef;

  return (
    <motion.div initial={{ opacity: 0, x: -50 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 50 }} className="space-y-4 text-center md:space-y-6" data-face-step>
      <CardTitle className="text-xl font-semibold text-primary md:text-2xl">Étape 2 : Vérification du visage</CardTitle>
      <CardDescription className="text-sm md:text-base">
        {isCameraActive ? 'Placez votre visage face à la caméra, puis prenez la photo.' : 'Votre visage est comparé à votre photo de profil, sur cet appareil. Aucune photo n’est enregistrée.'}
      </CardDescription>

      <div className="my-4 grid grid-cols-1 items-center gap-4 md:grid-cols-2">
        <div className="flex min-h-[180px] flex-col items-center justify-center rounded-lg border bg-muted/30 p-2 md:min-h-[220px]">
          <CardDescription className="mb-2 text-xs font-medium md:text-sm">Photo de profil</CardDescription>
          <Avatar className="h-24 w-24 rounded-full border-2 border-primary shadow-md md:h-32 md:w-32">
            {photoUrl ? <AvatarImage src={photoUrl} alt={`Profil de ${guichetiereInfo?.prenom || ''}`} className="object-cover" /> : null}
            <AvatarFallback className="bg-muted text-muted-foreground"><User className="h-12 w-12" /></AvatarFallback>
          </Avatar>
          <p className="mt-2 text-sm font-medium">{guichetiereInfo?.prenom} {guichetiereInfo?.nom}</p>
        </div>
        <div className="flex min-h-[180px] flex-col items-center justify-center rounded-lg border bg-muted/30 p-2 md:min-h-[220px]">
          <CardDescription className="mb-2 text-xs font-medium md:text-sm">Caméra</CardDescription>
          {isCameraActive ? (
            <video ref={videoRef} autoPlay playsInline muted onLoadedData={() => setCameraReady(true)} className="h-24 w-24 rounded-lg border-2 border-input bg-foreground object-cover shadow-md md:h-32 md:w-32" />
          ) : capturedImage ? (
            <img src={capturedImage} alt="Capture du visage" className="h-24 w-24 rounded-lg border-2 border-info object-cover shadow-md md:h-32 md:w-32" />
          ) : (
            <div className="flex h-24 w-24 items-center justify-center rounded-lg border-2 border-muted bg-muted md:h-32 md:w-32"><Camera className="h-12 w-12 text-muted-foreground" /></div>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>
      </div>

      {analysing ? (
        <div className="flex items-center justify-center rounded-md bg-info-muted p-2 text-sm font-semibold text-info-muted-foreground md:text-base" role="status">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Comparaison en cours… (quelques secondes la première fois)
        </div>
      ) : null}

      {outcome && !analysing ? (
        <div
          role="status"
          data-face-result={outcome.resultat || outcome.raison}
          className={`flex items-start justify-center gap-2 rounded-md p-2 text-left text-sm font-semibold md:text-base ${
            outcome.resultat === VISAGE_RESULTATS.RECONNU ? 'bg-success-muted text-success-muted-foreground' : 'bg-warning-muted text-warning-muted-foreground'
          }`}
        >
          {outcome.resultat === VISAGE_RESULTATS.RECONNU ? <CheckCircle className="mt-0.5 h-5 w-5 shrink-0" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0" />}
          <span>
            {outcome.resultat === VISAGE_RESULTATS.RECONNU ? 'Visage reconnu.'
              : outcome.resultat === VISAGE_RESULTATS.NON_RECONNU ? 'Visage non reconnu.'
                : MESSAGES[outcome.raison] || MESSAGES.moteur}
            {action === 'bloquer' ? <span className="block font-normal">Le pointage n’est pas possible sans visage reconnu. Réessayez ou annulez.</span> : null}
            {action === 'a_verifier' ? <span className="block font-normal">Vous pouvez continuer : le pointage sera enregistré « à vérifier » par le chef d’agence.</span> : null}
            {action === 'chef' ? <span className="block font-normal">Le chef d’agence présent peut autoriser le pointage avec son mot de passe.</span> : null}
          </span>
        </div>
      ) : null}

      {!isCameraActive && !analysing && (!outcome || outcome.raison === 'aucun_visage') && photoUrl ? (
        <Button onClick={startCamera} className="w-full py-3 text-base md:py-6 md:text-lg" disabled={busy}>
          <ScanFace className="mr-2 h-5 w-5" /> {outcome ? 'Reprendre la photo' : 'Lancer la vérification'}
        </Button>
      ) : null}
      {isCameraActive ? (
        <Button onClick={captureAndCompare} className="w-full bg-success py-3 text-base text-success-foreground hover:bg-success/90 md:py-6 md:text-lg" disabled={busy || !cameraReady}>
          {cameraReady ? <Camera className="mr-2 h-5 w-5" /> : <Loader2 className="mr-2 h-5 w-5 animate-spin" />}
          {cameraReady ? 'Prendre la photo et comparer' : 'Caméra en préparation…'}
        </Button>
      ) : null}

      {action === 'continuer' ? (
        <Button onClick={() => onSubmit(pointageVisageFields(VISAGE_RESULTATS.RECONNU))} className="w-full py-3 text-base md:py-6 md:text-lg" disabled={busy}>
          Passer à la signature
        </Button>
      ) : null}
      {action === 'a_verifier' ? (
        <Button onClick={() => onSubmit(pointageVisageFields(outcome.resultat))} className="w-full py-3 text-base md:py-6 md:text-lg" disabled={busy}>
          Continuer (pointage à vérifier)
        </Button>
      ) : null}
      {action === 'chef' ? (
        <form onSubmit={authoriseByChef} className="space-y-3 rounded-lg border border-border p-3 text-left" data-face-chef>
          <FormField id="face-chef-password" label="Mot de passe du chef d’agence" required>
            <PasswordInput value={chefPassword} onChange={(event) => setChefPassword(event.target.value)} disabled={busy} autoComplete="current-password" />
          </FormField>
          <Button type="submit" className="w-full" disabled={busy || !chefPassword}>
            {checkingChef ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />} Autoriser le pointage
          </Button>
        </form>
      ) : null}

      {outcome?.resultat && action !== 'continuer' && photoUrl ? (
        <Button onClick={startCamera} variant="outline" className="w-full" disabled={busy}>
          <RotateCcw className="mr-2 h-4 w-4" /> Reprendre la photo
        </Button>
      ) : null}
      <Button variant="outline" onClick={onReset} className="mt-2 w-full text-xs md:text-sm" disabled={busy}>
        <RefreshCw className="mr-2 h-3 w-3 md:h-4 md:w-4" /> Annuler le pointage
      </Button>
    </motion.div>
  );
};

export default FacialRecognitionStep;
