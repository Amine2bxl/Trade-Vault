import type { Field, FileRejection } from "../../features/journal/csvImport";
import type { PatternId } from "@/domain/mistakeCost";

/**
 * Textes de l'outil public. Même contrat que `contact-content.ts` : la page vit
 * hors de l'application, et ses textes n'alourdissent pas le dictionnaire que
 * charge toute la vitrine. Accords : voir `shared/plural`.
 */
const en = {
  tag: "Free tool",
  h1: "What did your trading mistakes cost you?",
  sub: "Drop your broker's trade history. You get the amount, the trades behind it, and what the sample can't prove.",
  drop: "Drop your CSV or MetaTrader report here",
  choose: "Choose a file",
  example: "Try with an example file",
  privacy:
    "Your file stays on this device. It is read and analysed in this page, never uploaded. No account needed.",
  errors: {
    tooLarge: "This file is over 10 MB. Split your export into several files.",
    notCsv:
      "This is neither a CSV nor a MetaTrader HTML report. Export your trade history in one of these formats.",
    notReport:
      "No closed trade found on this page. Choose the HTML report of your MetaTrader account history.",
    empty: "This file is empty.",
    noHeaders: "No column names or rows found in this file.",
    unreadable: "This file can't be read as text. Export it again as CSV.",
    orders:
      "This is an order list, not closed trades. Export the list of trades, or import it in TradeVault, which rebuilds trades from orders.",
  } satisfies Record<FileRejection | "unreadable" | "orders" | "notReport", string>,
  previewTitle: "Check what was read",
  exampleBadge: "Example file, invented data",
  format: "Format: {name}",
  formatUnknown: "Columns recognised by name",
  read: "{n} [trade|trades] read",
  ignored: "{n} [row|rows] ignored, no readable date, market or result",
  notInFile: "Not in this file",
  fields: {
    date: "Date",
    symbol: "Market",
    pnl: "Result",
    entryTime: "Entry time",
    exitTime: "Exit time",
    risk: "Risk",
  } satisfies Partial<Record<Field, string>>,
  dateOrder: "Date order",
  dmy: "Day / month",
  mdy: "Month / day",
  dateAsk: "Both orders are possible in this file. Check the dates below.",
  dateMixed: "This file mixes both date orders. Export it again with one format.",
  currency: "Currency",
  noCurrency: "None",
  analyse: "See the result",
  otherFile: "Another file",
  needColumns: "Pick a column for the date, the market and the result.",
  noTrades: "No trade could be read with these columns.",
  tooFewTitle: "{n} [trade|trades]: too few to put a number on it",
  tooFewBody: "From {min} trades on, this page gives an amount. Export a longer period.",
  resultCost: "These trades cost you",
  resultGain: "These trades did not cost you anything",
  resultNone: "Nothing to report in this file",
  resultNoneBody: "None of the behaviours below comes up {min} times or more.",
  resultLine:
    "{n} [trade|trades] out of {total} match at least one behaviour below. Winners are included, and each trade counts once.",
  share: "Equal to {pct} of all your losses",
  imageCost: "These trades cost me",
  imageGain: "These trades did not cost me anything",
  imageShare: "These trades, against all my losses",
  curveActual: "Your result",
  curveWithout: "Without these trades",
  curveNote: "Same file, these trades removed. Arithmetic, not a forecast.",
  file: "In this file",
  net: "Net result",
  winRate: "Win rate",
  trades: "Trades",
  daysTraded: "Days traded",
  patternsTitle: "Where it comes from",
  patterns: {
    quickReentry: {
      name: "Quick re-entry after a loss",
      rule: "Opened within {t} minutes of a losing trade.",
    },
    afterTwoLosses: {
      name: "Carrying on after two losses",
      rule: "Opened the same day, after two losses in a row.",
    },
    beyondUsualCount: {
      name: "More trades than usual",
      rule: "Beyond {t} trades in the day, more than you take on three days out of four.",
    },
    riskUpAfterLoss: {
      name: "More risk after a loss",
      rule: "Risk at least 1.5 times your usual {t}, right after a losing trade.",
    },
    oversizedLoss: {
      name: "Losses out of proportion",
      rule: "Only the part beyond {t}, twice your usual loss.",
    },
  } satisfies Record<PatternId, { name: string; rule: string }>,
  cases: "{n} [case|cases]",
  notEnough: "Too few cases for an amount",
  none: "None found",
  missing: {
    time: "No trade times in this file",
    risk: "No risk column in this file",
    history: "At least 10 trading days needed",
  },
  mayBeChance: "The gap with your other trades may be chance",
  isClear: "Clear gap with your other trades",
  limitsTitle: "What this does not say",
  limits: [
    "A CSV holds no intention and no emotion. These are facts found in the file, not a diagnosis.",
    "A trade that lost money is not always a mistake, and a mistake sometimes wins.",
    "The result column is taken as it is. If it leaves out fees, so does this page.",
    "Past trades prove nothing about the next ones.",
  ],
  save: "Save the image",
  shareCta: "Share",
  hideAmounts: "Hide amounts",
  shareTitle: "What my trades cost me",
  imageFailed: "The image could not be created in this browser.",
  ctaTitle: "Next, find out why.",
  ctaBody:
    "In TradeVault you note what the file can't hold: your plan, your setup, your mistakes. Importing your history is free and unlimited.",
  cta: "Create my free journal",
  faqHow: "Which files work?",
  faqHowBody:
    "Any CSV with one row per closed trade: a date, a market and a result. Entry and exit times unlock most of the checks. NinjaTrader, TopStep and TradingView exports are recognised. MetaTrader 4 and 5: use the HTML report of your account history.",
  home: "Home",
};

