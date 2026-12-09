# CFC Révision — Article 32 · Objectif Réussite 2027

Application web de révision pour l’**examen pratique oral** du CFC d’employé-e de commerce, branche Services et administration (répétition par la voie de l’article 32).

Périmètre strict : les cinq tâches partielles de l’examen pratique (TP1 à TP5). Les examens scolaires, la culture générale, les langues, le TPA, les notes d’expérience et les contrôles de compétences des CI ne sont pas traités.

## Démarrer

```bash
npm install
npm run dev            # développement — http://localhost:5173
npm run build          # version de production dans dist/
npm run build:single   # un seul fichier autonome : dist-single/index.html
npm run check:content  # volumes réels et cohérence des contenus (y compris les MP3)
```

Sans Node.js : ouvrir `dist-single/index.html` dans un navigateur. Tout fonctionne hors ligne, sauf la formation audio, dont les MP3 sont servis à côté de la page (`dist/audio/`, donc en ligne sur GitHub Pages ou via `npm run preview`).

## Pile technique

React 18 · TypeScript (strict) · Vite 5 · Tailwind CSS 3 · composants au format shadcn/ui (`src/components/ui`, Radix Dialog) · Lucide React · React Router 6 · Recharts · LocalStorage.

## Architecture

```
src/
  types/            Types du domaine et de l’état persistant
  data/             Données pédagogiques, sans logique
    referentiel.ts  TP, domaines, 23 compétences, sources, points à vérifier
    etapes.ts       Étapes opérationnelles relevées dans les guides fournis
    lessons/        23 leçons (a.ts … e.ts)
    fiches.ts · questions*.ts · cases.ts · roleplays.ts · flashcards.ts · exams.ts · glossary.ts · tp5.ts
    audio/          Catalogue des épisodes (manifest.json) et transcriptions synchronisées (transcripts.json), écrits par le générateur
  services/
    storage.ts      Adaptateur de persistance (LocalStorage, repli mémoire)
    store.ts        État global, actions, sauvegarde automatique, export / import
    srs.ts          Répétition espacée (variante SM-2 à quatre réponses)
    grading.ts      Formule de note, arrondi, résultat d’examen       ← logique d’évaluation
    progress.ts     Progression par compétence et par TP, points faibles ← logique de progression
    planner.ts      Programme de révision et prochaine séance
    search.ts       Moteur de recherche global
    coach.ts        Interface CoachProvider + coach local (sans IA)
    platform.ts     Téléchargement, copie, impression selon le contexte d’exécution
    cloud.ts        Sauvegarde distante facultative (page hébergée sur claude.ai)
    printable.ts    Fiches en HTML imprimable
    audioPlayer.ts  Lecteur audio global (un seul <audio>), reprise, file d’écoute, commandes système
  hooks/            Minuteries, thème, temps de révision, mémorisation de la page
  components/       ui/ (primitives) · layout/ (coquille, navigation, recherche) · shared/
  pages/            Une page par entrée de navigation (Audio.tsx : bibliothèque, mes écoutes, épisode)
audio-src/          Scripts des épisodes (texte), source unique de l’audio et des transcriptions
public/audio/       MP3 générés (un par épisode)
scripts/check-content.ts
scripts/audio/generate.py   Génération des MP3 (synthèse vocale locale)
```

### Règles de conception

- **Trois clics au plus** : barre latérale → tâche partielle → leçon. Recherche globale par `Ctrl/Cmd + K`.
- **Toujours situé** : fil d’Ariane, pastille de TP colorée et code de compétence sur chaque contenu.
- **Nature du contenu toujours visible** : exigence officielle · explication pédagogique · exemple d’entraînement · correction indicative · à vérifier.
- **Aucune donnée inventée** : progression, temps et statistiques ne proviennent que de l’activité enregistrée.
- **La correction vient après l’essai** : questions, cas, jeux de rôle ; jamais pendant le mode examen.
- Accessibilité : contrôle automatique axe-core (WCAG 2.2 AA) sans violation sur 17 écrans, en clair et en sombre ; navigation au clavier, lien d’évitement, alternatives textuelles aux graphiques.

### Calculs

