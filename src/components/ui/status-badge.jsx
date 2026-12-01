import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { resolveSemanticTone, toneForStatus } from '@/lib/designSystem';

const VARIANT_BY_TONE = {
  primary: 'secondary',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  neutral: 'neutral',
};

const DOT_BY_TONE = {
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-destructive',
  info: 'bg-info',
  neutral: 'bg-muted-foreground',
};

const TEXT_BY_TONE = {
  primary: 'text-primary',
  success: 'text-success-muted-foreground',
  warning: 'text-warning-muted-foreground',
  danger: 'text-destructive',
  info: 'text-info-muted-foreground',
  neutral: 'text-muted-foreground',
};

/**
 * Badge de statut accessible et indépendant des noms de couleurs.
 * @param plain sans fond ni bordure : pastille de couleur et texte coloré seulement.
 */
export function StatusBadge({
  children,
  status,
  tone,
  icon,
  showDot = true,
  plain = false,
  className,
  ...props
}) {
  const resolvedTone = tone
    ? resolveSemanticTone(tone)
    : toneForStatus(status || children);
  const label = children ?? status;

  if (plain) {
    return (
      <span className={cn('inline-flex max-w-full items-center gap-1.5 text-xs font-semibold leading-tight', TEXT_BY_TONE[resolvedTone] || TEXT_BY_TONE.neutral, className)} {...props}>
        {icon || (showDot ? <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', DOT_BY_TONE[resolvedTone])} /> : null)}
        <span>{label}</span>
      </span>
    );
  }

  return (
    <Badge
      variant={VARIANT_BY_TONE[resolvedTone] || 'neutral'}
      className={cn('max-w-full whitespace-normal leading-tight sm:whitespace-nowrap', className)}
      {...props}
    >
      {icon || (showDot ? <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT_BY_TONE[resolvedTone])} /> : null)}
      <span>{label}</span>
    </Badge>
  );
}

// La couleur se déduit du texte français : la traduction se fait sur le <span> affiché.
StatusBadge.readsSourceText = true;

export default StatusBadge;
