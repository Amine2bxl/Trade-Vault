# Recherches déjà faites

À lire avant toute recherche externe. Une entrée périmée se refait, puis se remplace.

## Fiche

```
### Sujet
Date · Agent · À revoir le
Question :
Réponse :
Source d'origine, documentation officielle, dépôt :
Licence, maintenance :
Compatibilité, dépendances :
Sécurité, performance :
Proposition d'intégration :
```

## Entrées

### Concurrents : Alltra, Orbita, Liquid Journal
2026-12-29 · Claude Mac · À revoir le 2027-03-29
Question : que font-ils que TradeVault ne fait pas, et où TradeVault est-il devant ?
Source : leurs pages publiques seulement (alltra.app, Orbita, Liquid Journal). Aucun compte
créé, donc rien n'est dit de la qualité réelle des écrans.

| Sujet | Alltra | Orbita | Liquid | TradeVault | Suite |
| --- | --- | --- | --- | --- | --- |
| Synchronisation | 15 courtiers et prop firms futures | MT5, gratuite | Tradovate et Rithmic gratuites, d'autres annoncées | Tradovate | Manque : MT5 (TV-018) |
| Import de fichier | CSV, Excel, PDF | CSV, payant | CSV, payant | CSV, MetaTrader, gratuit | Devant sur le gratuit ; Excel (TV-021) |
| Erreurs chiffrées | non mis en avant | coût de 5 habitudes | 14 motifs | coût par erreur, 4 familles, outil public | Devant : à montrer dès l'arrivée |
| Prop firms | frais et payouts, rendement par firme | suivi des défis, payouts | règles de 46 firmes, payouts | registre par compte | Manque : rendement par firme (TV-020) |
| Partage | non vu | cartes | cartes et vidéos ; cité dans leurs avis comme source d'arrivée | carte du coût des erreurs | Manque dans l'app (TV-019) |
| Replay | depuis 2010 | testeur de stratégie | non vu | extension sur les sites de replay | Ne pas copier : coût des données |
| Communauté | duels | rangs | fil, groupes, direct | non | Ne pas copier : modération, hors du but |
| Rapport fiscal | non vu | oui, payant | non vu | non | À étudier par pays, risque juridique |
| Langues | non vu | 6 | non vu | 12, dont 10 partielles | Devant si complétées (OWN-4) |

Proposition d'intégration : garder l'angle « ce que tes erreurs t'ont coûté » et supprimer la
saisie. Les tâches TV-018 à TV-021 en viennent.

### Bibliothèques d'interface
2026-12-29 · Claude Mac · À revoir le 2027-06-29
Question : lesquelles méritent une place dans TradeVault ?
Vérifié : licence, dernier commit, dépendances déclarées. Pas vérifié : poids réel,
accessibilité, performance. À mesurer avant toute adoption.