- Note : `(points × 5 ÷ 45) + 1`, arrondie à la demi-note ou à la note entière supérieure (guide CIFC 2026, p. 31) ; 4,0 dès 23 points.
- Compétence : 25 % leçon · 20 % mini-quiz · 35 % moyenne des cinq derniers entraînements évalués · 20 % flashcards consolidées.
- TP5 : 40 % préparation (deux compétences choisies et justifiées, une situation complète pour chacune) · 60 % entraînements TP5.

## Formation audio

La rubrique **Formation audio** permet de réviser en écoutant (transports, marche, maison). Elle contient @N@ épisodes, soit @DUR@ d’écoute (@MO@ Mo de MP3) :

| Série | Épisodes | Contenu |
| --- | --- | --- |
| Cours par domaine | 5 | Un cours complet par DCO (A à E) : logique du domaine, compétences, mise en situation |
| Épisodes par compétence | 23 | a1 à e4 : explication, méthode, exemple professionnel, erreur fréquente, conseil d’examen, question |
| Tâches partielles | 5 | TP1 à TP5 : déroulement et critères de la directive, stratégie, exemple commenté |
| Simulations d’examen oral | 5 | Un cas d’entraînement par TP, avec temps de réflexion (silences) et réponses modèles |
| Méthodes et erreurs à éviter | 5 | Préparation de 15 minutes, structure d’une réponse, dix erreurs, scénarios alternatifs, révision et jour J |

Ce sont des **textes originaux écrits pour l’oreille**, pas des lectures des fiches. Les règles d’examen citées viennent de la directive « Travail pratique » et du guide CIFC ; les cas, les entreprises et les personnes sont fictifs ; les simulations sont signalées comme des exercices d’entraînement, pas comme des sujets officiels.

### Lecteur

Lecture, pause et reprise · ± 15 secondes · vitesse de 0,75× à 2× · enchaînement automatique de l’épisode suivant · téléchargement du MP3 · transcription synchronisée (le paragraphe lu est mis en évidence ; un clic reprend la lecture à cet endroit) · chapitres · favoris · historique · progression enregistrée automatiquement (position de reprise, épisodes écoutés) · filtres par type, DCO, compétence et TP · mode sombre.

Le lecteur reste affiché pendant la navigation. Il utilise l’API Media Session : sur smartphone, les commandes apparaissent sur l’écran verrouillé et dans le casque, et la lecture continue en arrière-plan **lorsque le navigateur l’autorise** (c’est le cas habituel d’Android/Chrome et d’iOS/Safari pour un élément audio lancé par l’utilisateur ; le système peut toutefois suspendre l’onglet). Pour une écoute garantie hors ligne, télécharge les MP3 et ouvre-les dans ton application de musique ou de podcasts.

Le temps d’écoute réel est ajouté au temps de révision. Les données d’écoute sont rangées dans l’état existant (`audio` dans `cfc-revision:v1`) : les sauvegardes et la progression des versions précédentes sont reprises telles quelles.

### Technologie de synthèse vocale

Solutions examinées : les API en ligne (Azure, Google, ElevenLabs, OpenAI…) offrent les voix les plus naturelles, mais exigent une clé et sont facturées à l’usage ; la synthèse du navigateur (Web Speech API) est gratuite mais sa qualité varie selon l’appareil, elle ne permet ni téléchargement ni lecture en arrière-plan fiable ; les modèles libres exécutés localement (Piper, Kokoro) produisent de vrais fichiers sans clé ni coût.

Choix retenu : **Kokoro v1.0** (modèle libre, licence Apache 2.0), voix française `ff_siwis`, exécuté hors ligne. Les MP3 sont générés une fois et servis comme fichiers statiques : **aucune clé API, aucun appel à un service tiers, aucun coût à l’écoute**. Encodage : mono, 24 kHz, 40 kbit/s (environ 0,3 Mo par minute).

Limite connue : c’est une voix de synthèse. La diction est claire, mais l’intonation reste plus régulière que celle d’une personne, et un mot peut être accentué de façon inhabituelle. Les sigles sont épelés par une table de prononciation (`SPEAK` dans le générateur).

### Régénérer ou ajouter un épisode

