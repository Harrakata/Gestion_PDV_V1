import { useCallback, useEffect, useMemo, useState } from 'react';
import { Crown, Loader2, Pencil, Plus, ShieldCheck, UserMinus, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Combobox } from '@/components/ui/Combobox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import { useToast } from '@/components/ui/use-toast';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import PlafondDroitsEditor from '@/components/PlafondDroitsEditor';
import { supabase } from '@/lib/supabaseClient';
import { describeError } from '@/lib/errors';
import { t } from '@/i18n/translate';
import { isSuperUserProfile } from '@/features/superUtilisateurs/superUtilisateursModel';
import { createSuperUtilisateursRepository, isSuperUsersNotInstalledError } from '@/features/superUtilisateurs/superUtilisateursRepository';

const EMPTY_FORM = { nom: '', prenom: '', email: '', telephone: '', statut: 'Actif', password: '' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Message d'erreur du formulaire, ou null (mot de passe obligatoire à la création seulement). */
const formError = (form, creating) => {
  if (!form.prenom.trim() || !form.nom.trim()) return 'Indiquez le prénom et le nom.';
  if (!EMAIL.test(form.email.trim())) return 'Adresse e-mail invalide.';
  if (creating && form.password.trim().length < 8) return 'Le mot de passe doit contenir au moins 8 caractères.';
  if (!creating && form.password && form.password.trim().length < 8) return 'Le nouveau mot de passe doit contenir au moins 8 caractères.';
  return null;
};
const nameOf = (profil) => [profil?.prenom, profil?.nom].filter(Boolean).join(' ') || profil?.email || '—';

/**
 * Fonctionnalités → Super utilisateurs (visible des seuls super utilisateurs) : qui a l'accès total,
 * et le plafond des droits que le client peut accorder à ses propres utilisateurs.
 *
 * @param profils           profils Exploitation lus (super utilisateurs compris)
 * @param tabItems          onglets et sous-onglets de l'espace Exploitation ({ key, label, depth })
 * @param groups            groupes du menu (EXPLOITATION_MENU_GROUPS)
 * @param currentProfileId  profil de la personne connectée
 * @param onChanged         () => relire les profils
 * @param firstSuper        aucun super utilisateur encore : seulement la nomination du premier
 */
const SuperUtilisateursPanel = ({ profils = [], tabItems = [], groups = [], currentProfileId = null, onChanged, firstSuper = false, installRequired = false }) => {
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const repository = useMemo(() => createSuperUtilisateursRepository(supabase), []);
  const [candidate, setCandidate] = useState('');
  const [busy, setBusy] = useState(false);
  const [plafond, setPlafond] = useState(null);
  const [savedPlafond, setSavedPlafond] = useState(null);
  const [notInstalled, setNotInstalled] = useState(false);

  const supers = profils.filter(isSuperUserProfile);
  const others = profils.filter((profil) => !isSuperUserProfile(profil));

  const loadPlafond = useCallback(async () => {
    try {
      const value = await repository.loadPlafond();
      setPlafond(value);
      setSavedPlafond(value);
    } catch (error) {
      toast({ title: 'Chargement impossible', description: describeError(error, 'SuperUtilisateursPanel'), variant: 'destructive' });
    }
  }, [repository, toast]);
  useEffect(() => { if (!firstSuper) loadPlafond(); }, [loadPlafond, firstSuper]);

  const failed = (error) => {
    if (isSuperUsersNotInstalledError(error)) setNotInstalled(true);
    toast({ title: 'Action impossible', description: describeError(error, 'SuperUtilisateursPanel'), variant: 'destructive' });
  };

  // Création / modification d'un super utilisateur (fiche et compte de connexion).
  const [editing, setEditing] = useState(null); // { current, form }
  const [showPassword, setShowPassword] = useState(false);
  const openEditor = (profil = null) => {
    setShowPassword(false);
    setEditing({
      current: profil,
      form: profil
        ? { nom: profil.nom || '', prenom: profil.prenom || '', email: profil.email || '', telephone: profil.telephone || '', statut: profil.statut || 'Actif', password: '' }
        : EMPTY_FORM,
    });
  };
  const setField = (field, value) => setEditing((current) => ({ ...current, form: { ...current.form, [field]: value } }));
  const editorError = editing ? formError(editing.form, !editing.current) : null;
  const saveEditor = async () => {
    if (!editing || editorError) return;
    setBusy(true);
    try {
      const { notice } = await repository.saveSuperUser({ current: editing.current, ...editing.form });
      toast({
        title: editing.current ? 'Super utilisateur modifié' : 'Super utilisateur créé',
        description: notice || (editing.current ? nameOf({ ...editing.current, ...editing.form }) : 'Il peut se connecter avec son e-mail et le mot de passe initial.'),
        className: 'bg-success text-success-foreground',
      });
      setEditing(null);
      await onChanged?.();
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  };

  const promote = async () => {
    const profil = others.find((row) => String(row.id) === candidate);
    if (!profil) return;
    const self = String(profil.id) === String(currentProfileId);
    const ok = await confirm({
      title: 'Transférer en super utilisateur ?',
      description: self
        ? "Vous aurez un accès total et n'apparaîtrez plus dans Utilisateurs : seuls les super utilisateurs pourront voir, modifier ou retirer votre fiche."
        : `${nameOf(profil)} aura un accès total et n'apparaîtra plus dans Utilisateurs : seuls les super utilisateurs pourront voir, modifier ou retirer sa fiche.${firstSuper ? ` ${t('Vous ne verrez plus ce sous-onglet.')}` : ''}`,
      confirmLabel: 'Transférer',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await repository.setSuperUser(profil.id, true);
      toast({ title: 'Super utilisateur ajouté', description: nameOf(profil), className: 'bg-success text-success-foreground' });
      setCandidate('');
      await onChanged?.();
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  };

  const demote = async (profil) => {
    if (supers.length <= 1) {
      toast({ title: 'Dernier super utilisateur', description: 'Ajoutez un autre super utilisateur avant de retirer celui-ci.', variant: 'destructive' });
      return;
    }
    const self = String(profil.id) === String(currentProfileId);
    const ok = await confirm({
      title: 'Retirer ce super utilisateur ?',
      description: self
        ? 'Vous perdrez l’accès total et ce sous-onglet. Votre fiche rejoindra Utilisateurs avec ses droits actuels (au plus le plafond).'
        : `${nameOf(profil)} rejoindra Utilisateurs, avec des droits modifiables par le client.`,
      confirmLabel: 'Retirer',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await repository.setSuperUser(profil.id, false);
      toast({ title: 'Super utilisateur retiré', description: nameOf(profil) });
      await onChanged?.();
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  };

  const savePlafond = async () => {
    setBusy(true);
    try {
      await repository.savePlafond(plafond);
      setSavedPlafond(plafond);
      toast({ title: 'Plafond des droits enregistré', description: 'Le client ne peut plus accorder au-delà.', className: 'bg-success text-success-foreground' });
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  };

  const dirty = JSON.stringify(plafond) !== JSON.stringify(savedPlafond);

  if (installRequired) {
    return (
      <Card data-super-utilisateurs>
        <CardContent className="p-6">
          <EmptyState compact title="Super utilisateurs non installés" description="Appliquez (ou relancez) la migration 202612091200_super_utilisateurs.sql dans l’éditeur SQL de Supabase, puis rechargez la page." />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6" data-super-utilisateurs>
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2 text-primary"><Crown className="h-5 w-5" /> Super utilisateurs</CardTitle>
              <CardDescription>
                Accès total à l’application. Invisibles des utilisateurs du client : seuls les super utilisateurs voient, modifient ou retirent ces fiches (contrôlé par la base).
              </CardDescription>
            </div>
            {firstSuper ? null : (
              <Button type="button" className="shrink-0" onClick={() => openEditor()} disabled={busy}><Plus className="mr-2 h-4 w-4" />Créer</Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {notInstalled ? (
            <EmptyState compact plain title="Super utilisateurs non installés" description="Appliquez la migration 202612091200_super_utilisateurs.sql." />
          ) : null}
          {firstSuper ? (
            <p className="rounded-lg border border-info/30 bg-info-muted px-3 py-2 text-sm text-info-muted-foreground" data-premier-super>
              Aucun super utilisateur pour le moment. Nommez le premier (vous-même, par exemple) : ensuite, seuls les super utilisateurs verront ce sous-onglet et pourront en nommer d’autres.
            </p>
          ) : supers.length === 0 ? (
            <EmptyState compact plain icon={ShieldCheck} title="Aucun super utilisateur" description="Transférez un profil Exploitation ci-dessous." />
          ) : (
            <ul className="divide-y divide-border rounded-xl border" data-super-liste>
              {supers.map((profil) => (
                <li key={profil.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5" data-super={profil.id}>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground" translate="no">
                      {nameOf(profil)}
                      {String(profil.id) === String(currentProfileId) ? <span className="ml-2 text-xs font-normal text-muted-foreground">(vous)</span> : null}
                    </p>
                    <p className="truncate text-xs text-muted-foreground" translate="no">{profil.email}</p>
                  </div>
                  <StatusBadge tone={profil.statut === 'Actif' ? 'success' : 'neutral'}>{profil.statut || 'Actif'}</StatusBadge>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Modifier ${nameOf(profil)}`} onClick={() => openEditor(profil)} disabled={busy}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => demote(profil)} disabled={busy}>
                    <UserMinus className="mr-1.5 h-4 w-4" />Retirer
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <Combobox
                options={others.map((profil) => ({ value: String(profil.id), label: `${nameOf(profil)} · ${profil.email}` }))}
                value={candidate}
                onSelect={setCandidate}
                placeholder="Profil Exploitation à transférer"
                searchPlaceholder="Nom ou e-mail..."
                emptyText="Aucun profil Exploitation."
                disabled={busy}
              />
            </div>
            <Button type="button" onClick={promote} disabled={busy || !candidate}>
              <UserPlus className="mr-2 h-4 w-4" />Transférer en super utilisateur
            </Button>
          </div>
        </CardContent>
      </Card>

      {firstSuper ? null : (
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="text-primary">Droits accordables par le client</CardTitle>
              <CardDescription>
                Niveau maximal que les utilisateurs du client peuvent recevoir, onglet par onglet. Au-delà, le choix n’est plus proposé dans Utilisateurs et la base le refuse. Un sous-onglet ne dépasse jamais son onglet.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {plafond === null ? <p className="text-sm text-muted-foreground">Chargement…</p> : (
            <PlafondDroitsEditor
              tabItems={tabItems}
              groups={groups}
              value={plafond}
              onChange={setPlafond}
              dirty={dirty}
              busy={busy}
              onSave={savePlafond}
              onCancel={() => setPlafond(savedPlafond)}
            />
          )}
        </CardContent>
      </Card>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && !busy && setEditing(null)}>
        <DialogContent className="sm:max-w-lg" data-super-editeur>
          <DialogHeader>
            <DialogTitle>{editing?.current ? 'Modifier le super utilisateur' : 'Créer un super utilisateur'}</DialogTitle>
            <DialogDescription>
              {editing?.current
                ? 'Le mot de passe ne change que s’il est saisi. Les droits restent complets.'
                : 'Accès total à l’application ; invisible des utilisateurs du client. Le compte de connexion est créé avec ce mot de passe initial.'}
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="super-prenom">Prénom</Label>
                <Input id="super-prenom" value={editing.form.prenom} onChange={(event) => setField('prenom', event.target.value)} disabled={busy} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="super-nom">Nom</Label>
                <Input id="super-nom" value={editing.form.nom} onChange={(event) => setField('nom', event.target.value)} disabled={busy} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="super-email">E-mail de connexion</Label>
                <Input id="super-email" type="email" value={editing.form.email} onChange={(event) => setField('email', event.target.value)} disabled={busy} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="super-telephone">Téléphone</Label>
                <Input id="super-telephone" value={editing.form.telephone} onChange={(event) => setField('telephone', event.target.value)} disabled={busy} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="super-statut">Statut</Label>
                <Select value={editing.form.statut} onValueChange={(value) => setField('statut', value)} disabled={busy || String(editing.current?.id) === String(currentProfileId)}>
                  <SelectTrigger id="super-statut"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Actif">Actif</SelectItem>
                    <SelectItem value="Inactif">Inactif</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="super-password">{editing.current ? 'Nouveau mot de passe (facultatif)' : 'Mot de passe initial'}</Label>
                <PasswordInput id="super-password" value={editing.form.password} onChange={(event) => setField('password', event.target.value)} visible={showPassword} onVisibleChange={setShowPassword} autoComplete="new-password" disabled={busy} />
              </div>
              {editorError ? <p className="text-xs text-muted-foreground sm:col-span-2">{editorError}</p> : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditing(null)} disabled={busy}>Annuler</Button>
            <Button type="button" onClick={saveEditor} disabled={busy || Boolean(editorError)}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}{editing?.current ? 'Enregistrer' : 'Créer le super utilisateur'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default SuperUtilisateursPanel;
