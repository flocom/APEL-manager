# Déploiement — Vercel + Neon

Ce guide explique comment mettre APEL Manager en ligne sur **Vercel** avec une
base **Neon Postgres**, activer les modules associatifs et configurer les
e-mails sortants.

L'identité de l'association (nom, établissement, e-mail de contact, numéro RNA)
n'est pas versionnée : elle se saisit après le déploiement dans **Tableau de
bord → Configuration**.

---

## 1. Base de données Neon

1. Créer un projet sur [neon.tech](https://neon.tech).
2. Dans **Dashboard → Connection Details**, copier la **connection string**
   *pooled* (elle contient `-pooler` dans le hostname). Exemple :
   ```
   postgresql://user:password@ep-xxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require
   ```
   C'est la valeur de `DATABASE_URL`.

### Créer ou mettre à jour les tables

Après chaque installation ou mise à jour du projet, synchroniser le schéma
Drizzle avec Neon :

```bash
npm ci
npm run db:migrate
```

Cette commande applique dans l’ordre les migrations versionnées des modules
**Adhérents**, **Comptabilité**, **Documents**, ainsi que les réglages généraux
et mail. Elles restent disponibles dans [`drizzle/`](../drizzle/) pour audit.

> Effectuer une sauvegarde de la base avant toute migration en production.

---

## 2. Déploiement Vercel

1. Sur [vercel.com](https://vercel.com), **Add New → Project**, importer
   `flocom/APEL-manager`. Le framework Next.js est détecté automatiquement.
2. Renseigner les **variables d'environnement** (section ci-dessous).
3. **Deploy**. Le `vercel.json` configure déjà le Cron quotidien des rappels.

> ⚠️ Après le premier déploiement, pensez à définir `APP_URL` avec
> l'URL réelle (ex. `https://apel-manager.vercel.app`) puis redéployez, pour que
> les liens dans les e-mails et les liens d'inscription soient corrects.

---

## 3. Variables d'environnement

Les noms ci-dessous sont les mêmes que dans `.env.example` et dans Docker
Compose. Ils sont réservés à la configuration indispensable au démarrage ; les
réglages métier et de messagerie sont enregistrés depuis
`/dashboard/settings`.

| Variable | Obligatoire | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | Connection string *pooled* Neon |
| `AUTH_SECRET` | ✅ | Secret de signature des sessions (≥ 32 caractères, aléatoire). Générer : `openssl rand -base64 32`. Un secret plus court (16 à 31 caractères) ou répétitif reste accepté pour ne pas bloquer une installation existante, mais il est signalé au démarrage et dans **Configuration**, et une installation neuve refuse d'y créer son premier compte |
| `OAUTH_SECRET` | ⭐ recommandé | Secret dédié au consentement OAuth du serveur MCP. Si absent, une clé propre à cet usage est dérivée d'`AUTH_SECRET` |
| `SETTINGS_ENCRYPTION_KEY` | ✅ | Chiffre les secrets saisis dans l'interface, notamment Resend/SMTP. Chaîne stable de 32 caractères minimum ; générer avec `openssl rand -base64 32` |
| `APP_URL` | ✅ | URL publique du site, configurable à l'exécution, ex. `https://apel-manager.vercel.app`. Seule source des liens envoyés par e-mail : sans elle, les liens porteurs d'un jeton (réinitialisation, confirmation de compte, désinscription) ne partent pas |
| `OAUTH_ISSUER` | ⛔ optionnel | Origine HTTPS de l'autorité OAuth si elle diffère de `APP_URL` |
| `MCP_RESOURCE_URL` | ⛔ optionnel | URL HTTPS exacte du connecteur, terminée par `/api/mcp`, si elle doit être surchargée |
| `CRON_SECRET` | ✅ | Protège l'endpoint de rappels (qui refuse de s'exécuter sans). Vercel l'envoie automatiquement au Cron. `openssl rand -base64 32` |
| `DATABASE_POOL_MAX` | ⛔ optionnel | Taille du pool par processus ; conserver une valeur faible en serverless |
| `HELLOASSO_API_URL` | ⛔ optionnel | Adresse de l'API HelloAsso. Vide : la production (`https://api.helloasso.com`) ; `https://api.helloasso-sandbox.com` pour le bac à sable |
| `ADDRESS_SEARCH_URL` | ⛔ optionnel | Service de recherche d'adresse (données OpenStreetMap) pour remplir les adresses des adhérents. Vide : Photon (`https://photon.komoot.io`) ; une autre instance Photon ; `off` pour la couper |

`SETTINGS_ENCRYPTION_KEY` doit rester **strictement identique** entre les
déploiements. La changer rendrait illisibles les clés et mots de passe déjà
enregistrés ; il faudrait alors les saisir à nouveau.

Définissez-la même si l'application fonctionne sans. À défaut, les secrets
saisis dans **Configuration** sont chiffrés avec une clé tirée
d'`AUTH_SECRET`, et, depuis la version qui a séparé cette clé de celle des
sessions, un secret enregistré de nouveau n'est plus lisible par une version
antérieure. Après un retour en arrière (*Instant Rollback* de Vercel,
redéploiement d'un ancien commit), ressaisissez donc dans **Configuration**
ceux que vous avez enregistrés depuis — clé Resend ou mot de passe SMTP,
jeton Telegram, secret reCAPTCHA ; si la clé des notifications push est née
entre-temps, les appareils devront s'y réabonner. Avec
`SETTINGS_ENCRYPTION_KEY` (toujours le cas sous Docker), le format n'a pas
changé : un retour en arrière ne demande rien.

L’identité de l’association, les fenêtres de rappel, Telegram, Resend et SMTP
se configurent dans **Tableau de bord → Configuration**. Ne copiez jamais leurs
identifiants dans les variables d’environnement : ils sont chiffrés avant leur
stockage.

---

## 4. Courrier sortant

### Configuration depuis l'interface

1. Définir `SETTINGS_ENCRYPTION_KEY` dans le `.env` local et dans les variables
   Vercel, puis redéployer.
2. Exécuter `npm run db:migrate` pour appliquer les migrations.
3. Se connecter avec un compte administrateur puis ouvrir
   **Tableau de bord → Configuration** (`/dashboard/settings`).
4. Choisir **Resend** ou **SMTP**, puis renseigner les champs affichés :
   clé API Resend ou hôte, port, TLS, identifiant et mot de passe SMTP.
5. Renseigner le nom d'expéditeur, l'adresse d'envoi et l'adresse de réponse,
   puis activer l'envoi.
6. Utiliser le formulaire de test de la page avant d'activer les communications
   réelles.

La clé Resend et le mot de passe SMTP sont chiffrés côté serveur avant leur
stockage. L'interface ne les réaffiche jamais en clair. Ne jamais les inscrire
dans Git, les journaux ou une capture d'écran.

Le mot de passe SMTP ne vaut que pour le serveur pour lequel il a été saisi :
changer le fournisseur, l'hôte, le port ou l'identifiant sans le saisir de
nouveau l'efface, depuis l'interface comme depuis le connecteur MCP. Et il ne
circule jamais en clair : hors relais local (`localhost`, conteneur Docker),
le serveur doit accepter TLS dès la connexion (port 465) ou STARTTLS (port
587), avec un certificat valide ; un relais qui ne le propose pas est refusé.

Un déploiement Docker, plutôt que Vercel, installe l'image publiée par ce
dépôt : [`DOCKER.md`](DOCKER.md) décrit comment figer une version par son
empreinte et vérifier sa signature, et ce que l'on accepte en laissant la mise
à jour automatique installer chaque nouvelle image.

### Passage ultérieur au nom de domaine

En phase de test, Resend permet l'utilisation de son expéditeur de démonstration.
Avant la mise en production :

1. ajouter le futur domaine dans Resend ;
2. publier les enregistrements DNS SPF/DKIM demandés ;
3. attendre que le domaine soit marqué comme vérifié ;
4. renseigner ce domaine et une adresse correspondante dans
   **Configuration**, par exemple
   `Nom de l'association <contact@votre-domaine.fr>` ;
5. envoyer un nouveau message de test.

Un relais SMTP peut être utilisé à la place de Resend sans modifier ni
redéployer l'application.

### Telegram

Dans **Configuration**, activez Telegram puis saisissez le token fourni par
**@BotFather**. Le token est chiffré et n’est jamais réaffiché. Chaque membre
qui souhaite recevoir les rappels démarre une conversation avec le bot puis
renseigne son Chat ID dans son compte.

Les délais de rappel des tâches et des créneaux bénévoles se règlent au même
endroit et prennent effet sans redéploiement.

## 5. Modules de gestion associative

Les quatre volets sont accessibles depuis le tableau de bord après application
du schéma avec `npm run db:push`.

### Adhérents

Le volet **Adhérents** conserve l'identité, les coordonnées, l'adresse, le
statut, l'année scolaire et le suivi de cotisation. Ces données sont distinctes
des comptes de connexion et doivent être gérées conformément aux obligations
RGPD de l'association.

#### Synchronisation HelloAsso

Quand la phrase « Comment régler » (**Configuration**) contient
le lien HelloAsso de la cotisation (formulaire d'adhésion, de paiement,
boutique ou billetterie, mais pas un don ni une collecte), les adhésions payées
sur ce formulaire peuvent alimenter la liste des adhérents. Dans une boutique,
chaque article acheté compte pour une adhésion : réservez-la à la cotisation. Il faut pour cela les clés
d'API de l'association : sur HelloAsso, **Mon compte › Intégrations et API**,
copier l'identifiant et le secret client dans **Configuration → HelloAsso**.
Ils sont vérifiés auprès de HelloAsso à l'enregistrement ; le secret est
chiffré et ne ressort plus (ni par l'API, ni par le serveur MCP).

Chaque passage relit les adhésions de l'année scolaire en cours (depuis le
1er juillet) :

- une adhésion nouvelle crée l'adhérent, ou complète une fiche de la même année
  encore non réglée (même adresse e-mail ou même nom) : statut actif,
  cotisation et options, don éventuel, date et mode de règlement « HelloAsso » ;
  la contribution volontaire à HelloAsso n'est jamais comptée ;
- une fiche déjà réglée par un autre moyen, une adhésion remboursée après
  import ou un paiement encore en attente (prélèvement SEPA) sont signalés
  « à vérifier », sans rien modifier ;
- une adhésion déjà importée ne l'est pas deux fois.

Rien n'entre en comptabilité : ces cotisations attendent le virement groupé de
HelloAsso, à pointer dans le rapprochement des cotisations. La synchronisation
se lance avec le bouton « Synchroniser », et d'elle-même chaque jour à 6 h 30
UTC sur Vercel (`/api/cron/helloasso`, voir § 6) ou toutes les heures sous
Docker (`HELLOASSO_SYNC_INTERVAL_MINUTES` du conteneur `scheduler`, 0 pour la
couper). Sans clés ou sans lien, la tâche planifiée ne fait rien.

#### Export pour l'APEL départementale

Chaque année, l'APEL d'établissement transmet à l'APEL départementale la liste
de ses adhérents : elle tient le fichier du mouvement, adresse le magazine
*Famille & éducation* et appelle la part de cotisation qui lui revient. Le
bouton **Exporter** de la liste des adhérents produit ce fichier pour une année
scolaire, en Excel (`.xlsx`, ce que demandent les départementales) ou en CSV :

- en tête, l'association, l'établissement et la date d'export ;
- une ligne par famille : nom et prénom du parent, e-mail, adresse postale,
  cotisation ;
- en pied, le nombre d'adhésions multiplié par la cotisation, et le total.

N'y partent que les adhésions actives (les fiches en attente sur demande). Une
famille dont la cotisation est inférieure à la cotisation pleine de l'année
(la plus fréquente) est considérée comme adhérente par un autre établissement,
où sa part au mouvement est déjà remontée : elle est écartée par défaut, ou
incluse et signalée dans une colonne. Les dons, les notes, le téléphone et le
règlement restent dans l'application. Chaque export est consigné au journal
d'audit. Le modèle exact varie d'un département à l'autre : demandez le vôtre à
votre APEL départementale et complétez-le au besoin à partir de ce fichier.

### Comptabilité

Le volet **Comptabilité** suit les recettes et dépenses en centimes, les comptes
banque/caisse, les catégories et les justificatifs. Les écritures peuvent être
préparées en brouillon puis validées. Sauvegarder régulièrement la base et
réserver les accès aux responsables autorisés.

Les **catégories** de recettes et de dépenses se gèrent dans l'onglet
« Catégories » ou directement depuis une écriture (« Nouvelle catégorie… »).
Deux catégories du même sens ne peuvent pas porter le même nom (casse et
accents ignorés). Une catégorie déjà utilisée ne change plus de sens et ne se
supprime pas : elle se désactive, l'historique reste classé.

#### Import des relevés bancaires (Crédit Mutuel)

« Importer un relevé » transforme les relevés de compte PDF du Crédit Mutuel
(« Extrait de comptes », téléchargés depuis l'espace en ligne de la banque) en
écritures. Seul le Crédit Mutuel est pris en charge pour l'instant.

- **Contrôle du relevé** : un PDF qui n'est pas un relevé Crédit Mutuel, ou dont
  les opérations lues ne retombent pas au centime près sur les soldes et totaux
  imprimés, est refusé sans rien importer.
- **Compte** : le numéro imprimé sur le relevé (« N° 00020911101 ») est retenu
  sur le compte de trésorerie au premier import. Un relevé d'un autre numéro est
  ensuite refusé pour ce compte. Le numéro peut aussi être saisi sur la fiche du
  compte ; ce n'est pas une donnée sensible.
- **Doublons** : chaque opération importée, rattachée ou écartée est mémorisée
  par une empreinte unique. Redéposer un relevé, ou deux relevés qui se
  chevauchent, n'importe jamais deux fois la même opération. Quand une écriture
  existante lui ressemble (même sens, même montant, date à trois jours près, même
  compte ou sans compte), l'écran demande de trancher : c'est la même opération
  (rattachement, l'écriture existante n'est pas modifiée), importer quand même,
  ou ne pas importer. Rien n'est enregistré tant qu'un doute reste ouvert.
- **Enregistrement** : les écritures sont créées **validées d'office**, avec le
  libellé, les détails bancaires et la date de valeur en notes : le relevé de la
  banque fait foi du mouvement, et l'import ne l'accepte que si les soldes
  concordent. Elles comptent donc aussitôt dans la trésorerie et les totaux.
  Un retrait ou un versement d'espèces peut passer une écriture miroir en
  caisse, validée elle aussi. Si les écritures ont changé entre l'analyse et l'enregistrement (autre
  import, saisie manuelle), l'enregistrement est refusé et l'analyse doit être
  relancée.
- **Après l'import** : une écriture validée se complète encore dans ce qui la
  décrit — catégorie, événement, libellé, tiers, mode de paiement, référence,
  notes, justificatif — et chaque modification laisse une ligne au journal
  d'audit, avec la valeur d'avant et celle d'après. Ce qui fait le mouvement
  (montant, date, sens, compte) ne change plus : une erreur se corrige par une
  écriture corrective. Le filtre « Validées sans justificatif » retrouve d'un
  clic celles qui attendent leur pièce.
- **Annulation** : un import s'annule tant qu'aucune de ses écritures n'a été
  retouchée depuis — complétée (catégorie, libellé, justificatif) ou
  rapprochée d'une cotisation. Ses écritures sont alors supprimées, avec leur
  miroir en caisse, et ses opérations redeviennent importables : un relevé
  importé par erreur se défait d'un clic. C'est la seule voie par laquelle une
  écriture validée se supprime ; le journal d'audit garde le libellé, la date
  et le montant de chacune. Dès qu'une écriture de l'import a été retouchée,
  l'import ne s'annule plus : les écritures se corrigent une à une. Les
  écritures seulement rattachées ne sont jamais touchées.
- **Fichiers** : les PDF restent dans les pièces privées de la comptabilité
  (volume des fichiers téléversés, lecture réservée aux administrateurs) comme
  preuve de ce qui a été importé. Un relevé téléversé mais jamais importé est
  effacé par le nettoyage des fichiers orphelins
  (`UPLOAD_ORPHAN_MAX_AGE_HOURS`, 24 h par défaut).
- **Plafonds** : 60 analyses et 30 enregistrements par heure et par
  administrateur, 12 relevés par envoi.
- **Rapprochement** : c'est à l'import que se décide si une opération du
  relevé est la même qu'une écriture saisie auparavant (un paiement par carte
  avec son ticket, par exemple) : l'écran le demande dès qu'une écriture lui
  ressemble, et la date d'achat imprimée dans le libellé des paiements par
  carte (« PAIEMENT CB 2206 ») sert à les reconnaître. Le rattachement après
  coup ne vaut que pour les écritures importées restées au brouillon — celles
  des imports antérieurs à la validation d'office.

#### Valider les brouillons d'un coup

Une écriture saisie à la main, un rattrapage de cotisations ou un ancien
import laissent des brouillons, qui ne comptent ni dans la trésorerie, ni dans
les totaux, ni dans le bilan de l'année. Tant qu'il en reste, l'écran
Comptabilité l'annonce et propose **Tout valider** : tous les brouillons sont
validés en une fois, aux mêmes conditions qu'une validation à la main (ni
catégorie ni justificatif exigés : ils se complètent après coup), avec une
ligne au journal d'audit par écriture.

#### Boîte à justificatifs

Un reçu arrive souvent avant son écriture : la dépense passera sur le relevé du
mois, ou sera saisie plus tard. « Boîte à justificatifs » accueille ces reçus
(PDF, JPEG, PNG, WebP seulement ; jusqu'à 20 à la fois, chacun sous
`UPLOAD_MAX_BYTES`), avec un
libellé, un montant et une date facultatifs qui aident à retrouver l'écriture.

- **Association** : un reçu s'associe à une écriture saisie à la main ou
  importée d'un relevé. Il devient son justificatif et quitte la boîte ; le
  dépôt, l'association et la suppression restent au journal d'audit.
- **Justificatif commun** : un reçu peut justifier plusieurs écritures (un
  ticket de 100 € réglé 60 € par carte et 40 € en espèces, une facture
  répartie sur deux catégories). On coche toutes les écritures qu'il couvre ;
  la fenêtre compare leur total au montant du reçu et dit si le compte y est.
  Si le reçu a déjà quitté la boîte avec la première écriture, « Associer un
  justificatif » sur la suivante propose de reprendre le sien. La liste des
  écritures signale un justificatif commun, avec le nombre d'écritures et leur
  total.
- **Écriture validée** : elle peut recevoir le justificatif qui lui manque —
  seule modification qu'elle accepte, le justificatif ne changeant ni le
  montant, ni la date, ni le compte. Sa date de validation, reprise dans le
  FEC, ne bouge pas.
- **Brouillon qui disparaît** : supprimer un brouillon justifié, annuler
  l'import qui l'a créé ou le rattacher à une écriture déjà saisie ne perd
  pas son justificatif. Au rattachement, il suit l'opération vers l'écriture
  choisie si elle n'en a pas ; sinon, il revient dans la boîte, avec le
  libellé, le montant et la date du brouillon — sauf si une autre écriture
  porte encore ce justificatif commun : il reste alors avec elle.
- **Pas de remplacement** : une écriture qui a déjà un justificatif est
  refusée ; on ne remplace pas une pièce sans la voir.
- **Fichiers** : les reçus restent dans les pièces privées de la comptabilité
  (lecture réservée aux administrateurs). Un reçu en attente n'est jamais
  effacé par le nettoyage des orphelins ; un reçu supprimé de la boîte emporte
  son fichier, sauf s'il est encore cité ailleurs.
- **Synthèse et MCP** : la synthèse comptable compte les reçus en attente
  (`pendingReceiptCount`) ; Claude peut lister la boîte et associer un reçu,
  pas en déposer.

#### Soldes et contrôle avec les relevés

Chaque compte de trésorerie a un **solde de départ** (montant et jour), rempli
au premier relevé importé ou saisi sur la fiche du compte. Le solde du compte
est ce solde plus les écritures validées postérieures ; la « Trésorerie » de la
synthèse additionne les comptes. Sur un compte qui a des relevés importés, le
solde calculé au jour du dernier relevé est comparé au solde imprimé : conforme,
conforme une fois les brouillons validés, ou écart à expliquer.

#### Export comptable (FEC)

« Export comptable » produit, pour un exercice :

- le **FEC** (Fichier des Écritures Comptables, article A. 47 A-1 du livre des
  procédures fiscales) : 18 zones séparées par « | », dates AAAAMMJJ, montants à
  virgule, ISO 8859-15, nom « SIRENFECAAAAMMJJ.txt » (date de clôture ; sans
  SIREN, « FECAAAAMMJJ.txt ») ;
- le même **grand livre en tableur** (CSV pour Excel).

La comptabilité de l'application étant une comptabilité de trésorerie, chaque
écriture est exportée en partie double : compte de trésorerie (512 banque, 530
caisse) contre le compte de charge ou de produit de sa catégorie (plan comptable
associatif : 756 cotisations, 754 dons, 627 frais bancaires…, à régler dans
l'onglet Catégories). Les soldes de départ deviennent des à-nouveaux (journal
AN, contre le report à nouveau 110/119). Seules les écritures **validées**,
donc intangibles, sont exportées, numérotées sans trou dans l'ordre
chronologique ; l'écran signale les brouillons de la période à valider avant la
clôture. Chaque export est journalisé.

### Documents

Le volet **Documents** centralise les procès-verbaux d'assemblée générale, les
attestations liées à un adhérent et les autres archives. Les statuts
**brouillon**, **final** et **archivé** permettent de maîtriser leur cycle de
vie.

L'identité imprimée en en-tête et en pied de ces documents (nom de
l'association, établissement et numéro RNA) provient de **Configuration**. Le
numéro RNA reste facultatif : s'il est vide, il n'apparaît pas sur les
documents.

## 6. Le Cron de rappels

- Configuré dans [`vercel.json`](../vercel.json) : exécution quotidienne à 7h00
  UTC sur `/api/cron/notifications`.
- Vercel ajoute automatiquement l'en-tête `Authorization: Bearer $CRON_SECRET`
  si `CRON_SECRET` est défini ; l'endpoint refuse les appels non autorisés.
- Pour tester manuellement : `curl -H "Authorization: Bearer <CRON_SECRET>" https://votre-site/api/cron/notifications`
- Deuxième tâche, `/api/cron/helloasso`, chaque jour à 6h30 UTC : synchronise
  les adhésions HelloAsso (§ 5), et ne fait rien tant que les clés d'API ou le
  lien du formulaire manquent. Le plan gratuit de Vercel n'autorise qu'un
  passage quotidien par tâche ; le bouton « Synchroniser » reste disponible.

---

## 7. Premier compte administrateur

Le **premier compte créé** via `/register` reçoit automatiquement le rôle
**administrateur**, et entre tout de suite.

Ensuite, `/register` ne crée plus qu'une **demande** :

1. La personne saisit son nom et son adresse. Un lien, valable 3 jours, part à
   cette adresse ; c'est en l'ouvrant qu'elle choisit son mot de passe. Une
   demande jamais confirmée ne crée aucun compte, n'apparaît nulle part et
   s'efface à son expiration (cron quotidien). Les demandes passent donc par la
   messagerie : tant qu'aucun fournisseur d'e-mail n'est configuré (ou qu'il
   est désactivé), la page d'inscription l'indique et cache le formulaire, et
   l'API `POST /api/auth/register` refuse la demande par une erreur 503 au
   lieu d'accepter une demande qu'aucun lien ne pourrait confirmer. Le tout
   premier compte, lui, n'a pas besoin de messagerie.
