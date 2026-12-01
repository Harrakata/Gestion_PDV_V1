// Comparaison de visages sur l'appareil (bibliothèque face-api, chargée seulement au pointage).
// Rien ne quitte l'appareil : ni la capture, ni la photo analysée, ni l'empreinte du visage.
import { isSameFace, VISAGE_RESULTATS } from '@/features/pointageVisage/visageModel';

// Modèles servis par l'application (copiés depuis la bibliothèque au build, cf. vite.config.js),
// gardés hors-ligne après le premier usage.
export const FACE_MODELS_URL = '/models/face';

let enginePromise = null;

/** Charge la bibliothèque et les modèles une seule fois (≈ 7 Mo au premier pointage). */
export function loadFaceEngine() {
  if (!enginePromise) {
    enginePromise = (async () => {
      const faceapi = await import('@vladmandic/face-api');
      // Calcul par la carte graphique (WebGL), sinon par le processeur : plus lent, mais disponible
      // partout (vieux appareils, navigateurs sans WebGL). Le moteur « wasm » demanderait des
      // fichiers supplémentaires : il n'est pas utilisé.
      let backendReady = false;
      for (const backend of ['webgl', 'cpu']) {
        try {
          if (await faceapi.tf.setBackend(backend)) {
            await faceapi.tf.ready();
            backendReady = true;
            break;
          }
        } catch { /* moteur suivant */ }
      }
      if (!backendReady) throw new Error('Aucun moteur de calcul disponible.');
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODELS_URL),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(FACE_MODELS_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODELS_URL),
      ]);
      return faceapi;
    })().catch((error) => {
      enginePromise = null; // nouvel essai possible (connexion revenue)
      throw error;
    });
  }
  return enginePromise;
}

/** Descripteur du visage principal d'une image ou d'une vidéo ; null si aucun visage. */
async function describeFace(input) {
  const faceapi = await loadFaceEngine();
  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
  const detection = await faceapi.detectSingleFace(input, options).withFaceLandmarks(true).withFaceDescriptor();
  return detection?.descriptor ? Array.from(detection.descriptor) : null;
}

const loadImage = (url) => new Promise((resolve, reject) => {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('Photo de profil illisible.'));
  image.src = url;
});

// Descripteur de la photo de profil, gardé en mémoire le temps de la page (jamais enregistré).
const references = new Map();
async function referenceOf(photoUrl) {
  if (!references.has(photoUrl)) {
    references.set(photoUrl, loadImage(photoUrl).then(describeFace).catch((error) => {
      references.delete(photoUrl);
      throw error;
    }));
  }
  return references.get(photoUrl);
}

/**
 * Compare le visage filmé à la photo de profil.
 * @returns {Promise<{ resultat: 'reconnu'|'non_reconnu'|'indisponible', raison?: 'aucun_visage'|'photo'|'moteur' }>}
 *   'aucun_visage' : personne devant la caméra → reprendre la photo (pas un résultat à enregistrer).
 */
export async function compareFaceToProfile(photoUrl, capture, exigence) {
  // Tests d'interface (serveur de développement seulement) : résultat imposé, sans modèles.
  if (import.meta.env.DEV && typeof window !== 'undefined' && window.__gpdvFaceResult) {
    return window.__gpdvFaceResult;
  }
  if (!photoUrl) return { resultat: VISAGE_RESULTATS.INDISPONIBLE, raison: 'photo' };
  let reference;
  try {
    reference = await referenceOf(photoUrl);
  } catch {
    return { resultat: VISAGE_RESULTATS.INDISPONIBLE, raison: 'moteur' };
  }
  if (!reference) return { resultat: VISAGE_RESULTATS.INDISPONIBLE, raison: 'photo' };
  let candidate;
  try {
    candidate = await describeFace(capture);
  } catch {
    return { resultat: VISAGE_RESULTATS.INDISPONIBLE, raison: 'moteur' };
  }
  if (!candidate) return { resultat: null, raison: 'aucun_visage' };
  return { resultat: isSameFace(reference, candidate, exigence) ? VISAGE_RESULTATS.RECONNU : VISAGE_RESULTATS.NON_RECONNU };
}
