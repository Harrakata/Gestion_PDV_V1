/**
 * Identité affichée dans la barre supérieure d'un espace connecté (desktop) :
 * les icônes d'action à gauche, puis une pastille arrondie « photo + nom ».
 */
export default function SpaceHeaderProfile({ photoUrl, initials, name, role, actions }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      {actions && <div className="space-header-actions flex shrink-0 items-center gap-2">{actions}</div>}
      <div className="space-header-profile flex min-w-0 items-center gap-3 rounded-pill py-1 pl-1 pr-4">
        {photoUrl ? (
          <img
            src={photoUrl}
            alt=""
            className="h-14 w-14 shrink-0 rounded-full object-cover ring-2 ring-primary ring-offset-2 ring-offset-card"
          />
        ) : (
          <span
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary/10 text-lg font-bold text-primary ring-2 ring-primary ring-offset-2 ring-offset-card"
            aria-hidden="true"
          >
            {(initials || '?').slice(0, 2).toUpperCase()}
          </span>
        )}
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="max-w-[14rem] truncate text-sm font-semibold text-foreground">{name || '—'}</span>
          {role && <span className="max-w-[14rem] truncate text-xs font-medium text-muted-foreground">{role}</span>}
        </span>
      </div>
    </div>
  );
}
