
import React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { LogIn, Wallet } from 'lucide-react';
import InstallAppButton from '@/components/InstallAppButton';
import { useClient } from '@/hooks/useFeatureFlags';
import { isProductName } from '@/lib/clientConfig';
import ProductLogo from '@/components/ProductLogo';
import {
  APP_SPACE_SETTINGS_KEY,
  buildDefaultAppSpaceFunctionalities,
  isAppSpaceFunctionalityEnabled,
  normalizeAppSpaceFunctionalities,
} from '@/lib/exploitationProfiles';

const HomePage = () => {
  const client = useClient();
  const [spaceFunctionalities, setSpaceFunctionalities] = React.useState(() => {
    try {
      return normalizeAppSpaceFunctionalities(
        JSON.parse(window.localStorage.getItem(APP_SPACE_SETTINGS_KEY) || '{}')
      );
    } catch {
      return buildDefaultAppSpaceFunctionalities();
    }
  });

  React.useEffect(() => {
    const handleFunctionalitiesUpdated = (event) => {
      setSpaceFunctionalities(normalizeAppSpaceFunctionalities(event.detail));
    };
    window.addEventListener('app-functionalities-updated', handleFunctionalitiesUpdated);
    return () => window.removeEventListener('app-functionalities-updated', handleFunctionalitiesUpdated);
  }, []);

  const hasClientName = Boolean(client.displayName) && client.displayName !== 'PMU' && !isProductName(client.displayName);
  const isPointageEnabled = isAppSpaceFunctionalityEnabled(spaceFunctionalities, 'pointage');
  const isPaiementGrosGainEnabled = isAppSpaceFunctionalityEnabled(spaceFunctionalities, 'paiement-gros-gain');

  return (
    <div className="flex min-h-[calc(100vh-10rem)] flex-col items-center justify-center p-4 md:p-8">

      <motion.header
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="mb-8 w-full max-w-3xl md:mb-10"
      >
        <Card variant="elevated" className="border-border">
          <CardContent className="flex flex-col items-center px-4 py-7 text-center sm:px-8 sm:py-10 md:px-12">
            {/* Logo détouré, sans fond : c'est le titre de la page. */}
            <h1 className="mb-4 flex w-full justify-center sm:mb-5">
              <ProductLogo shape="auto" imgClassName="w-28 sm:w-52" />
            </h1>
            {/* Le logo du client est déjà dans l'en-tête : ici, son nom suffit. */}
            {hasClientName && (
              <p className="home-brand-client mb-4 max-w-full break-words text-xl font-extrabold tracking-wide text-primary sm:mb-5 sm:text-2xl">
                {client.displayName}
              </p>
            )}
            <p className="home-brand-tagline mb-2 text-lg font-semibold text-foreground sm:text-xl md:text-2xl">
              Gestion de Planning & Pointage
            </p>
            <p className="max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
              Optimisez la gestion de vos agences avec une solution moderne, intuitive et performante.
            </p>
            {(isPointageEnabled || isPaiementGrosGainEnabled) && (
              // Deux boutons au même format que la barre du haut : fond de la page, même taille, même largeur.
              <div className={`mt-5 grid w-full max-w-[12.5rem] grid-cols-1 gap-2 sm:gap-3 ${isPointageEnabled && isPaiementGrosGainEnabled ? 'sm:max-w-md sm:grid-cols-2' : 'sm:max-w-[14rem]'}`}>
                {isPointageEnabled && (
                  <Button asChild size="sm" variant="outline" className="home-cta w-full gap-1.5 border-border bg-page text-foreground shadow-soft hover:bg-muted [&_svg]:text-primary">
                    <Link to="/pointage">
                      <LogIn className="h-3.5 w-3.5" /> Commencer vos pointages
                    </Link>
                  </Button>
                )}
                {isPaiementGrosGainEnabled && (
                  <Button asChild size="sm" variant="outline" className="home-cta w-full gap-1.5 border-border bg-page text-foreground shadow-soft hover:bg-muted [&_svg]:text-primary">
                    <Link to="/paiement-gros-gain">
                      <Wallet className="h-3.5 w-3.5" /> Demande de paiement
                    </Link>
                  </Button>
                )}
              </div>
            )}
            {/* Installation PWA (s'affiche seulement si installable et pas déjà installée) */}
            <div className="mt-4 flex justify-center">
              <InstallAppButton />
            </div>
          </CardContent>
        </Card>
      </motion.header>

    </div>
  );
};

export default HomePage;