export type ToolCopy = typeof en;

const fr: ToolCopy = {
  tag: "Outil gratuit",
  h1: "Combien tes erreurs de trading t'ont-elles coûté ?",
  sub: "Dépose l'historique de ton broker. Tu obtiens le montant, les trades derrière, et ce que l'échantillon ne prouve pas.",
  drop: "Dépose ton CSV ou ton rapport MetaTrader ici",
  choose: "Choisir un fichier",
  example: "Essayer avec un fichier d'exemple",
  privacy:
    "Ton fichier reste sur cet appareil. Il est lu et analysé dans cette page, jamais envoyé. Aucun compte nécessaire.",
  errors: {
    tooLarge: "Ce fichier dépasse 10 Mo. Découpe ton export en plusieurs fichiers.",
    notCsv:
      "Ce fichier n'est ni un CSV ni un rapport HTML de MetaTrader. Exporte ton historique dans l'un de ces formats.",
    notReport:
      "Aucun trade fermé dans cette page. Choisis le rapport HTML de l'historique de ton compte MetaTrader.",
    empty: "Ce fichier est vide.",
    noHeaders: "Aucun nom de colonne ni aucune ligne dans ce fichier.",
    unreadable: "Ce fichier ne se lit pas comme du texte. Exporte-le à nouveau en CSV.",
    orders:
      "C'est une liste d'ordres, pas de trades clos. Exporte la liste des trades, ou importe-la dans TradeVault, qui reconstitue les trades depuis les ordres.",
  },
  previewTitle: "Vérifie ce qui a été lu",
  exampleBadge: "Fichier d'exemple, données inventées",
  format: "Format : {name}",
  formatUnknown: "Colonnes reconnues par leur nom",
  read: "{n} [trade lu~trades lus]",
  ignored: "{n} [ligne ignorée~lignes ignorées], sans date, marché ou résultat lisible",
  notInFile: "Absent du fichier",
  fields: {
    date: "Date",
    symbol: "Marché",
    pnl: "Résultat",
    entryTime: "Heure d'entrée",
    exitTime: "Heure de sortie",
    risk: "Risque",
  },
  dateOrder: "Ordre des dates",
  dmy: "Jour / mois",
  mdy: "Mois / jour",
  dateAsk: "Les deux ordres sont possibles dans ce fichier. Vérifie les dates ci-dessous.",
  dateMixed:
    "Ce fichier mélange les deux ordres de date. Exporte-le à nouveau dans un seul format.",
  currency: "Devise",
  noCurrency: "Aucune",
  analyse: "Voir le résultat",
  otherFile: "Autre fichier",
  needColumns: "Choisis une colonne pour la date, le marché et le résultat.",
  noTrades: "Aucun trade lisible avec ces colonnes.",
  tooFewTitle: "{n} [trade~trades] : trop peu pour donner un montant",
  tooFewBody:
    "Cette page donne un montant à partir de {min} trades. Exporte une période plus longue.",
  resultCost: "Ces trades t'ont coûté",
  resultGain: "Ces trades ne t'ont rien coûté",
  resultNone: "Rien à signaler dans ce fichier",
  resultNoneBody: "Aucun des comportements ci-dessous ne revient {min} fois ou plus.",
  resultLine:
    "{n} [trade~trades] sur {total} [correspond~correspondent] à au moins un comportement ci-dessous. Les gagnants sont compris, et chaque trade compte une seule fois.",
  share: "Soit l'équivalent de {pct} de toutes tes pertes",
  imageCost: "Ces trades m'ont coûté",
  imageGain: "Ces trades ne m'ont rien coûté",
  imageShare: "Ces trades, rapportés à toutes mes pertes",
  curveActual: "Ton résultat",
  curveWithout: "Sans ces trades",
  curveNote: "Le même fichier, ces trades retirés. Une soustraction, pas une prévision.",
  file: "Dans ce fichier",
  net: "Résultat net",
  winRate: "Taux de réussite",
  trades: "Trades",
  daysTraded: "Jours tradés",
  patternsTitle: "D'où ça vient",
  patterns: {
    quickReentry: {
      name: "Reprise rapide après une perte",
      rule: "Ouvert dans les {t} minutes qui suivent un trade perdant.",
    },
    afterTwoLosses: {
      name: "Continuer après deux pertes",
      rule: "Ouvert le même jour, après deux pertes d'affilée.",
    },
    beyondUsualCount: {
      name: "Plus de trades que d'habitude",
      rule: "Au-delà de {t} trades dans la journée, plus que trois jours sur quatre.",
    },
    riskUpAfterLoss: {
      name: "Plus de risque après une perte",
      rule: "Risque d'au moins 1,5 fois ton habituel ({t}), juste après un trade perdant.",
    },
    oversizedLoss: {
      name: "Pertes hors norme",
      rule: "Seulement la part au-delà de {t}, deux fois ta perte habituelle.",
    },
  },
  cases: "{n} cas",
  notEnough: "Trop peu de cas pour un montant",
  none: "Aucun cas",
  missing: {
    time: "Pas d'heure de trade dans ce fichier",
    risk: "Pas de colonne de risque dans ce fichier",
    history: "Il faut au moins 10 jours tradés",
  },
  mayBeChance: "L'écart avec tes autres trades peut venir du hasard",
  isClear: "Écart net avec tes autres trades",
  limitsTitle: "Ce que ça ne dit pas",
  limits: [
    "Un CSV ne contient ni intention ni émotion. Ce sont des faits lus dans le fichier, pas un diagnostic.",
    "Un trade perdant n'est pas toujours une erreur, et une erreur gagne parfois.",
    "La colonne de résultat est prise telle quelle. Si elle ne compte pas les frais, cette page non plus.",
    "Des trades passés ne prouvent rien sur les prochains.",
  ],
  save: "Enregistrer l'image",
  shareCta: "Partager",
  hideAmounts: "Masquer les montants",
  shareTitle: "Ce que mes trades m'ont coûté",
  imageFailed: "L'image n'a pas pu être créée dans ce navigateur.",
  ctaTitle: "Maintenant, trouve pourquoi.",
  ctaBody:
    "Dans TradeVault, tu notes ce que le fichier ne peut pas contenir : ton plan, ton setup, tes erreurs. L'import de ton historique est gratuit et illimité.",
  cta: "Créer mon journal gratuit",
  faqHow: "Quels fichiers marchent ?",
  faqHowBody:
    "Tout CSV avec une ligne par trade clos : une date, un marché et un résultat. Les heures d'entrée et de sortie ouvrent la plupart des vérifications. Les exports NinjaTrader, TopStep et TradingView sont reconnus. MetaTrader 4 et 5 : utilise le rapport HTML de l'historique du compte.",
  home: "Accueil",
};

export const COPY = { en, fr } as const;