2. Une fois l'adresse confirmée, le compte existe **en attente de validation** :
   il peut se connecter, mais ne voit qu'une page qui le lui dit, et l'API comme
   le serveur MCP lui répondent 403.
3. Un administrateur le valide ou le refuse (le compte est alors supprimé) en
   tête de l'écran **Utilisateurs**, où chaque demande affiche une adresse
   confirmée par son titulaire — le nom, lui, est celui qu'il a saisi. Il en
   est prévenu par un compteur dans le menu, un bandeau sur le tableau de bord
   et, **quel que soit le réglage « Avis d'inscription »**, par un e-mail
   quotidien tant qu'un compte attend : la rubrique en tête du récapitulatif
   en mode « Un récapitulatif par jour », un court rappel à part dans les
   autres modes (jamais les deux le même jour). Ce message va à l'adresse de
   contact ; sans adresse de contact, à chaque administrateur. En mode « Un
   e-mail à chaque inscription », un avis part en plus dès qu'une adresse est
   confirmée. Un compte validé entre avec le rôle *Membre* ; l'administrateur
   peut ensuite le promouvoir en *Organisateur* ou *Administrateur*.

`/register` répond la même chose, que l'adresse soit nouvelle ou déjà inscrite :
c'est l'e-mail, reçu par le seul titulaire de l'adresse, qui dit la différence
(un lien de confirmation, ou un rappel qu'un compte existe).

Pour que le formulaire ne serve pas à inonder une boîte au nom de
l'association, les demandes sont plafonnées (valeurs fixées dans
`src/lib/services/account-requests.ts`) :