| Bibliothèque | Licence | Activité | Verdict |
| --- | --- | --- | --- |
| EvilCharts | MIT | 2026-10 | Meilleure piste pour les graphiques, mais écrite pour Recharts 3.8 ; le dépôt est en 2.15 (TV-022 d'abord) |
| Transitions.dev | gratuite en produit commercial, redistribution interdite | 2026-12 | Oui, au cas par cas : du CSS à copier, pas de dépendance |
| Libraries.dev (`metal-fx`) | MIT | 2026-12 | Essai possible sur la vitrine seulement : WebGL, et l'app a déjà son métal |
| beUI | MIT | 2026-12 | Réserve : copier un composant si un besoin précis apparaît |
| BoardUI | MIT, version Pro payante | 2026-12 | Non : apporte React Aria et TanStack Table, double nos primitives |
| Arc UI, AffectUI, Bencho | MIT | 2026-12 | Non : pas de besoin identifié |
| Kobra | non vérifiée | non vérifiée | Non : suppose shadcn/ui |
| Grainient, Jiro | payantes | sans objet | Non : dégradés et modèles génériques, contraires au design |
| HorizonX | inconnue | site injoignable | Non évaluée |

### Bibliothèques et concurrents, vus dans Chrome (TV-027)
2026-12-29 · Claude Windows · À revoir le 2027-06-29
Vérifié : pages publiques ouvertes dans le navigateur, licence et dépendances dans npm et GitHub.
Pas vérifié : poids réel, accessibilité, code payant.
- **EvilCharts** (Recharts et ECharts, à copier) : barres hachurées et graphiques en gris reprises
  comme idées, sans code copié.
- **BoardUI** : 110 composants, `boardui` 0.5.13 (MIT) est un outil en ligne de commande qui dépend de PostHog
  (mesure d'audience). Non.
- **metal-fx** 2.0.11 : MIT, aucune dépendance, React seulement. Reste un essai possible sur la vitrine.
- **bencho** 0.2.0 : MIT dans npm, sans dépôt déclaré ; rien ne prouve que ce paquet vient de bencho.dev.
- **Kobra** : plus de 120 composants shadcn/ui, partie payante ; le paquet npm `kobra` (2020) n'a aucun rapport.
- **Grainient** (dégradés) et **Jiro** (modèles de sites, accès à vie payant) : rien pour l'application.
- **HorizonX** : toujours pas évalué.
- **Alltra** : noir et blanc, badges neutres, montants peu colorés. **Orbita** : journée en frise avec
  l'heure courante. **Liquid Journal** : « meilleur setup » et « habitude la plus chère » en tête.
- Retenu pour Statistiques : trois parties, un point par trade, pertes creuses ou hachurées.
  Aucune dépendance ajoutée.

### Direction visuelle et formes de graphiques, avis de ChatGPT et Gemini
2026-12-29 · Claude Mac · À revoir à la prochaine refonte
Question posée dans leurs sites, sans donnée d'utilisateur. Réponses à lire comme des avis, pas des mesures.
- **ChatGPT** : garder la direction, avec plus de retenue sur le chrome ; la courbe en vedette,
  mais le P&L lisible sans elle ; pas de jauges circulaires ; lignes de journal alignées.
- **Gemini** : sur téléphone, période et P&L, puis courbe (268 px), réglette, trades ; creux sous la
  courbe ; zéro, signe, côté et hachure pour lire sans couleur ; Statistiques en trois groupes
  (avantage, horaires, discipline), environ 7 blocs ; flou de 8 px au plus sur 2 surfaces.
- Retenu : D-042. Écarté : la réglette qui défile de côté sur téléphone (ChatGPT), une mesure cachée
  n'est pas lue ; les trades propres sortis du tableau de bord (Gemini).
- **Seconde lecture, ChatGPT, sur les écrans refaits (2026-12-29)**. Retenu : classement des erreurs
  remonté, étapes de la checklist hiérarchisées, buste de Jarvis réduit quand une conversation est
  ouverte. Écarté : « remplacer les quatre cartes » du tableau de bord, qui sont déjà une seule
  réglette ; retirer le buste, signature du produit.

### Pourquoi les traders abandonnent leur journal
2026-12-29 · Claude Mac · À revoir le 2027-03-29
Réponse : la saisie manuelle revient partout comme première cause. Preuve faible : ce sont
surtout des articles de vendeurs de journaux ([TradeZella](https://www.tradezella.com/blog/trading-journal-guide),
[JournalPlus](https://journalplus.co/blog/trading-journal-api-automation)). Aucun fil Reddit ni
message X trouvé ; à compléter en parlant à de vrais utilisateurs.

### Format des rapports MetaTrader
2026-12-29 · Claude Mac · À revoir si un fichier est refusé
Réponse : MetaTrader exporte une page HTML (MT5 aussi en XLSX), jamais de CSV. Lu par
`src/app/features/journal/metatraderReport.ts`.
Sources : [aide MT5](https://www.metatrader5.com/ja/terminal/help/trading_advanced/history_report),
[article MQL5 5436](https://www.mql5.com/en/articles/5436).

### React Bits PillNav
2026-12-30 · Hermes · À revoir le 2027-06-30
Question : réutiliser l'animation PillNav pour les quatre liens de la vitrine tout en gardant les CTA propres à TradeVault ?
Source d'origine : [page officielle Pill Nav](https://www.reactbits.dev/components/pill-nav) ; [composant upstream](https://github.com/DavidHDev/react-bits/tree/main/src/content/Components/PillNav).
Licence, maintenance : l'API GitHub indique `NOASSERTION`; le `LICENSE.md` upstream consulté le 2026-12-30 indique MIT + Commons Clause v1.0, Copyright (c) 2026 David Haz. Usage commercial comme partie d'une application autorisé ; distribution du composant seul, en bundle ou comme port interdite. Avis et permission inclus dans [`src/shared/ui/PillNav.LICENSE.md`](../src/shared/ui/PillNav.LICENSE.md). Le dépôt upstream était actif, dernier `updated_at` API : 2026-12-30.
Compatibilité, dépendances : adaptation TypeScript/React avec CSS local ; aucun paquet ajouté. `typecheck` et build passent sur la branche intégrée.
Sécurité, performance : aucun appel réseau ; interaction/focus/clavier et animations côté navigateur. Vérifier mobile et `prefers-reduced-motion` avant tout réemploi hors de la navigation publique.
Proposition d'intégration : conserver uniquement dans la navigation publique, sans exporter le composant comme paquet autonome ; les CTA restent alignés via les classes TradeVault.

Études plus anciennes : [`memory/DECISIONS.md`](memory/DECISIONS.md) et
[`BACKTEST_SYNC.md`](BACKTEST_SYNC.md).
