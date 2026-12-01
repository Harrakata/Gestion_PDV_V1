import React, { useContext, useId, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Home, LogOut, MapPin, UserCog } from 'lucide-react';
import SpaceHeaderIdentity, { SpaceHeaderContext } from '@/components/SpaceHeaderIdentity';
import SpaceHeaderProfile from '@/components/SpaceHeaderProfile';
import SpaceMobileHeader from '@/components/SpaceMobileHeader';
import EnablePushButton from '@/components/EnablePushButton';
import ErrorBoundary from '@/components/ErrorBoundary';
import ProductLogo from '@/components/ProductLogo';
import MobileTabBar from '@/components/mobile/MobileTabBar';
import SwipeTabs from '@/components/mobile/SwipeTabs';
import { Card, CardContent } from '@/components/ui/card';
import { useClient } from '@/hooks/useFeatureFlags';
import { PRODUCT_LOGO_URL, PRODUCT_NAME, isProductName } from '@/lib/clientConfig';
import { hasLevelPrefix } from '@/lib/userPlace';
import { cn } from '@/lib/utils';

/**
 * Repère de l'onglet ouvert (ordinateur) : le fond de l'élément se prolonge jusqu'au bord droit du
 * menu, avec un point. La carte du menu coupe ce qui dépasse : le repère touche toujours son bord.
 */
export function SpaceMenuIndicator() {
  return (
    <span className="space-menu-indicator pointer-events-none absolute left-full top-0 hidden h-full w-8 items-center bg-primary/10 md:flex" aria-hidden="true">
      <span className="space-menu-indicator-dot ml-0.5 h-2 w-2 rounded-full bg-primary shadow-sm" />
    </span>
  );
}

export function SpaceMenuItem({ label, icon, active, to, onClick, disabled }) {
  const props = {
    'aria-current': active ? 'page' : undefined,
    className: cn(
      'space-menu-item relative flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
      active ? 'bg-primary/10 font-bold text-primary md:rounded-r-none' : 'text-foreground/80 hover:bg-primary/10 hover:text-primary',
      'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent',
    ),
    children: (
      <>
        {React.isValidElement(icon) && React.cloneElement(icon, { className: 'h-4 w-4 shrink-0 text-primary', 'aria-hidden': true })}
        {label}
        {active && <SpaceMenuIndicator />}
      </>
    ),
  };

  return to && !disabled
    ? <Link to={to} onClick={onClick} {...props} />
    : <button type="button" onClick={onClick} disabled={disabled} {...props} />;
}

/**
 * Groupe de menu dépliable (Espace Exploitation, Espace Chef d'agence…). Déplié : pas de fond, seul
 * l'onglet ouvert du sous-menu en garde un ; replié et contenant l'onglet ouvert : fond et repère,
 * avec le nom de cet onglet sous le titre. Chevron sans fond.
 * @param items [{ key, label, icon, to, active }] : les onglets du groupe
 */