| Plafond | Valeur | Quand il est atteint |
|---|---|---|
| Toutes connexions confondues | 50 demandes par heure glissante | Réponse **429** « réessayez dans une heure » (en-tête `Retry-After: 3600`) ; rien n'est enregistré ni envoyé. |
| Par connexion (adresse IP) | 10 demandes par heure glissante | Réponse **429**, même forme. Ne s'applique que si l'application connaît l'IP du visiteur (`X-Forwarded-For` ou `X-Real-IP` posé par le reverse proxy) ; sans elle, seul le plafond général joue. |
| Par adresse e-mail | 3 demandes par 24 h glissantes | **Silencieux** : la réponse reste « demande transmise », mais la 4ᵉ demande et les suivantes ne font partir aucun e-mail. Répondre autrement dirait que l'adresse a déjà servi. |
| Comptes en attente de validation | 50 comptes | **Silencieux**, comme ci-dessus : aucun lien de confirmation ne part tant que le bureau n'a pas fait redescendre la file sous ce seuil. |

Les deux plafonds de l'heure ne regardent pas l'adresse saisie : les dire
n'apprend rien sur les comptes. Toute demande acceptée compte dans ces
plafonds, même si elle reste ensuite sans suite. Chaque refus est compté par
motif, sans adresse ni IP, et l'écran **Utilisateurs** comme le récapitulatif
quotidien les présentent motif par motif ; ceux dus aux comptes en attente
disent que le formulaire reste fermé tant qu'ils ne sont pas traités. L'avis
immédiat au bureau, enfin, se tait au-delà de 5 nouveaux comptes en une
heure ; le rappel quotidien prend le relais.

