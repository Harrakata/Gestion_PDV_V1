import { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, ChevronDown, ImagePlus, Loader2, Pencil, Plus, Star, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import EmptyState from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import StatusBadge from '@/components/ui/status-badge';
import { useToast } from '@/components/ui/use-toast';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import { ThemeToggle } from '@/components/parametres/SettingControls';
import { supabase } from '@/lib/supabaseClient';
import { describeError } from '@/lib/errors';
import { preparePhoto, releasePhoto } from '@/lib/photos';
import { STORAGE_BUCKET } from '@/lib/clientConfig';
import { isOriginalType, modeleError, sortTypes, typeError, typesOfModele } from '@/features/sousEnsembles/sousEnsemblesModel';
import { createSousEnsemblesRepository, isSousEnsemblesNotInstalledError } from '@/features/sousEnsembles/sousEnsemblesRepository';
import { notifyTerminalModelesUpdated } from '@/features/sousEnsembles/useTypesTerminal';

const EMPTY_MODELE = { id: null, nom: '', type_terminal: '2020', description: '', fabricant: '', reference_fabricant: '', photo_url: '', photo: null, types: [] };

/** Sous-ensembles d'un modèle encore utilisés par ses pièces ou modèles de sous-ensembles : { code: nombre }. */
const usageOf = (modele) => [...(modele?.pieces || []), ...(modele?.modelesSe || [])]
  .reduce((map, item) => ({ ...map, [item.sous_ensemble]: (map[item.sous_ensemble] || 0) + 1 }), {});

const ModelePhoto = ({ url, nom, className = 'h-12 w-12' }) => (url ? (
  <img src={url} alt={nom} className={`${className} shrink-0 rounded-lg border bg-card object-contain p-0.5`} />
) : (
  <span className={`${className} flex shrink-0 items-center justify-center rounded-lg border border-dashed bg-muted/40`} aria-hidden="true"><Boxes className="h-5 w-5 text-muted-foreground/60" /></span>
));

/**
 * Terminaux 20XX → Configuration → Modèles et sous-ensembles : catalogue des types de
 * sous-ensembles (les 13 d'origine et ceux ajoutés) et modèles de terminaux (leurs sous-ensembles).
 */
const ModelesSousEnsemblesPanel = ({ canWrite = true }) => {
  const { toast } = useToast();
  const { confirm, prompt } = useConfirm();
  const repository = useMemo(() => createSousEnsemblesRepository(supabase), []);
  const [data, setData] = useState(null);
  const [notInstalled, setNotInstalled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newType, setNewType] = useState('');
  const [draft, setDraft] = useState(null);
  const [openCompo, setOpenCompo] = useState(() => new Set());

  const load = useCallback(async () => {
    try {
      setData(await repository.load());
      setNotInstalled(false);
    } catch (error) {
      if (isSousEnsemblesNotInstalledError(error)) setNotInstalled(true);
      else toast({ title: 'Chargement impossible', description: describeError(error, 'ModelesSousEnsemblesPanel'), variant: 'destructive' });
    }
  }, [repository, toast]);
  useEffect(() => { load(); }, [load]);

  const run = async (action, success) => {
    setBusy(true);
    try {
      await action();
      if (success) toast({ title: success, className: 'bg-success text-success-foreground' });
      await load();
      notifyTerminalModelesUpdated();
      return true;
    } catch (error) {
      toast({ title: 'Action impossible', description: describeError(error, 'ModelesSousEnsemblesPanel'), variant: 'destructive' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (notInstalled) {
    return <Card><CardContent className="p-6"><EmptyState compact title="Modèles et sous-ensembles non installés" description="Appliquez la migration 202612101200_sous_ensembles_catalogue.sql." /></CardContent></Card>;
  }
  if (!data) return <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  const types = sortTypes(data.types);
  const addTypeError = newType ? typeError(newType, types) : null;

  const addType = async () => {
    if (typeError(newType, types)) return;
    if (await run(() => repository.addType(newType, types), 'Sous-ensemble ajouté au catalogue')) setNewType('');
  };
  const renameType = async (type) => {
    const libelle = await prompt({ title: 'Renommer le sous-ensemble', label: 'Nom', defaultValue: type.libelle, confirmLabel: 'Renommer' });
    if (!libelle || !libelle.trim() || libelle.trim() === type.libelle) return;
    await run(() => repository.updateType(type.code, { libelle: libelle.trim() }), 'Sous-ensemble renommé');
  };
  const deleteType = async (type) => {
    const ok = await confirm({ title: 'Supprimer ce sous-ensemble ?', description: `« ${type.libelle} » sera retiré du catalogue.`, confirmLabel: 'Supprimer' });
    if (ok) await run(() => repository.deleteType(type.code), 'Sous-ensemble supprimé');
  };

  const draftError = draft ? modeleError(draft, data.modeles) : null;
  const closeDraft = () => {
    releasePhoto(draft?.photo);
    setDraft(null);
  };
  const saveModele = async () => {
    if (draftError) return;
    const saved = await run(async () => {
      const photo_url = draft.photo ? await repository.uploadPhoto(draft.photo.blob, STORAGE_BUCKET) : draft.photo_url;
      await repository.saveModele({ ...draft, details: data.details ? { fabricant: draft.fabricant, reference_fabricant: draft.reference_fabricant, photo_url } : null });
    }, draft.id ? 'Modèle modifié' : 'Modèle créé');
    if (saved) closeDraft();
  };
  const choosePhoto = async (file) => {
    if (!file) return;
    try {
      const photo = await preparePhoto(file);
      setDraft((current) => {
        releasePhoto(current.photo);
        return { ...current, photo };
      });
    } catch (error) {
      toast({ title: 'Photo refusée', description: describeError(error, 'ModelesSousEnsemblesPanel'), variant: 'destructive' });
    }
  };
  const removePhoto = () => setDraft((current) => {
    releasePhoto(current.photo);
    return { ...current, photo: null, photo_url: '' };
  });
  const editModele = (modele) => setDraft({
    ...EMPTY_MODELE,
    id: modele.id,
    nom: modele.nom,
    type_terminal: modele.type_terminal || '2020',
    description: modele.description || '',
    fabricant: modele.fabricant || '',
    reference_fabricant: modele.reference_fabricant || '',
    photo_url: modele.photo_url || '',
    types: modele.types,
    usage: usageOf(modele),
  });
  const toggleCompo = (id) => setOpenCompo((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const deleteModele = async (modele) => {
    const ok = await confirm({ title: 'Supprimer ce modèle ?', description: `« ${modele.nom} » n'est utilisé par aucun terminal.`, confirmLabel: 'Supprimer' });
    if (ok) await run(() => repository.deleteModele(modele.id), 'Modèle supprimé');
  };
  // Un sous-ensemble encore utilisé par des pièces du modèle ne se retire pas (la base refuse aussi).
  const toggleDraftType = (code) => setDraft((current) => (current.types.includes(code) && current.usage?.[code] ? current : {
    ...current,
    types: current.types.includes(code) ? current.types.filter((item) => item !== code) : [...current.types, code],
  }));

  return (
    <div className="space-y-6" data-modeles-sous-ensembles>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-primary"><Boxes className="h-5 w-5" /> Catalogue des sous-ensembles</CardTitle>
          <CardDescription>Types de sous-ensembles utilisables sur les modèles de terminaux. Un type d’origine se désactive ; un type ajouté se supprime tant qu’aucun terminal ne l’utilise.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="divide-y divide-border rounded-xl border" data-catalogue>
            {types.map((type) => (
              <li key={type.code} className="flex flex-wrap items-center gap-2 px-3 py-2" data-type={type.code}>
                <span className={`min-w-0 flex-1 truncate text-sm ${type.actif ? 'text-foreground' : 'text-muted-foreground'}`}>{type.libelle}</span>
                {isOriginalType(type) ? <StatusBadge tone="neutral">D’origine</StatusBadge> : <span className="text-xs text-muted-foreground">{type.usage ?? 0} terminal(aux)</span>}
                {canWrite ? (
                  <>
                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Renommer ${type.libelle}`} onClick={() => renameType(type)} disabled={busy}><Pencil className="h-4 w-4" /></Button>
                    {!isOriginalType(type) ? (
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Supprimer ${type.libelle}`} onClick={() => deleteType(type)} disabled={busy || (type.usage ?? 0) > 0}><Trash2 className="h-4 w-4" /></Button>
                    ) : null}
                  </>
                ) : null}
                <ThemeToggle label={type.libelle} checked={type.actif !== false} disabled={busy || !canWrite} onChange={(actif) => run(() => repository.updateType(type.code, { actif }))} />
              </li>
            ))}
          </ul>
          {canWrite ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <Input value={newType} onChange={(event) => setNewType(event.target.value)} placeholder="Nouveau sous-ensemble (ex. Clavier)" aria-label="Nouveau sous-ensemble" disabled={busy} />
                {addTypeError ? <p className="mt-1 px-1 text-xs text-destructive">{addTypeError}</p> : null}
              </div>
              <Button type="button" onClick={addType} disabled={busy || !newType.trim() || Boolean(addTypeError)}><Plus className="mr-2 h-4 w-4" />Ajouter au catalogue</Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="text-primary">Modèles de terminaux</CardTitle>
              <CardDescription>Chaque modèle fixe les sous-ensembles d’un terminal ; pièces et modèles de sous-ensembles se rattachent ensuite à un ou plusieurs modèles. Le modèle par défaut est donné aux terminaux créés sans modèle.</CardDescription>
            </div>
            {canWrite ? <Button type="button" className="shrink-0" onClick={() => setDraft({ ...EMPTY_MODELE, types: types.filter((type) => type.actif !== false && isOriginalType(type)).map((type) => type.code) })} disabled={busy}><Plus className="mr-2 h-4 w-4" />Nouveau modèle</Button> : null}
          </div>
        </CardHeader>
        <CardContent>
          {data.modeles.length === 0 ? <EmptyState compact plain title="Aucun modèle" /> : (
            <ul className="divide-y divide-border rounded-xl border" data-modeles>
              {data.modeles.map((modele) => {
                const compoOpen = openCompo.has(modele.id);
                const identite = [modele.fabricant, modele.reference_fabricant].filter(Boolean).join(' · ');
                return (
                  <li key={modele.id} className="space-y-2 px-4 py-3" data-modele={modele.nom}>
                    <div className="flex items-start gap-3">
                      {data.details ? <ModelePhoto url={modele.photo_url} nom={modele.nom} /> : null}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="min-w-0 text-sm font-medium text-foreground" translate="no">{modele.nom}</span>
                          {modele.par_defaut ? <StatusBadge tone="info">Par défaut</StatusBadge> : null}
                          <span className="text-xs text-muted-foreground">Type {modele.type_terminal}</span>
                        </div>
                        {identite ? <p className="text-xs text-foreground" translate="no" data-modele-identite>{identite}</p> : null}
                        {modele.description ? <p className="line-clamp-2 text-xs text-muted-foreground">{modele.description}</p> : null}
                        <p className="text-xs text-muted-foreground">{modele.types.length ? typesOfModele(modele, types).map((type) => type.libelle).join(' · ') : '—'}</p>
                        <p className="text-xs text-muted-foreground">
                          {modele.terminaux} terminal(aux) · {modele.types.length} sous-ensemble(s)
                          {data.rattachements ? ` · ${modele.pieces.length} pièce(s) · ${modele.modelesSe.length} modèle(s) de sous-ensemble` : ''}
                        </p>
                      </div>
                      {canWrite ? (
                        <div className="flex shrink-0 items-center">
                          {!modele.par_defaut ? <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Modèle par défaut : ${modele.nom}`} title="Définir par défaut" onClick={() => run(() => repository.setDefaultModele(modele.id), 'Modèle par défaut modifié')} disabled={busy}><Star className="h-4 w-4" /></Button> : null}
                          <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Modifier ${modele.nom}`} onClick={() => editModele(modele)} disabled={busy}><Pencil className="h-4 w-4" /></Button>
                          <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Supprimer ${modele.nom}`} onClick={() => deleteModele(modele)} disabled={busy || modele.terminaux > 0 || modele.par_defaut}><Trash2 className="h-4 w-4" /></Button>
                        </div>
                      ) : null}
                    </div>
                    <button type="button" className="flex items-center gap-1 text-xs font-medium text-primary hover:underline" aria-expanded={compoOpen} onClick={() => toggleCompo(modele.id)}>
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${compoOpen ? 'rotate-180' : ''}`} />
                      {compoOpen ? 'Masquer la composition' : 'Voir la composition'}
                    </button>
                    {compoOpen ? (
                      <div className="grid gap-1.5 rounded-lg border bg-muted/20 p-2 sm:grid-cols-2" data-composition={modele.nom}>
                        {typesOfModele(modele, types).map((type) => {
                          const modelesSe = modele.modelesSe.filter((item) => item.sous_ensemble === type.code);
                          const pieces = modele.pieces.filter((item) => item.sous_ensemble === type.code);
                          return (
                            <div key={type.code} className="rounded-md bg-card px-2.5 py-1.5" data-composition-type={type.code}>
                              <p className="text-xs font-medium text-foreground">{type.libelle}</p>
                              {data.rattachements ? (
                                <p className="text-xs text-muted-foreground">
                                  {modelesSe.length ? <span translate="no">{modelesSe.map((item) => item.nom).join(', ')}</span> : 'Aucun modèle de sous-ensemble'}
                                  {' · '}{pieces.length} pièce(s)
                                </p>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(draft)} onOpenChange={(open) => !open && !busy && closeDraft()}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Modifier le modèle' : 'Nouveau modèle de terminal'}</DialogTitle>
            <DialogDescription>Identité du modèle, puis les sous-ensembles que portent ses terminaux.</DialogDescription>
          </DialogHeader>
          {draft ? (
            <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1" data-modele-editeur>
              <div className={data.details ? 'grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]' : ''}>
                {data.details ? (
                  <div className="space-y-1.5" data-modele-photo>
                    {draft.photo?.previewUrl || draft.photo_url ? (
                      <div className="relative">
                        <img src={draft.photo?.previewUrl || draft.photo_url} alt={draft.nom || 'Photo du modèle'} className="h-36 w-36 rounded-lg border bg-card object-contain p-1" />
                        <Button type="button" size="icon" variant="outline" className="absolute right-1 top-1 h-7 w-7" aria-label="Retirer la photo" onClick={removePhoto} disabled={busy}><X className="h-3.5 w-3.5" /></Button>
                      </div>
                    ) : (
                      <span className="flex h-36 w-36 items-center justify-center rounded-lg border border-dashed bg-muted/40" aria-hidden="true"><Boxes className="h-8 w-8 text-muted-foreground/50" /></span>
                    )}
                    <label className="flex w-36 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-primary/50 bg-primary/5 px-2 py-1.5 text-xs font-medium text-primary hover:bg-primary/10">
                      <ImagePlus className="h-3.5 w-3.5" />{draft.photo || draft.photo_url ? 'Changer la photo' : 'Ajouter une photo'}
                      <input type="file" accept="image/*" className="sr-only" aria-label="Photo du modèle" disabled={busy} onChange={(event) => { choosePhoto(event.target.files?.[0]); event.target.value = ''; }} />
                    </label>
                  </div>
                ) : null}
                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <div className="space-y-1">
                      <Label htmlFor="modele-nom">Nom du modèle</Label>
                      <Input id="modele-nom" value={draft.nom} onChange={(event) => setDraft({ ...draft, nom: event.target.value })} disabled={busy} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="modele-type">Type de terminal</Label>
                      <Input id="modele-type" value={draft.type_terminal} onChange={(event) => setDraft({ ...draft, type_terminal: event.target.value })} disabled={busy} />
                    </div>
                  </div>
                  {data.details ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="modele-fabricant">Fabricant</Label>
                        <Input id="modele-fabricant" value={draft.fabricant} onChange={(event) => setDraft({ ...draft, fabricant: event.target.value })} disabled={busy} />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="modele-reference">Référence fabricant</Label>
                        <Input id="modele-reference" value={draft.reference_fabricant} onChange={(event) => setDraft({ ...draft, reference_fabricant: event.target.value })} disabled={busy} />
                      </div>
                    </div>
                  ) : null}
                  <div className="space-y-1">
                    <Label htmlFor="modele-description">Description</Label>
                    <textarea id="modele-description" rows={2} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} disabled={busy} />
                  </div>
                </div>
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Sous-ensembles ({draft.types.length})</p>
                <div className="grid gap-1 rounded-lg border p-2 sm:grid-cols-2" data-modele-types>
                  {types.filter((type) => type.actif !== false || draft.types.includes(type.code)).map((type) => {
                    const used = draft.types.includes(type.code) ? draft.usage?.[type.code] || 0 : 0;
                    return (
                      <label key={type.code} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted/50" title={used ? `Utilisé par ${used} pièce(s) ou modèle(s) de ce modèle` : undefined}>
                        <input type="checkbox" className="h-4 w-4 rounded border-input" checked={draft.types.includes(type.code)} onChange={() => toggleDraftType(type.code)} disabled={busy || used > 0} />
                        <span className="min-w-0 flex-1 truncate">{type.libelle}</span>
                        {used ? <span className="text-xs text-muted-foreground">{used}</span> : null}
                      </label>
                    );
                  })}
                </div>
                {draft.usage && Object.keys(draft.usage).length ? <p className="text-xs text-muted-foreground">Un sous-ensemble utilisé par des pièces ou des modèles de ce modèle ne peut pas être retiré.</p> : null}
              </div>
              {draftError ? <p className="text-xs text-muted-foreground">{draftError}</p> : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeDraft} disabled={busy}>Annuler</Button>
            <Button type="button" onClick={saveModele} disabled={busy || Boolean(draftError)}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Enregistrer le modèle</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ModelesSousEnsemblesPanel;
