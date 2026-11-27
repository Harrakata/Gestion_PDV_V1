import { formatCurrencyValue } from '@/lib/currency';
import { getClientConfig } from '@/lib/clientConfig';
import { appLocale } from '@/i18n/language';

/** Montant dans la devise du client ; « — » si inconnu. */
export const money = (value) => (value === null || value === undefined ? '—' : formatCurrencyValue(value, getClientConfig().currency));

/** Écart signé : + pour un excédent. */
export const signedMoney = (value) => {
  if (value === null || value === undefined) return '—';
  return value > 0 ? `+${money(value)}` : money(value);
};

/** Jour AAAA-MM-JJ dans la langue de l'appareil (sans décalage de fuseau). */
export const formatDay = (day, options = { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) => {
  if (!day) return '—';
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date).toLocaleDateString(appLocale(), options);
};

/** Classe de texte d'un écart. */
export const ecartClass = (ecart) => {
  if (ecart === null || ecart === undefined || ecart === 0) return 'text-muted-foreground';
  return ecart < 0 ? 'text-destructive font-semibold' : 'text-warning-muted-foreground font-semibold';
};