Définissez `APP_URL` : les liens envoyés par e-mail ne sont construits qu'à
partir d'elle, jamais de l'en-tête `Host` de la requête (qu'un visiteur peut
choisir, et qui aurait fait partir un lien de réinitialisation vers son site).
Sans elle, les demandes de compte sont fermées, et les liens porteurs d'un
jeton — réinitialisation du mot de passe, confirmation de compte,
désinscription d'un créneau — ne partent pas ; le journal le dit, et l'écran
**Configuration** l'affiche aux administrateurs.

Lors de la mise à jour qui introduit cette validation, tous les comptes déjà
existants sont tenus pour validés : personne n'est enfermé dehors.

## Protections contre les abus

### Plafonds

Ce qui se déclenche sans compte, ou fait partir des e-mails, est plafonné par
un limiteur commun (`src/lib/services/rate-limit.ts`, table `rate_limits`,
purgée par le cron quotidien). Les adresses et IP n'y sont jamais écrites en
clair, seulement leur empreinte HMAC.

| Usage | Plafond | Quand il est atteint |
|---|---|---|
| Connexion, par connexion (IP) | 30 essais / 15 min | **429** avec `Retry-After`. |
| Connexion, par adresse saisie depuis une même IP | 10 essais / 15 min | **429**. Compté pour toute adresse saisie, qu'elle ait un compte ou non : le refus n'apprend rien. |
| Connexion, par adresse saisie, toutes IP confondues | 100 essais / 15 min | **429**. |
| Mot de passe oublié, par IP | 10 / heure | **429**. |
| Mot de passe oublié, par adresse depuis une même IP | 3 / heure, 6 / jour | **Silencieux** : même réponse, aucun e-mail. Une nouvelle demande n'annule plus les liens déjà partis ; le premier utilisé fait tomber les autres. |
| Mot de passe oublié, par adresse, toutes IP confondues | 15 / jour | **Silencieux**, comme ci-dessus. |
| Contact et adhésion, par IP | 5 / heure, 20 / jour | **429**. La copie envoyée au parent se tait au-delà de 3 par jour pour une même boîte. |
| Inscriptions bénévoles et réponses aux réunions, par IP | 40 / heure, 150 / jour | **429**. |
| Confirmations envoyées à une même boîte | 8 / jour | L'inscription ou la réponse est enregistrée ; seule la confirmation ne part pas. Le formulaire d'inscription le dit au bénévole. |
| Enregistrement de clients OAuth | 10 / heure par IP, puis 200 / heure en tout | **429** `temporarily_unavailable`. |
| Synchronisation HelloAsso manuelle (écran et MCP) | 20 / heure / administrateur | **429** avec un message qui dit quand réessayer. La tâche planifiée n'est pas comptée. |
| Diffusions de l'équipe | 5 messages / événement / jour, 3 annulations / événement / jour, 20 diffusions / compte / jour, 5 messages à tous (membres ou adhérents) / compte / jour, 30 notifications / compte / jour | **429** avec un message qui dit quand réessayer. Mêmes plafonds depuis le serveur MCP. |

