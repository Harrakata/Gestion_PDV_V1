import { useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/ui/form-field';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { canLookupDemande, findDemandeByIdentifiers } from '@/features/paiementGain/demandeLookupModel';

/**
 * Recherche d'une demande par son code ET le numéro du ticket gagnant (aucune liste affichée).
 * Message unique en cas d'échec : il ne révèle pas lequel des deux identifiants est faux.
 */
const DemandeLookupForm = ({ title, description, demandes, onFound, disabled = false, testId }) => {
  const [code, setCode] = useState('');
  const [ticket, setTicket] = useState('');
  const [notFound, setNotFound] = useState(false);
  const ready = canLookupDemande({ code, ticket });

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!ready) return;
    const demande = findDemandeByIdentifiers(demandes, { code, ticket });
    setNotFound(!demande);
    if (!demande) return;
    setCode('');
    setTicket('');
    onFound(demande);
  };

  return (
    <Card data-testid={testId}>
      <CardHeader>
        <CardTitle className="text-primary">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid gap-3 md:grid-cols-[minmax(0,1fr),minmax(0,1fr),auto] md:items-end">
          <FormField label="Code de la demande" required inline>
            <Input
              value={code}
              onChange={(event) => { setCode(event.target.value); setNotFound(false); }}
              autoComplete="off"
              spellCheck={false}
              disabled={disabled}
            />
          </FormField>
          <FormField label="N° du ticket gagnant" required inline>
            <Input
              value={ticket}
              onChange={(event) => { setTicket(event.target.value); setNotFound(false); }}
              autoComplete="off"
              spellCheck={false}
              disabled={disabled}
            />
          </FormField>
          <Button type="submit" disabled={disabled || !ready}>
            <Search className="h-4 w-4" aria-hidden="true" />
            Afficher la demande
          </Button>
        </form>
        {notFound ? (
          <p role="alert" className="mt-3 text-sm text-destructive">
            Aucune demande ne correspond à ce code et à ce numéro de ticket.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
};

export default DemandeLookupForm;
