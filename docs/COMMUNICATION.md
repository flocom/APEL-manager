# Supports de communication

Entrée **Supports de communication** du menu, réservée aux administrateurs.

## Vidéo de présentation aux parents

Une vidéo en motion design (1920 × 1080, 30 images/s), à projeter en réunion
de rentrée ou à partager aux familles, qui présente l’APEL aux parents :
donner vie à l’école, faire sourire les enfants, créer des souvenirs,
rassembler — et leur donne envie d’adhérer ou de donner un coup de main. Rythmée,
avec des personnages illustrés. Elle est composée avec
[Remotion](https://www.remotion.dev).

### Ce qui est prérempli

Rien n’est à écrire pour obtenir une première version :

- **Couleurs** — tirées du logo de l’école (Configuration → Identité), puis
  ajustées pour rester vives à l’écran : un marine presque noir, un bordeaux
  éteint ou un kaki sont éclaircis et ravivés ; un logo sans couleur (noir et
  blanc, gris) laisse place à une palette par défaut. Voir
  `src/lib/communication/palette.ts`.
- **Textes** — chaque scène a un titre, un sous-titre et une phrase de voix off
  rédigés pour des parents (vouvoiement, ton sobre), à partir du nom de
  l’école, des événements publiés de l’année scolaire, du nombre de familles
  adhérentes, de bénévoles et de rendez-vous (un chiffre inférieur à 5 n’est
  pas montré). Tout est modifiable, scène par scène.
- **Fil de la vidéo** — celui d’une présentation de rentrée : l’accroche
  (« L’APEL, c’est nous. Et ça peut être vous. »), qui nous sommes, les
  rendez-vous de l’année (le prochain, avec sa date), le site où tout se
  trouve, venir prêter main-forte, ce que les contributions financent, le
  lien avec l’école (l’APEL aide les familles au besoin), devenir membre,
  quelques chiffres, l’équipe, puis la fin.
- **Écran final** — les deux portes (devenir membre, prêter main-forte), la cotisation publiée et un QR code vers la page « Nous
  rejoindre », lisible depuis le fond d’une salle. Il suppose que l’adresse
  publique du site (`APP_URL`) est configurée ; sans elle, pas de QR code.
- **Équipe** — les prénoms des comptes administrateurs et organisateurs peuvent
  être repris d’un clic.

### Photos

Photos des bienfaits (achats, sorties, voyages financés…) et des membres, dans
le scope de fichiers privé `media` : elles ne sont jamais servies
publiquement. Elles sont réduites à 1 920 px dans le navigateur avant l’envoi.

La vidéo n’affiche aucune photo tant que l’administrateur n’a pas coché
l’attestation de droit à l’image (accord des personnes photographiées, et des
parents pour les enfants).

### Musique et bruitages

- **Musique générée** — composée par l’application elle-même
  (`src/remotion/class-video/audio-synth.ts`) : aucune question de droits.
- **Musique importée** — un MP3, WAV, OGG ou M4A libre de droits (Pixabay
  Music, YouTube Audio Library…), qui remplace la musique générée.
- La musique baisse automatiquement pendant la voix off.

### Voix off

Trois façons de donner une voix à chaque scène :

1. **Voix intégrée (par défaut)** — des voix françaises open source,
   calculées sur le processeur du serveur. Ni clé d’API, ni service tiers, ni
   carte graphique. Deux familles :

   - **Voix naturelles** ([Supertonic 3](https://huggingface.co/supertone-oss-archive/supertonic-3),
     Supertone Inc., licence OpenRAIL-M), exécutées par
     [ONNX Runtime](https://onnxruntime.ai) : une vraie intonation, deux à
     trois fois plus variée que celle de Piper. Trois à cinq secondes de calcul
     par phrase sur quatre cœurs. C’est le choix par défaut.
   - **Voix légères** ([Piper](https://github.com/rhasspy/piper)), exécutées
     par [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) : plus plates,
     mais une phrase de dix secondes se calcule en une seconde environ.

   | Voix | Famille | Modèle | Licence |
   |---|---|---|---|
   | Camille, Claire (féminines), Julien, Thomas (masculines) | naturelles | Supertonic 3, styles F1, F3, M3, M4 | OpenRAIL-M (Supertone) |
   | Jessica (féminine), Pierre (masculine) | légères | `fr_FR-upmc-medium` | CC-BY-SA 4.0 (UPMC) |
   | Siwis (féminine) | légères | `fr_FR-siwis-medium` | CC-BY 4.0 (SIWIS) |

   La voix « tom » du catalogue Piper est écartée : son jeu de données est sous
   AGPL. Les modèles ne sont pas livrés dans l’image. Ils sont téléchargés au
   premier usage, vérifiés par empreinte SHA-256, puis gardés dans
   `UPLOADS_DIR/.voix` — sous Docker, le volume des fichiers, qui survit aux
   mises à jour. `TTS_MODELS_DIR` permet de choisir un autre dossier.

   - Supertonic 3 : environ 380 Mo depuis `huggingface.co` (révision figée),
     téléchargés dès que l’on enregistre une voix naturelle dans l’écran.
     En mémoire, le modèle occupe quelques centaines de Mo pendant le calcul ;
     il est libéré après dix minutes sans voix générée.
   - Piper : 80 à 90 Mo par modèle depuis les versions publiées de sherpa-onnx
     (`github.com`), à la première voix générée.

   Les silences de tête et de queue sont retirés et le niveau ramené à −1 dB :
   la scène suit le rythme de la phrase, et la voix passe au-dessus de la
   musique.

   Les modules natifs existent pour Linux, macOS et Windows (x64 et arm64). Sur
   une plateforme sans module (hébergement serverless, par exemple), l’écran le
   signale et propose les deux autres voies. À l’installation, ONNX Runtime ne
   télécharge pas ses bibliothèques CUDA (`.npmrc` :
   `onnxruntime-node-install=skip`), inutiles ici.

2. **Services en ligne**, plus expressifs, facturés à l’usage :

   | Service | Modèle | Voix |
   |---|---|---|
   | OpenAI | `gpt-4o-mini-tts`, guidé par une consigne de ton (parent qui s’adresse à d’autres parents) | liste proposée à l’écran (« coral » par défaut) |
   | ElevenLabs | `eleven_multilingual_v2` | identifiant d’une voix française de leur bibliothèque |

   La clé d’API se saisit dans l’écran de la vidéo ; elle est chiffrée comme les
   autres secrets de la Configuration et n’est jamais renvoyée au navigateur.
   Le serveur doit pouvoir joindre `api.openai.com` ou `api.elevenlabs.io`.

3. **Enregistrement au micro** — un parent lit le texte de la scène, affiché
   comme sur un prompteur, réécoute et garde la prise (WebM/Opus, ou MP4/AAC
   sous Safari). Le site autorise le micro pour lui-même seulement
   (`Permissions-Policy: microphone=(self)`).

Les générations sont plafonnées par administrateur : 60 par heure chez un
service en ligne, 200 avec la voix intégrée. Une voix reste attachée au texte
qu’elle lit : modifier la phrase d’une scène la marque « à refaire ». Elle
garde aussi la voix de synthèse qui l’a lue : après un changement de voix, les
scènes lues par l’ancienne sont marquées « Ancienne voix », et « Générer les
voix » les refait.

### Export

L’export se fait **dans le navigateur** de l’administrateur
(`@remotion/web-renderer`, WebCodecs) : rien n’est calculé sur le serveur, qui
n’a besoin ni de Chrome ni de ffmpeg.

- Chrome, Edge ou Safari : **MP4** (H.264 + AAC), lu par les vidéoprojecteurs,
  téléviseurs et PowerPoint.
- Navigateur sans encodeur H.264 : **WebM** (VP9/VP8 + Opus).

### Licence Remotion

Remotion est gratuit pour les associations à but non lucratif
([remotion.dev/license](https://www.remotion.dev/license)) ; l’export le
déclare avec la clé `free-license`. Le signalement d’usage que Remotion
envoie à `remotion.pro` après un export est bloqué par la politique de
sécurité du contenu du site, sans effet sur la vidéo.

## Bilan de l’année pour l’assemblée générale

Le journal de l’année écoulée, à projeter en assemblée générale ou à imprimer.
Il s’ouvre depuis **Supports de communication → Bilan de l’année**, sur l’année
dont l’assemblée va débattre : l’année scolaire précédente, ou l’année en cours
si l’on est en mai ou en juin. Les autres années se choisissent dans le menu.

Une année scolaire va du 1ᵉʳ juillet au 30 juin, comme pour les adhésions.

### Ce qui vient de l’application

Les chiffres ne se saisissent pas : ils sont relus à chaque affichage.

| Page | D’où viennent les chiffres | Ce qui compte |
|---|---|---|
| Le fil de l’année, les temps forts | Événements | Les manifestations publiées (ou archivées), non annulées et déjà passées. Ni les brouillons, ni les réunions. |
| Les bénévoles | Créneaux et inscriptions | Les personnes distinctes — par adresse e-mail, sinon par compte, sinon par nom : un parent présent à trois fêtes compte une fois. Les heures ne sont comptées que pour les créneaux qui ont un début et une fin. |
| Les adhérents | Adhérents | Les fiches actives de l’année ; les cotisations et les dons effectivement réglés. |
| Les comptes | Comptabilité | Les écritures **validées** datées dans l’année. Les brouillons ne comptent pas, et la page le dit quand il en reste. Les retraits et versements d’espèces importés d’un relevé (une sortie de la banque, une entrée en caisse) sont écartés : ils gonfleraient recettes et dépenses du même montant. |
| Les comptes par manifestation | Comptabilité | Toutes les écritures validées rattachées à la manifestation, quelle que soit leur date — comme l’onglet Budget de sa fiche, mouvements internes d’espèces en moins. Seules les manifestations tenues y figurent : le coût d’une manifestation annulée reste dans la page des comptes. Au-delà de huit, les plus petits montants sont regroupés en une ligne. |
| L’an prochain | Événements | Les manifestations publiées de l’année suivante, pas encore passées. |

La trésorerie de fin d’année n’est affichée que si elle peut être établie : il
faut un solde de départ sur au moins un compte, et aucun solde de départ
postérieur à la fin de l’année.

Les montants sont affichés à l’euro, et les écarts (« il reste… », le résultat
d’une manifestation) sont calculés sur ces montants arrondis : ce que la salle
lit s’additionne.

**Limite connue** — un virement entre deux comptes de l’association (compte
courant vers livret, par exemple) saisi comme une dépense d’un côté et une
recette de l’autre compte des deux côtés : seuls les mouvements d’espèces
créés par l’import d’un relevé sont reconnus comme internes.

**Année en cours** — le bilan d’une année qui n’est pas finie ne compte que ce
qui a déjà eu lieu, ne se compare pas à l’année précédente (quatre mois contre
douze ne disent rien), et parle de trésorerie « à ce jour ».

### Quand l’année a laissé peu de données

**Aucun chiffre n’est inventé.** Une page n’existe que si elle a de quoi dire :
moins de cinq bénévoles, moins de cinq adhérents, moins de trois écritures
validées, et la page correspondante s’efface. Le bilan se recompose alors autour
de ce qui reste vrai sans chiffres :

- la une, avec un titre proposé et, faute de chiffres, les quatre missions de
  l’association en images ;
- le mot du bureau, proposé à partir de l’année (chaque phrase n’est écrite que
  si le fait qu’elle énonce existe) ;
- « À quoi sert notre association », qui prend la place de la page des
  chiffres ;
- l’équipe, reprise des comptes administrateurs et organisateurs ;
- la dernière page : les remerciements, trois façons de prendre part et le
  QR code de la page « Nous rejoindre » (il faut `APP_URL`).

L’écran dit sur quoi le bilan repose, et la liste **Pour que le bilan porte**
indique ce qu’il gagnerait à recevoir : deux ou trois temps forts racontés, une
photo, les chiffres que l’application ne connaît pas (élèves partis en sortie,
parts de gâteau vendues), ce que l’association a financé, les projets de l’an
prochain. Tout texte proposé s’efface dès que le bureau écrit le sien.

### La mise en page

Un journal illustré, aux couleurs de l’école : la couleur principale et la
seconde couleur sont tirées du logo (Configuration → Identité), puis assombries
juste ce qu’il faut pour rester lisibles sur le papier — voir
`src/lib/bilan/couleurs.ts`. Sans logo, ou avec un logo sans couleur, le bilan
prend le bleu et le turquoise de l’application.

Chaque page tient en une idée et la montre avant de l’écrire : des silhouettes
que l’on compte (au-delà de soixante, une silhouette en vaut plusieurs, et la
légende le dit), une frise des mois, deux barres pour ce qui est entré et ce
qui est sorti. Les graphiques n’emploient qu’une couleur par série et écrivent
leurs valeurs en clair ; pour les lecteurs d’écran, les classements sont
doublés d’un tableau, et les autres images (silhouettes, jauge, balance des
comptes) portent une description.

Les photos des temps forts vont dans le scope privé `media`, comme celles de la
vidéo, et ne s’affichent qu’une fois le droit à l’image attesté.

### Présenter et imprimer

**Présenter** ouvre le bilan dans un nouvel onglet, une page à la fois :
flèches, espace ou clic pour avancer, `F` (ou le bouton) pour le plein écran. **Imprimer ou PDF**
sort toutes les pages au format 16/9 (33,87 × 19,05 cm) : le PDF s’ouvre dans
n’importe quel logiciel de projection, et une imprimante l’ajuste à sa feuille.

### Figer les chiffres

Tant que rien n’est figé, le bilan suit les données : une écriture validée la
veille de l’assemblée y figure. Une fois l’assemblée tenue, **Figer les
chiffres** arrête le bilan tel qu’il a été présenté — une écriture saisie en
retard ne le modifie plus — et la mention de bas de page porte la date de cet
arrêt. « Suivre de nouveau les données » revient en arrière ; des chiffres
figés ne se figent pas une seconde fois par-dessus les premiers. La comparaison
avec l’année précédente, elle, est toujours relue dans les données.

### Depuis Claude.ai

L’outil MCP `get_annual_review` (administrateurs, lecture seule) rend les
mêmes chiffres que ceux qui seront projetés, la liste des pages et ce qu’il
reste à compléter : de quoi faire rédiger un rapport moral à partir des faits,
sans les recompter autrement.