**Compté avant, rendu après.** Un essai de mot de passe (connexion,
changement de mot de passe) est compté *avant* la vérification, puis rendu
s'il était bon : seuls les échecs restent, et des centaines d'essais envoyés en
même temps ne passent pas tous sous le plafond.

**L'un après l'autre.** Les plafonds emboîtés se comptent dans l'ordre : l'IP,
puis l'adresse depuis cette IP, puis l'adresse partout (ou le total, pour
OAuth). Une requête refusée à une étape n'entame pas les suivantes : une
machine ne verse au plafond commun que ce que le sien lui accorde.

**Ce que cela laisse passer**, en connaissance de cause :

- Le plafond serré de la connexion porte sur le couple adresse + IP : une
  seule machine ne peut plus tenir une adresse dehors. Il en faut une dizaine,
  coordonnées, pour atteindre le plafond de l'adresse (100 / 15 min) — qui
  borne en retour une attaque répartie à 100 essais par quart d'heure sur un
  compte. Même alors, la propriétaire garde la main : le lien de « Mot de
  passe oublié » ouvre directement sa session et efface les compteurs de son
  adresse (ceux de l'IP de l'attaquant restent).
- « Mot de passe oublié » : trois IP suffisent à épuiser les 15 liens du jour
  d'une adresse. C'est le prix d'un plafond qui protège la boîte visée d'un
  bombardement ; une seule machine, elle, n'en consomme que 6.