export function SpaceMenuGroup({ label, icon, items = [], open, onToggle }) {
  const activeItem = items.find((item) => item.active);
  return (
    <div className="pt-2" data-menu-group={label}>
      <div className="px-1 pb-1">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className={cn(
            'group relative flex min-h-12 w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            activeItem && !open ? 'bg-primary/10 text-primary md:rounded-r-none' : activeItem ? 'text-primary' : 'text-foreground/80 hover:text-primary',
          )}
        >
          <div className="flex shrink-0 items-center justify-center text-primary">
            {React.isValidElement(icon) && React.cloneElement(icon, { className: 'h-4 w-4', 'aria-hidden': true })}
          </div>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold">{label}</span>
            {!open && activeItem ? <span className="mt-0.5 block truncate text-xs font-medium text-primary/80">{activeItem.label}</span> : null}
          </span>
          <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center transition-colors duration-200', open ? 'text-primary' : 'text-muted-foreground group-hover:text-primary')} aria-hidden="true">
            <ChevronRight className={cn('h-4 w-4 transition-transform duration-200', open && 'rotate-90')} />
          </span>
          {activeItem && !open ? <SpaceMenuIndicator /> : null}
        </button>
        {open ? (
          <div className="mt-2 space-y-0.5 pl-4">
            {items.map(({ key, ...item }) => <SpaceMenuItem key={key || item.to} {...item} />)}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Lieu de l'utilisateur (`place`, cf. src/lib/userPlace.js) sous le nom du client, à la place du
 * nom de l'espace : son agence, son secteur (chef de secteur) ou sa région (directeur régional).
 */
function SpaceSidebarPlace({ place }) {
  const [level, name] = place?.agence ? ['', place.agence]
    : place?.secteur ? ['Secteur', place.secteur]
      : place?.region ? ['Région', place.region] : [];
  if (!name) return null;
  return (
    <span className="space-sidebar-place mt-1 flex min-w-0 items-center gap-1.5 text-xs font-semibold text-foreground" data-place>
      <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
      <span className="truncate">
        {level && !hasLevelPrefix(name, level) ? <><span>{level}</span> </> : null}
        <span translate="no">{name}</span>
      </span>
    </span>
  );
}

function SpaceSidebarBrand({ label, place, onNavigate }) {
  const client = useClient();
  return (
    <Link
      to="/"
      onClick={onNavigate}
      title={label}
      className="space-sidebar-brand flex min-w-0 items-center gap-3 border-b border-border px-2 pb-2.5 pt-1 md:border-b-0 md:px-3 md:py-0"
    >
      <img src={client.logoUrl || PRODUCT_LOGO_URL} alt="" className="h-14 w-14 shrink-0 object-contain" />
      <span className="min-w-0">
        <span className="block truncate text-xl font-extrabold leading-tight text-foreground">{PRODUCT_NAME}</span>
        {client.displayName && !isProductName(client.displayName) && (
          <span className="mt-0.5 block truncate text-sm font-bold uppercase tracking-widest text-primary">
            {client.displayName}
          </span>
        )}
        {/* Agence ou région connue : elle remplace le nom de l'espace (gardé dans le titre et le menu). */}
        {place?.agence || place?.secteur || place?.region
          ? <SpaceSidebarPlace place={place} />
          : <span className="mt-0.5 block truncate text-xs font-semibold text-muted-foreground">{label}</span>}
      </span>
    </Link>
  );
}

const sidebarActionClass = 'flex flex-1 flex-col items-center gap-1 rounded-xl py-2.5 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';

function SpaceSidebarActions({ onHome, onProfile, reader, onLogout }) {
  return (
    <>
    <ProductLogo decorative className="space-sidebar-logo mt-3 px-3 pb-1" imgClassName="w-40" />
    <div className="mt-2 flex items-center border-t border-border pt-1">
      <button type="button" onClick={onHome} className={sidebarActionClass}>
        <Home className="h-5 w-5" aria-hidden="true" />
        <span className="text-xs font-semibold">Accueil</span>
      </button>
      <button type="button" onClick={onProfile} className={sidebarActionClass}>
        <UserCog className="h-5 w-5" aria-hidden="true" />
        <span className="text-xs font-semibold">Profil</span>
      </button>
      {reader && <EnablePushButton reader={reader} asNavButton />}
      <button
        type="button"
        onClick={onLogout}
        aria-label="Déconnexion"
        className={cn(sidebarActionClass, 'text-destructive hover:bg-destructive/10 hover:text-destructive')}
      >
        <LogOut className="h-5 w-5" aria-hidden="true" />
        <span className="text-xs font-semibold">Déconn.</span>
      </button>
    </div>
    </>
  );
}

/**
 * Structure des espaces authentifiés. La page sélectionne les destinations
 * accessibles et reste responsable des actions et du contenu métier.
 */
export default function SpaceShell({
  profile,
  menuOpen,
  onMenuOpenChange,
  menuItems,
  navigation,
  searchItems,
  mobileItems = menuItems,
  reader,
  onProfile,
  onLogout,
  sidebarNote,
  overlays,
  contentClassName,
  children,
}) {
  const navigate = useNavigate();
  const { spaceLabel = 'Mon espace' } = useContext(SpaceHeaderContext) || {};
  const menuId = useId();
  const activePage = menuItems.find((item) => item.active)?.key;
  const destinations = useMemo(
    () => searchItems ?? menuItems.filter((item) => !item.disabled),
    [searchItems, menuItems],
  );
  const selectItem = (item) => {
    if (item.disabled) return;
    onMenuOpenChange(false);
    if (item.to) navigate(item.to);
    else item.onClick?.();
  };
  const asMobileItems = (items) => items.map((item) => ({
    ...item,
    label: item.mobileLabel ?? item.label,
    onClick: () => selectItem(item),
  }));

  return (
    <div className="app-space-layout has-mobile-header flex flex-col gap-4 md:flex-row lg:gap-8">
      <SpaceMobileHeader
        {...profile}
        menuId={menuId}
        menuOpen={menuOpen}
        onToggleMenu={() => onMenuOpenChange(!menuOpen)}
      />
      <SpaceHeaderIdentity searchItems={destinations}>
        <SpaceHeaderProfile {...profile} />
      </SpaceHeaderIdentity>

      {menuOpen && (
        <div className="app-space-backdrop md:hidden" onClick={() => onMenuOpenChange(false)} aria-hidden="true" />
      )}
      <aside id={menuId} className={cn('app-space-sidebar md:w-72 md:shrink-0', menuOpen && 'is-open')}>
        <div className="app-space-sidebar-scroll sticky top-20 max-h-[calc(100vh-5.5rem)] space-y-3 overflow-y-auto pb-4 pr-1 scrollbar-thin scrollbar-thumb-primary/20 scrollbar-track-transparent">
          <Card className="space-sidebar-card">
            <SpaceSidebarBrand label={spaceLabel} place={profile?.place} onNavigate={() => onMenuOpenChange(false)} />
            <CardContent className="p-3">
              <nav aria-label={`Menu · ${spaceLabel}`} className="space-y-1">
                {navigation ?? menuItems.map(({ key, ...item }) => (
                  <SpaceMenuItem
                    key={key}
                    {...item}
                    onClick={item.to ? () => onMenuOpenChange(false) : () => selectItem(item)}
                  />
                ))}
              </nav>
              <SpaceSidebarActions
                reader={reader}
                onHome={() => { onMenuOpenChange(false); navigate('/'); }}
                onProfile={() => { onMenuOpenChange(false); onProfile(); }}
                onLogout={onLogout}
              />
            </CardContent>
          </Card>
          {sidebarNote}
        </div>
      </aside>

      <div className={cn('app-space-main has-tabbar min-w-0 flex-1 overflow-visible', contentClassName)}>
        <SwipeTabs items={asMobileItems(menuItems)}>
          <ErrorBoundary key={activePage} where={[spaceLabel, activePage].filter(Boolean).join(' / ')}>
            {children}
          </ErrorBoundary>
        </SwipeTabs>
      </div>
      <MobileTabBar
        items={asMobileItems(mobileItems)}
        onMore={() => onMenuOpenChange(true)}
        moreActive={menuOpen}
        menuId={menuId}
      />
      {overlays}
    </div>
  );
}
