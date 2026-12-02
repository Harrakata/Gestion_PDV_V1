export const normalizeAssistantText = (value) => String(value ?? '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// keywords : mots français puis anglais (recherche dans les deux langues).
// Documentation métier commune au guide hors ligne et au contexte de l'agent.
export const ASSISTANT_GUIDES = [
  {
    id: 'navigation', title: 'Menus et espaces', keywords: 'menu onglet espace navigation trouver ouvrir utiliser application aide workspace tab find open use help',
    tabs: [],
    text: "Le menu Espaces donne accès aux espaces Exploitation, Chef d'agence, Chef de secteur, Guichetière, Technicien et Direction. Chaque espace possède sa propre connexion. Les onglets proposés dépendent du profil connecté et des fonctionnalités activées. Dans l'Espace Exploitation, le menu est regroupé en Suivi et Gestion, Suivi et maintenance Terminaux (Maintenance Terminaux, Point de Vente Mobi), Gestion du Personnel, Gestion Référentiel et Configuration. La barre de recherche en haut de l'écran retrouve une page même si son groupe est replié. Un menu absent peut être désactivé ou non autorisé : demandez une vérification à un administrateur.",
  },
  {
    id: 'droits', title: 'Droits et lecture seule', keywords: 'droit permission profil lecture seule ecriture autorisation desactive acces bouton absent right rights access write read only disabled missing button',
    tabs: ['profils-exploitation'],
    text: "Les accès sont définis par espace, onglet et sous-onglet. Aucun accès masque ou bloque la fonction ; Lecture permet de consulter ; Écriture permet les opérations proposées par la page. Les fonctionnalités globales peuvent aussi désactiver un espace ou un menu. Dans Profil et Fonctionnalité, l'onglet Utilisateurs règle les droits de chaque personne d'un espace et l'onglet Profils Utilisateurs les profils types à leur appliquer. Chaque ligne indique le nombre d'onglets en lecture et en écriture sur le total des onglets réglables, rapports Power BI compris ; Voir les accès en donne la liste. Un changement de droits s'applique sans reconnexion, au retour sur l'application. L'assistant ne modifie jamais ces droits.",
  },
  {
    id: 'agences', title: 'Agences et rattachements', keywords: 'agence region secteur code pdv adresse rattachement nom referentiel branch branches address attachment name',
    tabs: ['agences', 'mes-guichetieres'],
    text: "La fiche Agence contient le nom, le code PDV, l'adresse, la région, le secteur et le nombre de terminaux déclaré. Le nombre déclaré ne prouve pas que tous les terminaux sont enregistrés ou disponibles. Une fiche courante du référentiel ne signifie pas que l'agence est ouverte en temps réel. Pour son état opérationnel, consulter les statuts des terminaux et leur suivi maintenance. Les filtres région, secteur et agence permettent de préciser le périmètre.",
  },
  {
    id: 'terminaux', title: 'États des terminaux', keywords: 'terminal terminaux etat statut actif inactif panne hors service maintenance parc reference terminals status active faulty out of service fleet',
    tabs: ['maintenance-terminaux', 'maintenance', 'points-vente-mobi'],
    text: "Le statut enregistré d'un terminal décrit sa situation dans le référentiel : par exemple Actif, Inactif, En maintenance ou Hors service, selon le parc concerné. Le suivi préventif est distinct du statut matériel : un terminal actif peut nécessiter un entretien. Les terminaux Mobi ont leur propre référentiel ; ne pas confondre un terminal Mobi avec un terminal du parc maintenance. Un statut enregistré n'est pas une mesure de disponibilité en direct.",
  },
  {
    id: 'maintenance', title: 'Maintenance préventive et curative', keywords: 'maintenance preventive curative suivi a jour retard intervention sous ensemble 30 jours corrective tracking overdue intervention sub-assembly days',
    tabs: ['maintenance-terminaux', 'maintenance'],
    text: "La maintenance préventive vise l'entretien ; la curative traite un incident. Le suivi existant vérifie la date de la dernière intervention non annulée pour chaque sous-ensemble suivi : au-delà de 30 jours, en l'absence d'intervention ou de date exploitable, il demande une préventive. Tous les sous-ensembles suivis doivent être à jour pour que le terminal soit à jour. Ce suivi par date ne prouve pas à lui seul qu'une réparation est terminée. Les interventions ont leur propre statut : En cours, Terminée ou Annulée.",
  },
  {
    id: 'prediction', title: 'Risque agence et maintenance prédictive', keywords: 'prediction predictive risque score indice critique priorite centre actions risk index priority action centre',
    tabs: ['centre-operationnel'],
    text: "Le Centre d'actions opérationnel rassemble l'assistant salaire/caisse, les imports et notifications, les actions et risques, la maintenance et la cartographie. Le score agence classe les signaux à traiter. L'indice de maintenance combine notamment le suivi préventif, les interventions curatives récentes, les tickets et le statut terminal. C'est un indicateur de priorisation, pas une probabilité certifiée ni une panne garantie. Vérifier les signaux et le dernier suivi avant de planifier une intervention.",
  },
  {
    id: 'salaire', title: 'Rapprochement salaire/caisse', keywords: 'salaire caisse versement rapprochement ecart manque surplus prepose montant verse salary cash remittance reconciliation variance shortage clerk amount',
    tabs: ['centre-operationnel', 'chiffres-daffaires', 'etat-caisse'],
    text: "Dans Assistant salaire/caisse, choisir le mois puis rechercher un nom, un code préposé, une agence, une région ou un secteur. Les filtres avancés combinent géographie, identification, sources et montants. À verser = montant enregistré - annulations - gains payés + avances - retraits. Écart = versé - à verser : négatif signifie manque, positif signifie surplus. Ce solde de caisse n'est pas le salaire net. Les totaux suivent les filtres. Déplier une ligne pour le calcul ou ouvrir le préposé pour son détail. Un préposé non identifié n'a pas de correspondance nominative exploitable dans le référentiel.",
  },
  {
    id: 'csv', title: 'Import et export CSV', keywords: 'csv import exporter fichier colonnes entetes erreur point virgule separateur file columns headers error semicolon',
    tabs: ['agences', 'guichetieres', 'techniciens', 'points-vente-mobi', 'secteurs'],
    text: "Dans les pages de référentiel, Exporter (CSV) permet de récupérer les colonnes attendues. Avant un import, conserver leurs noms exacts et vérifier les champs obligatoires. Le lecteur mutualisé reconnaît notamment la virgule, le point-virgule et la tabulation. Un message Colonnes manquantes indique une différence d'en-têtes ou de format. Vérifier aussi les codes et les rattachements. L'import exige un droit d'écriture. Les imports journalisés se consultent dans Activités et Audit.",
    steps: ["Exporter un fichier depuis le référentiel concerné et conserver une copie de sauvegarde.", "Préparer les lignes avec les en-têtes exacts ; conserver les codes comme du texte pour préserver les zéros initiaux.", "Choisir Importer (CSV) dans le même référentiel et sélectionner le fichier.", "Lire le résultat et les erreurs avant de recommencer ; contrôler les lignes déjà importées.", "Vérifier les fiches obtenues et, si disponible, le journal d'audit."],
  },
  {
    id: 'offline', title: 'Mode hors ligne et synchronisation', keywords: 'offline hors ligne synchronisation synchro attente reseau erreur sync pending network error',
    tabs: ['activites-et-audit'],
    text: "L'indicateur de synchronisation affiche les opérations en attente, les erreurs et la reprise de synchronisation. Seules les opérations prises en charge par le mode hors ligne peuvent être mises en file. Une saisie en attente n'est pas encore confirmée par le serveur. Reconnecter l'appareil puis vérifier l'indicateur ; les erreurs détaillées se consultent dans Activités et Audit, Santé synchro. Les consultations de données par l'IA nécessitent une connexion ; le guide intégré reste disponible.",
  },
  {
    id: 'tickets', title: 'Tickets et incidents', feature: 'tickets-incidents', keywords: 'ticket incident signaler probleme priorite sla delai alerte report problem fault delay alert',
    tabs: ['tickets'],
    text: "Dans Tickets / Incidents, renseigner le problème, l'agence ou le terminal concerné et la priorité, joindre si besoin jusqu'à 4 photos, puis suivre le statut. Guichetières, chefs d'agence et techniciens peuvent signaler un incident ; un technicien voit les tickets qui lui sont assignés et ceux qu'il a signalés. Le Centre d'actions met en avant certains tickets actifs dépassant le délai cible et les incidents prioritaires. Consulter le ticket pour connaître les éléments et le délai applicables. L'assistant peut orienter vers le menu ; il ne crée ni ne clôture un ticket.",
  },
  {
    id: 'planning', title: 'Planning et pointage', keywords: 'planning presence pointage gps geolocalisation absence conge horaires schedule attendance clock geolocation leave hours',
    tabs: ['mon-planning', 'planning', 'etat-planning-general', 'suivi-pointage', 'mes-pointages', 'pointages'],
    text: "Le planning indique les affectations prévues ; le pointage enregistre la présence. Ces deux informations ne sont pas équivalentes. Pour pointer, autoriser la géolocalisation et vérifier le site ou l'agence concernée. Un pointage refusé ou non vérifié doit être contrôlé dans le suivi GPS. Les demandes d'absence possèdent un circuit de validation distinct : une demande ne vaut pas automatiquement une absence approuvée.",
  },
  {
    id: 'paiement', title: 'Circuit des paiements de gain', feature: 'paiement-gros-gain', keywords: 'paiement gain validation autorisation directeur chef demande paye win payout payment approval authorisation director manager request paid',
    tabs: ['autorisation-paiement-gain', 'paiement-gros-gain', 'paiement', 'paiements'],
    text: "Une demande de paiement suit le circuit de validation configuré pour le client. L'étape courante et le statut de la demande déterminent l'action attendue. Une autorisation de paiement ne signifie pas que le paiement final a été effectué : celui-ci doit être confirmé par l'acteur habilité. Par sécurité, la page Paiement Gros Gain de l'agence n'affiche aucune liste : une demande n'apparaît qu'après saisie de son code et du numéro du ticket gagnant, les deux devant correspondre. L'espace Chef d'agence garde les listes complètes. L'assistant ne valide, ne refuse et ne confirme aucun paiement.",
    steps: ["Ouvrir Paiement Gros Gain, onglet Demande pour le suivi ou Autorisation pour payer.", "Saisir le code de la demande (PGG-…) et le numéro du ticket présenté par le parieur, puis Afficher la demande.", "Si l'autorisation est reçue, contrôler le montant et le gagnant, puis Confirmer le paiement final ; une demande déjà payée s'affiche en lecture.", "Choisir Fermer pour masquer la demande avant de laisser l'appareil."],
  },
  {
    id: 'connexion', title: 'Se connecter et retrouver son accès', keywords: 'connexion connecter session identifiant email mot passe oublie compte bloque sign in login session password forgotten account locked', tabs: [],
    text: "Chaque espace possède sa connexion. Une fiche métier et un compte d'accès sont distincts ; une fiche existante ne garantit pas un accès actif. Sur téléphone, la connexion par empreinte ou visage peut s'ajouter au mot de passe, qui reste toujours valable. Ne communiquez jamais votre mot de passe dans l'assistant.",
    steps: ["Ouvrir l'espace correspondant à votre fonction.", "Utiliser les identifiants de ce compte, puis vérifier le message affiché en cas de refus.", "Si un lien de réinitialisation vous a été envoyé par e-mail, l'ouvrir et choisir un nouveau mot de passe.", "Si le compte reste bloqué, demander à l'administrateur de contrôler son statut et son association à la fiche métier."],
  },
  {
    id: 'creer-agence', title: 'Créer ou modifier une agence', keywords: 'creer ajouter nouvelle modifier agence fiche enregistrer create add new edit branch record save', tabs: ['agences'],
    text: "La création et la modification demandent un droit d'écriture sur Agences. Modifier le nombre déclaré de terminaux ne crée pas de terminal dans le parc.",
    steps: ["Dans Agences, rechercher d'abord le nom ou le code PDV pour éviter un doublon.", "Choisir Ajouter une Agence ou le crayon de la fiche existante.", "Renseigner le nom, le code PDV, l'adresse, la région et, s'il est activé, le secteur. Vérifier le nombre de terminaux et l'attributeur.", "Vérifier les coordonnées GPS si elles sont renseignées ; Utiliser ma position doit être employé depuis l'agence.", "Valider avec Ajouter ou Sauvegarder, puis vérifier la fiche dans la liste."],
  },
  {
    id: 'regions', title: 'Vérifier une région ou un secteur', keywords: 'region secteur ancien nom obsolete renommer referentiel rattachement sector old name outdated rename', tabs: ['regions', 'secteurs', 'agences'],
    text: "Les régions et secteurs proviennent du référentiel. Un ancien libellé dans un rapport peut aussi correspondre à une affectation historique ; ne remplacez pas les données passées sans vérifier la période.",
    steps: ["Contrôler le nom courant dans Régions puis le rattachement du secteur, si le niveau secteur est activé.", "Ouvrir la fiche de l'agence et vérifier la région et le secteur sélectionnés.", "Comparer le mois du rapport et l'historique de la fiche.", "Actualiser la vue et réexaminer les filtres. Si l'écart persiste, transmettre le code PDV, la période et le libellé concerné à l'administrateur."],
  },
  {
    id: 'guichetieres', title: 'Créer ou retrouver une guichetière', keywords: 'guichetiere creer ajouter retrouver nom prenom matricule prepose fiche cashier create find first last name staff number', tabs: ['guichetieres', 'mes-guichetieres'],
    text: "La fiche nominative permet de relier une personne à son matricule, son code préposé et son agence. Vérifier les identifiants avant toute création pour éviter de dédoubler une personne. Dans l'espace Chef d'agence, Mes Guichetières liste l'équipe de l'agence avec son téléphone et sa disponibilité ; l'état de caisse de l'agence se trouve dans Etat comptable.",
    steps: ["Dans Guichetières, rechercher la personne par nom ou identifiant.", "Avec un droit d'écriture, ouvrir Ajouter une Guichetière ou modifier la fiche trouvée.", "Vérifier le nom, le prénom, les identifiants, l'agence assignée et la disponibilité.", "Enregistrer puis vérifier le rattachement. Pour un changement d'agence daté, consulter l'historique des affectations."],
  },
  {
    id: 'affectation', title: 'Changer une affectation avec sa date', keywords: 'affectation muter mutation transfert changer agence guichetiere historique date effet assignment transfer change branch cashier history effective date', tabs: ['guichetieres'],
    text: "Une affectation doit être cohérente avec sa date d'effet. L'historique permet de distinguer la situation courante des périodes précédentes.",
    steps: ["Dans Guichetières, rechercher la personne puis ouvrir Historique des affectations.", "Dans Changer l'affectation, sélectionner Nouvelle agence.", "Renseigner la Date d'effet puis choisir Valider le changement.", "Contrôler l'entrée courante et les dates dans l'historique. Cette opération nécessite un droit d'écriture."],
  },
  {
    id: 'recherche', title: 'Retrouver des données avec les filtres', keywords: 'recherche rechercher filtrer filtres liste vide aucun resultat periode date mois tri search filter empty list no result period month sort', tabs: ['centre-operationnel', 'agences', 'chiffres-daffaires'],
    text: "Les filtres se cumulent : une bonne recherche peut ne rien afficher si la période ou un autre filtre exclut le résultat. Une liste vide ne prouve pas que la donnée n'existe pas.",
    steps: ["Vérifier l'espace, l'onglet et la période sélectionnés.", "Réinitialiser les filtres disponibles, puis rechercher un identifiant précis : code PDV, code préposé ou référence terminal.", "Ajouter progressivement la région, le secteur, l'agence ou le statut selon les contrôles de la page.", "Vérifier le compteur, le défilement ou la pagination de la liste.", "Si le résultat reste absent, faire vérifier le périmètre de vos droits et la présence des données sur cette période."],
  },
  {
    id: 'prepose-inconnu', title: 'Comprendre un préposé non identifié', keywords: 'prepose non identifie inconnu nom prenom manquant agence na correspondance unidentified unknown clerk name missing match', tabs: ['centre-operationnel', 'guichetieres', 'chiffres-daffaires'],
    text: "Préposé non identifié signifie qu'aucune correspondance nominative exploitable n'a été trouvée. Ce n'est pas une preuve d'absence de versement ou d'erreur de la personne.",
    steps: ["Noter le code préposé et la période affichés dans le rapprochement.", "Rechercher ce code dans le référentiel Guichetières et comparer le nom et le prénom.", "Vérifier l'agence et l'historique d'affectation à la date concernée.", "Faire corriger la fiche ou la source erronée par une personne habilitée, puis actualiser le rapprochement. Ne pas créer une personne uniquement pour faire disparaître le libellé."],
  },
  {
    id: 'objectifs', title: 'Consulter et répartir un objectif', keywords: 'objectif objectifs repartir repartition cible mensuel annuel performance target targets allocate yearly monthly', tabs: ['chiffres-daffaires'],
    text: "Un objectif est lié à un indicateur, une période et un périmètre. La cible, la valeur réalisée et l'atteinte sont des informations différentes.",
    steps: ["Dans la vue des salaires, choisir la période puis ouvrir Objectifs.", "Vérifier l'indicateur, les cibles et le périmètre de l'objectif concerné.", "Utiliser Répartir lorsqu'il est proposé et que vos droits permettent la modification.", "Contrôler les cibles de chaque entité et le total avant d'enregistrer.", "Revenir au récapitulatif pour comparer les cibles aux réalisations de la même période."],
  },
  {
    id: 'reparation', title: 'Suivre une réparation et ses pièces', keywords: 'reparation atelier piece rechange defectueux stock devis equipement repair workshop part spare faulty quote equipment', tabs: ['maintenance-terminaux', 'maintenance'],
    text: "Le suivi d'une intervention, le statut du terminal et les mouvements de pièces sont distincts. Une pièce en stock ne prouve pas qu'elle a été installée.",
    steps: ["Identifier la référence du terminal et le sous-ensemble concerné.", "Dans Maintenance Terminaux, consulter Réparation puis le sous-onglet disponible : Atelier, Stock Défectueux, Pièces détachées ou Devis pièces.", "Consulter la description, la procédure et les pièces associées au dossier.", "Après l'opération terrain, faire mettre à jour le dossier et le statut par la personne habilitée, puis vérifier le suivi maintenance."],
  },
  {
    id: 'terminal-assemble', title: 'Affecter un terminal déjà assemblé', keywords: 'terminal assemble stock assigner affecter agence configuration mac adresse ip sous ensemble assembled assign branch address', tabs: ['maintenance-terminaux'],
    text: "Un terminal assemblé regroupe une référence terminal et les références de ses sous-ensembles. Disponible signifie qu'il peut être affecté ; Assigné signifie qu'il est déjà rattaché à un terminal ou une agence. Les sous-ensembles montés restent identifiables dans le stock des sous-ensembles. Une affectation ne doit pas créer une seconde référence pour le même équipement.",
    steps: ["Dans Maintenance Terminaux, ouvrir Configuration puis Configuration Terminaux.", "Sélectionner la région, le secteur et l'agence ; vérifier la capacité restante de l'agence.", "Choisir Assigner un terminal assemblé, puis sélectionner une référence marquée Disponible.", "Contrôler le type de terminal, la position au guichet et l'adresse IP demandée.", "Enregistrer et vérifier que le terminal passe à Assigné et que ses sous-ensembles sont rattachés au terminal configuré."],
  },
  {
    id: 'diagnostic-guide', title: 'Utiliser le diagnostic guidé', keywords: 'diagnostic guide symptome controle action documentation panne piece procedure test guided diagnosis symptom check part procedure', tabs: ['maintenance-terminaux'],
    text: "Le diagnostic guidé s'appuie sur le modèle du sous-ensemble, les pannes connues, les contrôles configurés et la documentation des pièces. Il aide à ordonner les vérifications ; il ne remplace pas la validation du technicien. Une panne déclarée est un signal initial, pas un diagnostic confirmé.",
    steps: ["Dans Réparation, sélectionner une seule ligne de sous-ensemble à traiter.", "Ouvrir Diagnostiquer et choisir le symptôme correspondant ; la panne déclarée est proposée en priorité lorsqu'elle est reconnue.", "Effectuer les contrôles dans l'ordre et cocher uniquement ceux réellement réalisés.", "Consulter Documentation pour la description de la pièce et la procédure disponible.", "Indiquer Nettoyer ou Remplacer pour les pièces traitées, puis passer le sous-ensemble en test lorsque les contrôles requis sont terminés."],
  },
  {
    id: 'stocks-maintenance', title: 'Comprendre les stocks de maintenance', keywords: 'stock maintenance sous ensemble piece disponible assigne defectueux repare doublon mouvement quantite seuil sub-assembly part available assigned faulty repaired movement quantity threshold', tabs: ['maintenance-terminaux'],
    text: "Les stocks de maintenance distinguent le matériel disponible, assigné, défectueux, en réparation et réparé. Une même référence physique ne doit apparaître qu'une fois parmi les dossiers actifs. Le catalogue décrit les pièces ; le stock indique leurs quantités et mouvements. Un sous-ensemble intégré à un terminal assemblé reste suivi par sa référence, mais il n'est pas disponible pour une autre affectation.",
    steps: ["Rechercher d'abord la référence exacte dans Gestion de sous-ensembles et dans Stock Défectueux.", "Vérifier le statut, le terminal associé, l'agence de provenance et l'intervention active avant toute création.", "Pour une pièce détachée, contrôler le stock disponible et le seuil d'alerte avant de confirmer un remplacement.", "Après réparation ou test, mettre à jour le dossier existant au lieu d'ajouter une seconde ligne.", "Contrôler l'historique de mouvement lorsque la quantité ou l'état ne correspond pas au matériel physique."],
  },
  {
    id: 'rapports-export', title: 'Préparer un rapport ou un export', keywords: 'rapport export word pdf imprimer csv filtre periode donnees document report print filter period data', tabs: ['rapports', 'centre-operationnel', 'activites-et-audit'],
    text: "Un rapport reprend le périmètre, la période et les filtres actifs au moment de sa génération. Avant un export Word, PDF, impression ou CSV, vérifier le compteur de lignes et les filtres visibles. Un export vide ou incomplet provient souvent d'une période, d'un périmètre ou d'un droit de lecture trop restrictif.",
    steps: ["Choisir la période et le périmètre géographique attendus.", "Réinitialiser les filtres inutiles, puis appliquer seulement ceux nécessaires.", "Comparer le compteur affiché avec le volume attendu et ouvrir quelques lignes de contrôle.", "Lancer l'export dans le format adapté : CSV pour retraiter les données, Word ou PDF pour un document figé.", "Conserver la période et les filtres avec le fichier afin de rendre le résultat vérifiable."],
  },
  {
    id: 'cartographie', title: 'Lire la cartographie opérationnelle', keywords: 'carte cartographie localisation gps coordonnees position agence localisee map location coordinates branch', tabs: ['centre-operationnel', 'agences'],
    text: "La cartographie présente les agences et leur suivi opérationnel. Une localisation absente ou à préciser n'indique pas que l'agence est inactive.",
    steps: ["Ouvrir Centre d'actions opérationnel puis Cartographie.", "Rechercher l'agence par nom, code ou adresse ; ajuster les filtres de région et d'état.", "Consulter les informations de l'agence et les signaux de maintenance associés.", "Pour une position incorrecte, faire vérifier les coordonnées de la fiche Agence. Ne pas utiliser la position de votre appareil si vous n'êtes pas sur le site concerné."],
  },
  {
    id: 'notifications', title: 'Consulter les alertes et notifications', keywords: 'notification alerte escalade relance message rappel retard reminder message follow-up', tabs: ['notifications-exploitation', 'centre-operationnel'],
    text: "Les notifications attirent l'attention sur une information ou une action attendue. Lire une notification ne résout pas le dossier métier associé.",
    steps: ["Dans le Centre d'actions, consulter Imports & notifications et les alertes à relancer.", "Vérifier la référence, l'ancienneté et le statut du dossier avant de relancer.", "Ouvrir le dossier ou le menu de notifications autorisé pour examiner les détails.", "Après traitement, contrôler le statut du dossier source. Les envois et réglages de notifications demandent les droits correspondants."],
  },
  {
    id: 'audit', title: 'Retrouver une modification ou un import', keywords: 'audit journal historique trace auteur modification import erreur reprise log history trace author change error replay', tabs: ['activites-et-audit'],
    text: "Le journal d'audit conserve les événements pris en charge par la journalisation. L'absence d'événement n'est pas une preuve qu'aucune modification n'a eu lieu.",
    steps: ["Ouvrir Activités et Audit avec un profil autorisé.", "Filtrer par espace, par personne, par action ou par période, puis rechercher l'entité ou l'opération concernée.", "Comparer le résultat et les détails avec la fiche ou le fichier d'origine.", "Avant de rejouer un import, vérifier les lignes déjà présentes pour éviter des doublons. En cas d'erreur de synchronisation, consulter Santé synchro."],
  },
  {
    id: 'mobi', title: 'Distinguer point de vente et terminal Mobi', keywords: 'mobi point vente vendeur terminal affectation appareil point sale seller device assignment', tabs: ['points-vente-mobi', 'mes-points-vente-mobi'],
    text: "Le point de vente décrit une implantation et ses rattachements ; le terminal Mobi décrit un appareil. Les deux référentiels ne sont pas interchangeables.",
    steps: ["Rechercher le point de vente par son code dans Point de Vente Mobi ou la vue de votre espace.", "Vérifier ses rattachements géographiques et la personne associée.", "Pour un problème d'appareil, consulter sa référence et son statut dans le référentiel des terminaux Mobi, si autorisé.", "Faire corriger le bon référentiel par une personne habilitée plutôt que créer un second point de vente."],
  },
  {
    id: 'cloture-caisse', title: 'Déclarer sa caisse du soir', feature: 'cloture-caisse',
    keywords: 'cloture caisse declarer montant remis soir ecart justifier justification motif guichetiere versement cash closing declare amount handed over evening variance justify reason cashier',
    tabs: ['cloture-caisse'],
    text: "Chaque soir, la guichetière déclare le montant qu'elle remet à son chef d'agence. Elle peut corriger sa déclaration tant que le chef ne l'a pas reçue. Après l'import de l'état du système, l'écart apparaît : montant reçu moins montant dû. Un écart au-delà de la tolérance doit être justifié ; le chef d'agence valide ou refuse la justification, et sa décision est définitive. Un jour avec des opérations mais sans déclaration apparaît « Non déclarée ».",
    steps: ["Ouvrir Clôture de caisse.", "Vérifier la date de la caisse, saisir le montant remis en chiffres et, si besoin, un commentaire.", "Choisir Déclarer : la ligne apparaît « À recevoir » dans Mes clôtures.", "Après l'import de l'état du système, consulter l'écart de la journée.", "Si l'état est « Écart à justifier », choisir Justifier, sélectionner le motif et expliquer ce qui s'est passé."],
  },
  {
    id: 'cloture-caisse-chef', title: 'Recevoir les caisses et traiter les écarts', feature: 'cloture-caisse',
    keywords: 'cloture caisse recevoir reception montant recu ecart trancher valider refuser non declaree recidive ecarts repetes tolerance chef agence secteur cash closing receive received variance decide accept reject undeclared repeated',
    tabs: ['clotures-caisse', 'caisse', 'chiffres-daffaires'],
    text: "Le chef d'agence confirme le montant réellement reçu : il devient le versement du jour et remplace celui déjà saisi pour ce jour. L'écran signale les guichetières qui ont des opérations sans clôture. Le montant dû suit la règle : enregistré - annulé - gains payés + avances - retraits. Le chef de secteur consulte les clôtures de son secteur sans les modifier. Le chef de secteur et l'Exploitation sont alertés des écarts négatifs répétés ; le seuil, la période et la tolérance se règlent dans Paramètres, Clôture de caisse.",
    steps: ["Ouvrir Clôtures de caisse ; le filtre « À traiter » s'affiche par défaut.", "Pour une ligne « À recevoir », choisir Recevoir, contrôler le montant puis Confirmer.", "Pour une ligne « Non déclarée », choisir Saisir et indiquer le montant effectivement reçu.", "Après l'import de l'état du système, choisir Enregistrer les écarts pour figer les écarts des caisses reçues.", "Pour une « Justification à valider », choisir Trancher, lire le motif puis Valider ou Refuser. La décision est définitive.", "Consulter Par guichetière et Écarts répétés pour repérer les situations à suivre."],
  },
  {
    id: 'etat-comptable', title: 'État comptable selon votre espace', feature: 'ccope',
    keywords: 'etat comptable operateur ccope chiffre affaires salaire versement mensuel quotidien detaille caisse perimetre agence secteur region accounting report turnover salary remittance monthly daily scope branch sector region',
    tabs: ['chiffres-daffaires'],
    text: "L'État comptable réunit l'état opérateur quotidien, la vue mensuelle avec les salaires et l'état de caisse, la performance et l'état opérateur détaillé. Son périmètre suit l'espace : l'Exploitation voit tout le réseau, le directeur régional sa région, le chef de secteur les agences de son secteur, le chef d'agence son agence. Le chef d'agence peut saisir les versements et les objectifs de son agence ; le chef de secteur consulte sans modifier. La synchronisation de l'état du système et le rapport Power BI national restent à l'Exploitation.",
    steps: ["Ouvrir Etat comptable.", "Choisir la vue : Détail quotidien ou Vue mensuelle / Salaire guichetière.", "Régler la période, puis les filtres proposés dans votre périmètre.", "Dans la vue mensuelle, ouvrir État de Caisse pour le document de l'agence, du secteur ou de la région.", "Comparer les cibles et le réalisé de la même période dans Objectifs ou dans Performance."],
  },
  {
    id: 'performance', title: 'Lire la performance (cible et réalisé)', feature: 'ccope',
    keywords: 'performance classement atteinte objectif realise assiduite presence top flop ranking achievement target actual attendance',
    tabs: ['chiffres-daffaires', 'performance'],
    text: "Performance compare, pour un mois, le chiffre d'affaires réalisé et son objectif, les versements et l'assiduité (jours pointés sur jours planifiés), par agence ou par guichetière. Le classement reste dans le périmètre de votre espace. Une atteinte vide signifie qu'aucun objectif n'est défini pour cette période ; une assiduité vide, qu'aucun jour n'est planifié.",
  },
  {
    id: 'absences', title: "Demander ou valider une absence", feature: 'demandes-absence',
    keywords: 'absence conge maladie demande valider approuver refuser annuler creneau leave sick request approve reject cancel slot',
    tabs: ['demandes-absence', 'absences'],
    text: "Une demande d'absence précise le type, le créneau et les dates. Les demandes des guichetières sont validées par leur chef d'agence ; celles des techniciens par l'Exploitation. Une demande en attente n'est pas une absence approuvée. Une demande refusée affiche le commentaire du valideur.",
    steps: ["Ouvrir Demandes d'absence puis choisir Nouvelle demande.", "Choisir le type, le créneau et les dates, ajouter un motif si nécessaire, puis Envoyer.", "Suivre le statut dans la liste ou le calendrier ; une demande encore en attente peut être annulée.", "Valideur : afficher les demandes En attente, ajouter un commentaire si utile, puis Approuver ou Refuser."],
  },
  {
    id: 'alertes-terrain', title: "Notifications et contact de l'exploitation",
    keywords: 'notification cloche alerte activer push telephone message exploitation remontee contacter signaler bell alert enable phone contact operations report',
    tabs: [],
    text: "La cloche regroupe les alertes de votre espace : demandes à valider, tickets, messages de l'Exploitation et, si la clôture de caisse est activée, caisses à recevoir ou écarts à justifier. Pour être alerté application fermée, choisir Activer dans le bandeau Activer les notifications puis autoriser le navigateur. Le bouton Contacter l'exploitation envoie un message avec un objet et une priorité, et garde la liste de vos précédentes remontées.",
    steps: ["Ouvrir la cloche pour lire les alertes et accéder à l'écran concerné.", "Choisir Activer dans le bandeau des notifications, puis accepter l'autorisation du navigateur.", "Pour signaler une situation à l'Exploitation, choisir Contacter l'exploitation, renseigner l'objet, la priorité et le message.", "Consulter Vos précédentes remontées pour suivre leur traitement."],
  },
  {
    id: 'preferences', title: "Langue et préférences de l'application",
    keywords: 'langue anglais francais preference profil masquer assistant afficher language english french preferences profile hide show',
    tabs: [],
    text: "L'application s'affiche en français ou en anglais. Chacun peut choisir sa langue dans Profil, Préférences, Langue sur cet appareil ; l'Exploitation fixe la langue par défaut du client dans Paramètres, Langue. Changer de langue recharge l'application. Le même onglet Préférences permet de masquer ou d'afficher ce bouton d'assistant.",
    steps: ["Ouvrir votre profil depuis le menu de l'espace.", "Choisir l'onglet Préférences.", "Sélectionner la langue sur cet appareil ; l'application se recharge.", "Utiliser Assistant d'aide flottant pour masquer ou réafficher l'assistant."],
  },
  {
    id: 'connexion-biometrique', title: 'Se connecter par empreinte ou visage', feature: 'connexion-biometrique',
    keywords: 'empreinte visage biometrie biometrique cle acces passkey telephone connexion rapide face id touch fingerprint face biometric passkey phone quick sign',
    tabs: [],
    text: "Sur téléphone ou tablette uniquement, chacun peut se connecter avec l'empreinte, le visage ou le code de son appareil. C'est facultatif et propre à chaque appareil. L'appareil vérifie lui-même l'empreinte ou le visage : l'application ne reçoit ni image ni empreinte. Une fois activée, l'écran de connexion propose les deux méthodes ; le mot de passe reste toujours valable. La fonctionnalité doit être activée par l'Exploitation.",
    steps: ["Se connecter une première fois avec le mot de passe, sur le téléphone.", "Ouvrir le profil, onglet Sécurité, et activer Connexion par empreinte ou visage.", "À la connexion suivante, choisir Se connecter avec l'empreinte ou le visage ; Utiliser le mot de passe reste proposé.", "Téléphone perdu : se connecter avec le mot de passe sur un autre appareil, puis retirer l'ancien dans Autres appareils enregistrés."],
  },
  {
    id: 'pointage-visage', title: 'Vérification du visage au pointage', feature: 'pointage-visage',
    keywords: 'visage reconnaissance faciale camera photo profil pointage verifier refuser accepter exigence face recognition camera profile photo clock check verify reject accept',
    tabs: ['suivi-pointage', 'parametres'],
    text: "Au pointage, après le matricule, le visage de la guichetière est comparé à sa photo de profil, sur l'appareil. Rien ne quitte l'appareil : la base ne garde que le résultat (reconnu, non reconnu ou indisponible), sans photo ni score. Si le visage n'est pas reconnu, le réglage choisi dans Paramètres, Pointage s'applique : bloquer le pointage, l'enregistrer « à vérifier » (par défaut) ou le faire valider tout de suite par le chef d'agence avec son mot de passe. Un pointage refusé par le chef est annulé, comme un pointage hors zone. Une photo de profil récente, de face et nette limite les refus.",
    steps: ["Guichetière : saisir son matricule puis se placer face à la caméra, bien éclairée.", "Si le visage n'est pas reconnu, reprendre la photo ou suivre l'option affichée.", "Chef d'agence : ouvrir Suivi pointage, Pointages à vérifier, puis Accepter ou Refuser chaque pointage.", "Exploitation : régler l'option et l'exigence (Souple, Normale, Stricte) dans Paramètres, Pointage."],
  },
  {
    id: 'powerbi', title: 'Rapports Power BI', feature: 'ccope',
    keywords: 'power bi powerbi rapport iframe tableau bord attribuer profil directeur report dashboard assign profile director',
    tabs: ['chiffres-daffaires', 'parametres', 'profils-exploitation'],
    text: "L'onglet États comptables, Rapport Power BI affiche les rapports attribués à la personne connectée ; s'il y en a plusieurs, elle choisit le rapport en haut de l'onglet. Les rapports se déclarent dans Paramètres, Rapports Power BI, avec deux cases pour les directeurs régionaux et le directeur général. Pour un profil Exploitation, chaque rapport apparaît comme un sous-onglet de Rapport Power BI dans Profil et Fonctionnalité : sans réglage, il reste invisible. Le rapport reste affiché dans l'application ; masquer un rapport ne protège pas ses données si son lien est public.",
    steps: ["Exploitation : déclarer le rapport dans Paramètres, Rapports Power BI (nom et lien intégré).", "Cocher Directeurs régionaux ou Directeur général si besoin.", "Dans Profil et Fonctionnalité, ouvrir le profil, États comptables, puis donner Lecture au rapport voulu.", "La personne ouvre États comptables, Rapport Power BI et choisit le rapport."],
  },
  {
    id: 'zones', title: 'Zones techniciens', feature: 'zones-techniciens',
    keywords: 'zone technicien titulaire remplacant periode responsable agence perimetre notifier contacter ma zone area technician holder substitute period scope notify',
    tabs: ['zones-techniciens', 'ma-zone'],
    text: "Une zone regroupe des agences et des points de vente Mobi, confiée à un technicien titulaire et, au besoin, à un remplaçant pendant une période. Le responsable à un instant est le remplaçant en période, sinon le titulaire. Une agence ou un point de vente n'appartient qu'à une zone à la fois. L'Exploitation crée les zones, programme les périodes et suit les maintenances par zone ; le technicien voit sa zone dans Ma zone. Depuis son espace, l'agence voit le technicien de sa zone et peut lui envoyer une notification, reçue dans son espace et sur son téléphone.",
    steps: ["Exploitation : Zones techniciens, Nouvelle zone, puis ajouter les agences et points de vente.", "Confier la zone à un titulaire ; programmer un remplaçant pour un congé.", "Chef d'agence : choisir Technicien de ma zone, puis Notifier pour lui écrire.", "Technicien : ouvrir Ma zone pour suivre ses agences et ses terminaux."],
  },
  {
    id: 'campagnes', title: "Campagnes d'interventions", feature: 'campagnes',
    keywords: 'campagne creer nouvelle interventions repetees preventive mensuelle echeance planifier lancer cloturer periode 20xx mobi campaign create new recurring due schedule launch close',
    tabs: ['campagnes'],
    text: "Une campagne organise des interventions répétées sur une liste d'agences, pour les terminaux 20XX et/ou MOBI : par exemple une préventive par mois sur une région pendant six mois. Elle commence en brouillon, modifiable. Au lancement, les interventions dues sont créées pour chaque période, agence ou point de vente Mobi. Elles se planifient par l'Exploitation ou par le technicien de chaque zone et rejoignent les plannings existants (20XX et MOBI). L'Exploitation suit la planification et l'exécution, puis clôture la campagne.",
    steps: ["Exploitation : Campagnes, Nouvelle campagne ; choisir la période, les terminaux, le type et le nombre d'interventions par période.", "Choisir les agences (une région ou un secteur ajoute ses agences), puis enregistrer le brouillon.", "Lancer la campagne : les interventions dues apparaissent.", "Planifier chaque intervention (date, créneau, technicien) ; le technicien les retrouve dans son planning et dans Campagnes.", "Suivre l'avancement, puis clôturer la campagne."],
  },
  {
    id: 'maintenance-mobi', title: 'Maintenance des terminaux MOBI', feature: 'point-de-vente-mobi',
    keywords: 'mobi intervention remplacer terminal stock disponible defectueux signature atelier code panne planification mobi replace terminal available stock faulty signature workshop fault code',
    tabs: ['points-vente-mobi', 'mobi'],
    text: "L'Exploitation planifie les interventions MOBI (date, créneau, technicien). Le technicien intervient sur un point de vente actif, en préventive ou en curative (une curative demande un code panne). Il peut remplacer le terminal par un terminal disponible du stock ; le terminal retiré passe défectueux et part à l'atelier. L'intervention demande deux signatures sur l'appareil du technicien : la sienne et celle du chef d'agence ou de la guichetière. Seul un terminal disponible peut être affecté ou servir de remplacement.",
    steps: ["Exploitation : Terminaux MOBI, Planification, puis planifier le point de vente, le jour, le créneau et le technicien.", "Technicien : ouvrir MOBI, choisir l'intervention à venir et renseigner le type.", "Pour un remplacement, choisir un terminal du stock disponible.", "Faire signer le technicien puis le chef d'agence ou la guichetière, et enregistrer.", "Exploitation : réparer les terminaux défectueux dans Atelier."],
  },
  {
    id: 'lexique', title: 'Lexique des principaux termes', keywords: 'lexique vocabulaire definition signifie ccope pdv prepose sla mt enr mt pay reliquat tolerance cloture glossary vocabulary meaning clerk', tabs: [],
    text: "PDV : point de vente ; le code PDV identifie l'agence ou le point concerné.\nPréposé : identifiant métier utilisé pour rapprocher les opérations d'une guichetière.\nMT ENR : montant enregistré, à distinguer du montant annulé.\nMT PAY : gains payés au guichet, déduits du montant à verser.\nÀ verser (ou dû) : solde de caisse attendu d'après l'état du système, pas le salaire net.\nÉcart : montant versé (ou reçu) moins montant à verser ; manque si négatif, surplus si positif.\nClôture de caisse : montant remis chaque soir par la guichetière, confirmé par son chef d'agence.\nTolérance : écart accepté sans justification, réglé par l'Exploitation.\nSLA : délai cible de traitement d'un ticket.\nPréventive : entretien destiné à prévenir les incidents.\nCurative : intervention pour traiter un incident.\nRéférentiel : fiches de référence des agences, personnes ou matériels.\nClé d'accès : connexion par empreinte ou visage, vérifiée par le téléphone.\nZone : agences et points de vente confiés à un technicien titulaire, et parfois à un remplaçant.\nCampagne : série d'interventions répétées sur une liste d'agences.",
  },
];

export const ASSISTANT_GUIDE_CATEGORIES = [
  { id: 'demarrer', title: 'Premiers pas', guides: ['navigation', 'connexion', 'connexion-biometrique', 'droits', 'recherche', 'preferences', 'lexique'] },
  { id: 'reseau', title: 'Agences et personnel', guides: ['agences', 'creer-agence', 'regions', 'guichetieres', 'affectation', 'absences', 'mobi'] },
  { id: 'materiel', title: 'Terminaux et maintenance', guides: ['terminaux', 'maintenance', 'maintenance-mobi', 'zones', 'campagnes', 'terminal-assemble', 'diagnostic-guide', 'stocks-maintenance', 'reparation', 'prediction', 'cartographie', 'tickets'] },
  { id: 'caisse', title: 'Caisse et objectifs', guides: ['cloture-caisse', 'cloture-caisse-chef', 'etat-comptable', 'powerbi', 'salaire', 'prepose-inconnu', 'objectifs', 'performance', 'paiement'] },
  { id: 'quotidien', title: 'Suivi quotidien', guides: ['planning', 'pointage-visage', 'alertes-terrain', 'csv', 'rapports-export', 'offline', 'notifications', 'audit'] },
];

// Raccourcis d'accueil par espace, avant les raccourcis communs.
const SPACE_SUGGESTIONS = {
  'espace-exploitation': ['navigation', 'recherche', 'creer-agence', 'terminaux', 'salaire', 'csv'],
  'espace-chef-agence': ['cloture-caisse-chef', 'etat-comptable', 'absences', 'tickets', 'planning', 'paiement'],
  'espace-chef-secteur': ['cloture-caisse-chef', 'etat-comptable', 'performance', 'planning', 'rapports-export', 'tickets'],
  'espace-guichetiere': ['cloture-caisse', 'planning', 'absences', 'tickets', 'alertes-terrain', 'connexion'],
  'espace-technicien': ['maintenance-mobi', 'zones', 'diagnostic-guide', 'reparation', 'tickets', 'absences'],
  'espace-directeur-regional': ['paiement', 'etat-comptable', 'performance', 'terminaux', 'planning', 'rapports-export'],
  'espace-directeur-general': ['paiement', 'etat-comptable', 'performance', 'terminaux', 'rapports-export', 'navigation'],
};
const COMMON_SUGGESTIONS = ['navigation', 'recherche', 'creer-agence', 'terminaux', 'salaire', 'csv', 'connexion', 'lexique'];

/**
 * Fiche consultable ? Une fiche liée à une fonctionnalité optionnelle est masquée quand elle
 * est désactivée. `features` : fonctionnalités normalisées (valeurs par défaut appliquées) ;
 * absent, aucune fiche n'est masquée.
 */
export const isAssistantGuideAvailable = (guide, features) => !guide.feature || !features || features[guide.feature] !== false;

/** Traduction des fiches à l'affichage (application en anglais) ; sans effet côté serveur. */
let localizeText = (text) => text;
export const setAssistantGuideLanguage = (translate) => { localizeText = translate; };
const searchableText = (guide) => [guide.title, guide.text, ...(guide.steps || [])].flatMap((text) => [text, localizeText(text)]).join(' ');

const STOP_WORDS = new Set('les des une pour dans avec quels quelles quel quelle comment est sont mon mes sur aux du de le la un et ou en je il que qui a au ce cet cette ces faire peux peut moi vous nous the how to do does is are in of for my can where what which with and or on it this'.split(' '));
export function searchAssistantGuides(query, currentTab = '', limit = 3, features = null) {
  const words = normalizeAssistantText(query).split(/[^a-z0-9]+/).filter((word) => word.length > 1 && !STOP_WORDS.has(word));
  return ASSISTANT_GUIDES.filter((guide) => isAssistantGuideAvailable(guide, features)).map((guide) => {
    const keywords = normalizeAssistantText(`${guide.title} ${localizeText(guide.title)} ${guide.keywords}`);
    const score = words.reduce((sum, word) => sum + (keywords.includes(word) ? 3 : normalizeAssistantText(searchableText(guide)).includes(word) ? 1 : 0), 0);
    return { ...guide, score: score + (score > 0 && guide.tabs.includes(currentTab) ? 2 : 0) };
  }).filter((guide) => guide.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}

export function listAssistantGuides(query = '', category = 'all', currentTab = '', features = null) {
  const allowed = ASSISTANT_GUIDE_CATEGORIES.find((entry) => entry.id === category)?.guides || [];
  const guides = query.trim() ? searchAssistantGuides(query, currentTab, ASSISTANT_GUIDES.length, features)
    : ASSISTANT_GUIDES.filter((guide) => isAssistantGuideAvailable(guide, features)).sort((a, b) => Number(b.tabs.includes(currentTab)) - Number(a.tabs.includes(currentTab)));
  return guides.filter((guide) => category === 'all' || allowed.includes(guide.id));
}

export function formatAssistantGuide(guide) {
  return `${guide.title}\n${guide.text}${guide.steps?.length ? `\n\n${guide.steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}` : ''}`;
}

export function assistantGuideReply(id, menus = []) {
  const guide = ASSISTANT_GUIDES.find((entry) => entry.id === id);
  if (!guide) return { mode: 'guide', answer: 'Cette fiche est indisponible.', sources: [] };
  return { mode: 'guide', answer: formatAssistantGuide(guide), sources: [{ id: guide.id, title: guide.title,
    path: menus.find((menu) => guide.tabs.includes(menu.key))?.path || null }] };
}

/**
 * Raccourcis d'accueil : fiches de la page ouverte, puis celles de l'espace, puis les communes.
 * Quand les menus autorisés sont connus, une fiche liée à des menus absents n'est pas proposée.
 */
export function assistantSuggestions(currentTab = '', { space = '', menus = [], features = null } = {}) {
  const known = menus.length ? new Set(menus.map((menu) => String(menu.key).split('.')[0])) : null;
  const reachable = (guide) => isAssistantGuideAvailable(guide, features)
    && (!known || !guide.tabs.length || guide.tabs.some((tab) => known.has(tab)));
  const byId = (id) => ASSISTANT_GUIDES.find((guide) => guide.id === id);
  const contextual = ASSISTANT_GUIDES.filter((guide) => guide.tabs.includes(currentTab));
  const defaults = [...(SPACE_SUGGESTIONS[space] || []), ...COMMON_SUGGESTIONS].map(byId).filter(Boolean);
  return [...new Map([...contextual, ...defaults].filter(reachable).map((guide) => [guide.id, guide])).values()].slice(0, 6);
}

export function guideReply(query, currentTab = '', menus = [], features = null) {
  if (/^(bonjour|salut|bonsoir|merci|aide|help|hello|hi|thanks|thank you|good (morning|afternoon|evening))[ !?.]*$/.test(normalizeAssistantText(query))) {
    return { mode: 'guide', answer: "Bonjour ! Sans IA, je peux consulter le guide métier, expliquer la page actuelle, suivre la file de synchronisation locale et vous aider sur les clôtures de caisse, l'état comptable, les agences, terminaux, maintenance MOBI, zones, campagnes, diagnostics, stocks, imports, rapports, absences, pointages ou écarts de caisse. Quel sujet souhaitez-vous aborder ?", sources: [] };
  }
  const guides = searchAssistantGuides(query, currentTab, 3, features);
  return {
    mode: 'guide',
    answer: guides.length ? guides.map(formatAssistantGuide).join('\n\n')
      : "Je n'ai pas trouvé de rubrique précise. Vous pouvez préciser le menu concerné : agences, terminaux, maintenance, zones, campagnes, clôture de caisse, état comptable, Power BI, salaire/caisse, absences, imports, pointage, connexion ou droits d'accès.",
    sources: guides.map((guide) => ({ id: guide.id, title: guide.title,
      path: menus.find((menu) => guide.tabs.includes(menu.key))?.path || null })),
  };
}