- OAuth : une vingtaine d'IP distinctes peuvent encore épuiser les 200
  enregistrements de l'heure. Un connecteur ne s'enregistre qu'une fois par
  installation ; les clients jamais utilisés sont effacés par le cron du
  lendemain, ce qui borne la table.
- Les plafonds par boîte (accusés de réception, confirmations) comptent
  `parent+1@…` et `parent@…` ensemble, et ignorent les points des adresses
  Gmail : c'est la boîte qu'on protège, pas une façon de l'écrire.

Les plafonds par IP lisent la première adresse de `X-Forwarded-For` (puis
`X-Real-IP`) : c'est sûr derrière Caddy ou Vercel, qui remplacent cet en-tête.
Une application exposée directement, sans reverse proxy, lirait ce que le
client envoie : ces plafonds-là ne tiennent plus, ceux par adresse et par
compte si. Sans IP connue, les plafonds par IP ne s'appliquent pas, et ceux
« par adresse depuis une même IP » portent sur l'adresse seule.

### Mots de passe

Au moins 10 caractères, sans exigence de majuscule ni de symbole ; sont
refusés les mots de passe les plus courants (y compris redoublés), les suites
et zigzags du clavier, les répétitions, les assemblages de ces morceaux,
l'adresse e-mail ou un de ses morceaux (prénom, nom) à des chiffres près, et
le nom de l'association ou de l'école (`src/lib/auth/password-policy.ts`). La règle s'applique à chaque choix de mot
de passe ; un mot de passe déjà en place continue de fonctionner.

