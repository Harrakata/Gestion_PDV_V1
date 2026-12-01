import React, { useState } from 'react';
import { Loader2, LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { PasskeyBackLink, PasskeyQuickLogin, usePasskeyLogin } from '@/components/passkeys/PasskeyLoginOption';

/**
 * Formulaire d’accès commun à tous les espaces applicatifs.
 * @param passkey { spaceKey, onSignedIn } : si la personne a activé l’empreinte / le visage sur ce
 *   téléphone, la connexion rapide est proposée d’abord ; le mot de passe reste à un geste.
 */
export default function SpaceLoginCard({
  title,
  description,
  icon,
  identifier,
  onIdentifierChange,
  identifierLabel = 'Identifiant',
  identifierPlaceholder = 'Email ou matricule',
  identifierType = 'text',
  password,
  onPasswordChange,
  isLoading = false,
  onSubmit,
  onForgotPassword,
  passkey = null,
}) {
  const quick = usePasskeyLogin(passkey?.spaceKey || null, passkey?.onSignedIn);
  const [usePasswordInstead, setUsePasswordInstead] = useState(false);
  const quickMode = quick.available && !usePasswordInstead;
  return (
    <Card variant="elevated" className="w-full max-w-md border-border">
      <CardHeader className="items-center text-center">
        {/* Connexion rapide : l'empreinte tient lieu d'illustration. */}
        {quickMode ? null : (
          <div className="mb-1 flex h-12 items-center justify-center text-primary">
            {React.isValidElement(icon) ? React.cloneElement(icon, { className: 'h-7 w-7', 'aria-hidden': true }) : <LogIn className="h-7 w-7" />}
          </div>
        )}
        <CardTitle className="text-2xl text-primary sm:text-3xl">{title}</CardTitle>
        <CardDescription className="max-w-sm">{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {quickMode ? (
          <PasskeyQuickLogin quick={quick} disabled={isLoading} onUsePassword={() => setUsePasswordInstead(true)} />
        ) : (
        <form onSubmit={onSubmit} className="space-y-5" aria-busy={isLoading}>
          <FormField label={identifierLabel} required inline>
            <Input
              type={identifierType}
              value={identifier}
              onChange={(event) => onIdentifierChange(event.target.value)}
              placeholder={identifierPlaceholder}
              disabled={isLoading}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
            />
          </FormField>
          <FormField label="Mot de passe" required inline>
            <PasswordInput
              value={password}
              onChange={(event) => onPasswordChange(event.target.value)}
              placeholder="••••••••"
              disabled={isLoading}
              autoComplete="current-password"
            />
          </FormField>
          <Button type="submit" className="mx-auto flex w-fit min-w-40 px-8" disabled={isLoading}>
            {isLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LogIn className="h-4 w-4" aria-hidden="true" />}
            {isLoading ? 'Connexion…' : 'Se connecter'}
          </Button>
          {onForgotPassword ? (
            <div className="text-center">
              <button type="button" onClick={onForgotPassword} className="rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Mot de passe oublié ?
              </button>
            </div>
          ) : null}
          {quick.available ? <PasskeyBackLink onClick={() => setUsePasswordInstead(false)} /> : null}
        </form>
        )}
      </CardContent>
    </Card>
  );
}
