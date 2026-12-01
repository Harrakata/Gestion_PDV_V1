import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/ui/form-field';
import { CardTitle } from '@/components/ui/card';
import { UserCheck } from 'lucide-react';
import { motion } from 'framer-motion';
import { LOGIN_BUTTON_CLASS, LOGIN_FIELD_CLASS, LOGIN_INPUT_CLASS } from '@/lib/loginStyles';

// Même gabarit que les écrans de connexion : champ compact, bouton centré (cf. lib/loginStyles).
const MatriculeStep = ({ matricule, setMatricule, onSubmit, isLoading }) => {
  return (
    <motion.div
      initial={{ opacity: 0, x: -50 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 50 }}
      className="space-y-4"
    >
      <CardTitle className="text-center text-primary">Étape 1 : Identification</CardTitle>
      <FormField id="matricule" label="Matricule de la guichetière" inline className={LOGIN_FIELD_CLASS}>
        <Input
          type="text"
          className={LOGIN_INPUT_CLASS}
          value={matricule}
          onChange={(e) => setMatricule(e.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !isLoading) onSubmit(); }}
          disabled={isLoading}
          autoComplete="off"
        />
      </FormField>
      <Button onClick={onSubmit} className={LOGIN_BUTTON_CLASS} disabled={isLoading}>
        <UserCheck className="h-4 w-4" aria-hidden="true" />
        {isLoading ? 'Vérification…' : 'Vérifier'}
      </Button>
    </motion.div>
  );
};

export default MatriculeStep;