### Sessions et requêtes d'un autre site

- La déconnexion ferme la session côté serveur (table `revoked_sessions`) ;
  **Mon compte → Se déconnecter de tous les appareils** ferme toutes les
  sessions du compte et coupe ses connecteurs MCP.
- Le cookie de session est marqué `Secure` dès que le site est servi en HTTPS
  (`APP_URL` en `https://`, ou `X-Forwarded-Proto: https` du proxy), et en
  production par défaut sauf `APP_URL` en `http://`.
- Les API qui modifient refusent une requête venue d'un autre site
  (`Sec-Fetch-Site`/`Origin`) et un corps qui n'est pas du JSON
  (`src/middleware.ts`). Les points d'entrée OAuth, MCP et cron, qui ont leur
  propre authentification, n'y sont pas soumis.

### En-têtes

Chaque page porte une politique de sécurité du contenu (CSP) avec un nonce
tiré pour elle ; toutes les réponses portent HSTS, `X-Frame-Options`,
`X-Content-Type-Options`, `Referrer-Policy` et `Permissions-Policy`
(`next.config.mjs`). `/api/health` ne dit que « vivant ou non » sans session ;
la version n'est donnée qu'à un administrateur connecté.

### Derrière Cloudflare

Cloudflare peut réécrire le HTML des pages au passage. Son **obfuscation des
adresses e-mail**, active dès l'inscription, remplace chaque adresse par
« [email protected] » et ajoute un script, `email-decode.min.js`, que la CSP
bloque : Cloudflare ne lui donne pas le nonce de la page, alors qu'il le reprend
pour les scripts qu'il ajoute par ailleurs (Web Analytics, détection des
robots). React, qui retrouve les adresses en clair dans ses données, rejette
alors la page (erreur React #418 en console) et la reconstruit dans le
navigateur.

**Le correctif, pour toute installation : désactiver ce réglage** dans le
tableau de bord Cloudflare (première ligne ci-dessous). Il prend effet tout de
suite, sans rien redéployer.

**En plus, l'application se protège elle-même** : quand une requête est
passée par Cloudflare (en-têtes `CF-Ray`, `CF-Connecting-IP` ou
`CDN-Loop: cloudflare`), ses pages — HTML et flux RSC, pas les API ni les
fichiers — partent en `Cache-Control: … no-transform`, ce qui interdit à
Cloudflare de les réécrire, quel que soit le réglage. Sans Cloudflare, rien ne
change.

Le prix, avec un **ancien Caddyfile** (l'`updater` ne le met pas à jour) : ces
pages partent **sans compression** — ni Caddy, ni Next, ni Cloudflare ne
compressent une réponse `no-transform` — mais intactes. Le Caddyfile actuel
retire la directive le temps de compresser, puis la remet : mettre à jour
(`git pull && docker compose restart caddy`) rend la compression. Sans Caddy,
derrière Cloudflare, il faut un proxy qui fasse de même pour retrouver la
compression.

Une page marquée ainsi ne reçoit plus aucun script de Cloudflare : ni
obfuscation, ni détection des robots, ni **Web Analytics**. Pour garder les
statistiques de Web Analytics, l'application charge elle-même le script si
`CLOUDFLARE_WEB_ANALYTICS_TOKEN` porte le jeton du site (dernière ligne
ci-dessous) ; la CSP lui ouvre alors `cloudflareinsights.com`.

| Réglage | Où | Pourquoi |
|---|---|---|
| **Email Address Obfuscation** : désactivé | Security → Settings, filtre « Client-side abuse » (anciennement Scrape Shield) | La cause de l'erreur #418, du script bloqué et des clics perdus pendant que React reconstruisait la page. Désactivé, plus rien n'est masqué, même par une version de l'application qui ne pose pas encore `no-transform`. |
| **Rocket Loader** : désactivé | Speed → Settings → Content Optimization | Il réécrit les balises `<script>`, et Cloudflare ne dit pas qu'il respecte `no-transform`. |
| **Speed Brain** : désactivé | Speed → Settings → Content Optimization | Sans effet ici : les pages ne sont jamais en cache et la CSP utilise un nonce. |
| **Web Analytics** : « Enable with JS Snippet installation », ou « Disable » | Analytics & Logs → Web Analytics → Manage site | Les pages étant marquées `no-transform`, Cloudflare n'ajoute plus son script. Pour garder les statistiques : choisir la première option, copier la valeur `token` de l'extrait proposé dans `CLOUDFLARE_WEB_ANALYTICS_TOKEN` (`.env`), puis `docker compose up -d`. Cloudflare cesse alors de l'ajouter lui-même, et la page ne le charge pas deux fois. Sinon, « Disable » : restent les statistiques du trafic vu par Cloudflare. |

Les pages de défi de Cloudflare (« Just a moment… », Bot Fight Mode) ne sont
pas concernées : il les sert lui-même, avec leur propre politique.

## Rôles & permissions

| Rôle | Droits |
|---|---|
| **Administrateur** | Tout, y compris adhérents, comptabilité, configuration, comptes et rôles |
| **Organisateur** | Créer / modifier les événements, tâches, créneaux et documents ; assigner des utilisateurs ; voir les coordonnées des bénévoles et des invités aux réunions |
| **Membre** | Consulter, gérer l'avancement de ses tâches assignées, s'inscrire comme bénévole ; voit le nom des bénévoles, jamais leurs coordonnées |

Le registre des adhérents (noms, coordonnées, téléphones des fiches) reste
réservé aux administrateurs, y compris lorsqu'il alimente d'autres écrans.

La procédure complète de connexion du serveur MCP à Claude.ai est décrite dans
[`MCP_CLAUDE.md`](MCP_CLAUDE.md).