```bash
pip install kokoro-onnx soundfile numpy        # et ffmpeg installé
B=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
curl -L -o scripts/audio/kokoro-v1.0.fp16.onnx $B/kokoro-v1.0.fp16.onnx
curl -L -o scripts/audio/voices-v1.0.bin      $B/voices-v1.0.bin

python scripts/audio/generate.py --check       # contrôle la prononciation (sigles, mots lus à l’anglaise)
python scripts/audio/generate.py               # génère uniquement les épisodes nouveaux ou modifiés
python scripts/audio/generate.py --shard 0/2 & python scripts/audio/generate.py --shard 1/2   # sur deux processeurs
```

Un épisode = un fichier `audio-src/NNN-nom.md` : en-tête (`id`, `type`, `titre`, `resume`, `ordre`, et selon le cas `dco`, `comp`, `tp`), une ligne `---`, puis le texte. `## Titre` crée un chapitre, `[pause 30]` insère trente secondes de silence. Le générateur écrit le MP3, le catalogue et la transcription synchronisée ; l’application n’affiche que les épisodes réellement générés, et `npm run check:content` échoue si un script n’a pas son MP3. Compter environ 35 secondes de calcul par minute d’audio et par processeur.

## Couverture des contenus (vérifiée par `npm run check:content`)

| Contenu | Objectif | Livré |
| --- | --- | --- |
| Leçons (compétences non optionnelles) | 23 | 23 |
| Fiches de révision | 50 | 56 (dont les 18 méthodes demandées) |
| Questions orales | 150 | 150 (138 par compétence + 12 TP5 ; trois niveaux) |
| Cas pratiques | 30 | 30 (TP1 : 8 · TP2 : 9 · TP3 : 7 · TP4 : 6) |
| Jeux de rôle | — | 12 (6 TP3, 6 TP4) |
| Flashcards | 100 | 108 |
| Questions de quiz | — | 69 |
| Examens blancs complets | 5 | 5 |
| Glossaire | — | 88 termes |
| Épisodes audio (MP3) | 5 cours, 23 compétences, 5 TP, simulations, méthodes | @N@ (5 + 23 + 5 + 5 + 5), @DUR@ |

## Sources et limites

Analysés :

- Directive « Travail pratique » Employée/Employé de commerce CFC SA, CIFC Suisse, 10.10.2025 (28 pages) — **référence pour le déroulement, les critères et la grille d’évaluation**
- Guide CIFC « Employé-e-s de commerce CFC Services et administration », version 2026 (36 pages)
- Série zéro 1 du travail pratique, version candidat-e-s (20.10.2025)
- Vue d’ensemble des compétences opérationnelles (2023)
- 73 mandats pratiques et guides pratiques Konvink (captures d’écran lues par OCR)
- Fiche de révision personnelle du 6 juin 2026

Repris tels quels des documents officiels : structure de l’examen, déroulement en étapes de chaque tâche partielle, pondération de 20 %, moyens auxiliaires, trois critères par tâche avec le descripteur « 3 points », niveaux de qualité de 0 à 3, quatre étapes et critères du TP5, formule et arrondi de la note, intitulés des compétences.

**Toujours absent** : la série zéro en version expert-e-s (solutions, tâche 5). Les corrections des cas, questions et examens blancs sont donc indicatives ; aucune question n’est une question officielle d’examen.

**À confirmer auprès de la CIFC Vaud** : le domaine spécifique du TP4 attribué à un candidat article 32 (la directive le lie au contrôle de compétences CI 2).

## Évolutions prévues par l’architecture

- **Coach IA** : écrire une classe `RemoteCoach implements CoachProvider` qui appelle un service côté serveur détenant la clé, puis remplacer l’export `coach`. Aucune clé dans le frontend.
- **Supabase** : fournir un `StorageAdapter` distant ; `cloud.ts` montre le contrat (lecture au démarrage, la copie la plus récente gagne, écriture différée).
- **Compétences optionnelles** (c6, d5, d6, e5, e6) : listées séparément, non intégrées tant que leur pertinence n’est pas confirmée.
- **IndexedDB** si le volume de données personnelles l’exige.
