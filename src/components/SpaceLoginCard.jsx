import React, { useState } from 'react';
import { Loader2, LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { PasskeyQuickLogin, usePasskeyLogin } from '@/components/passkeys/PasskeyLoginOption';
import {
  LOGIN_ACTIONS_ROW_CLASS, LOGIN_SUBMIT_BUTTON_CLASS, LOGIN_CARD_CLASS, LOGIN_CONTENT_CLASS, LOGIN_FIELD_CLASS, LOGIN_HEADER_CLASS, LOGIN_INPUT_CLASS, LOGIN_PASSWORD_FIELD_CLASS, LOGIN_ROW_BUTTON_CLASS, LOGIN_TITLE_ROW_CLASS,
} from '@/lib/loginStyles';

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
    <Card variant="elevated" className={LOGIN_CARD_CLASS} data-login-card>
      <CardHeader className={LOGIN_HEADER_CLASS}>
        <div className={LOGIN_TITLE_ROW_CLASS}>
          {React.isValidElement(icon) ? React.cloneElement(icon, { className: 'h-6 w-6 shrink-0', 'aria-hidden': true }) : <LogIn className="h-6 w-6 shrink-0" />}
          <CardTitle className="text-primary">{title}</CardTitle>
        </div>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className={LOGIN_CONTENT_CLASS}>
        {quickMode ? (
          <PasskeyQuickLogin quick={quick} disabled={isLoading} onUsePassword={() => setUsePasswordInstead(true)} />
        ) : (
        <form onSubmit={onSubmit} className="space-y-3" aria-busy={isLoading}>
          {/* Champs centrés et resserrés, comme les boutons. */}
          <FormField label={identifierLabel} required inline className={LOGIN_FIELD_CLASS}>
            <Input className={LOGIN_INPUT_CLASS}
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
          <FormField label="Mot de passe" required inline className={LOGIN_PASSWORD_FIELD_CLASS}>
            <PasswordInput className={LOGIN_INPUT_CLASS}
              value={password}
              onChange={(event) => onPasswordChange(event.target.value)}
              placeholder="••••••••"
              disabled={isLoading}
              autoComplete="current-password"
            />
          </FormField>
          {/* Connexion rapide possible : « Annuler » y ramène, sur la même ligne que « Se connecter ». */}
          {quick.available ? (
            <div className={LOGIN_ACTIONS_ROW_CLASS}>
              <Button type="button" variant="outline" className={LOGIN_ROW_BUTTON_CLASS} onClick={() => setUsePasswordInstead(false)} disabled={isLoading}>
                Annuler
              </Button>
              <Button type="submit" className={LOGIN_ROW_BUTTON_CLASS} disabled={isLoading}>
                {isLoading ? 'Connexion…' : 'Se connecter'}
              </Button>
            </div>
          ) : (
            <Button type="submit" className={LOGIN_SUBMIT_BUTTON_CLASS} disabled={isLoading}>
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LogIn className="h-4 w-4" aria-hidden="true" />}
              {isLoading ? 'Connexion…' : 'Se connecter'}
            </Button>
          )}
          {onForgotPassword ? (
            <div className="text-center">
              <button type="button" onClick={onForgotPassword} className="rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Mot de passe oublié ?
              </button>
            </div>
          ) : null}
        </form>
        )}
      </CardContent>
    </Card>
  );
}
