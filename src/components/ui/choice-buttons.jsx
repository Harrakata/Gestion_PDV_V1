import { Button } from '@/components/ui/button';

/**
 * Choix exclusif sous forme de boutons côte à côte (type d'intervention, signataire…).
 * Le choix retenu prend la couleur principale du thème. Accessible comme un groupe de boutons radio.
 *
 * @param value     valeur choisie
 * @param options   [{ value, label }]
 * @param onChange  (value) => void
 * @param label     nom du groupe, lu par les lecteurs d'écran
 */
const ChoiceButtons = ({ value, options, onChange, disabled = false, label, className = '' }) => (
  <div role="radiogroup" aria-label={label} className={`grid grid-cols-2 gap-2 ${className}`}>
    {options.map((option) => (
      <Button
        key={option.value}
        type="button"
        role="radio"
        aria-checked={value === option.value}
        variant={value === option.value ? 'default' : 'outline'}
        onClick={() => onChange(option.value)}
        disabled={disabled}
      >
        {option.label}
      </Button>
    ))}
  </div>
);

export default ChoiceButtons;
