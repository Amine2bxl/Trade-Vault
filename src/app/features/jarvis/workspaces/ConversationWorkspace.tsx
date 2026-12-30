import { getCurrency } from "@/shared/currency";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Eraser, RotateCcw, Square, Volume2, Zap } from "@/shared/ui/icons";
import { loadOnboarding, type OnboardingData } from "@/app/store";
import { JarvisMark, type JarvisOrbState } from "@/shared/ui";
import PromptBar, { type PromptBarModel } from "../PromptBar";
import Composer from "../Composer";
import { ChartLineData01Icon, File02Icon, Globe02Icon } from "@hugeicons/core-free-icons";
import { VoiceBar } from "../components/VoiceBar";
import { LiveStage } from "../components/LiveStage";
import { jarvisMode, useElapsed } from "../neuralMode";
import {
  getSpeechRecognition,
  speechLangTag,
  useVoiceConversation,
  type SpeechRecognitionLike,
} from "../voiceConversation";
import { AI_LIMITS } from "@/domain/ai-limits";
import { cn } from "@/shared/ui/cn";
import { responseTextOf } from "../responseText";
import { ResponseActions } from "../components/ResponseActions";
import { numericText } from "@/shared/ui/NumericText";
import TypedAnswer from "../TypedAnswer";
import { setJarvisActivity } from "../activity";
import { useJarvisVoice } from "../jarvisVoice";
import { askCoach, getJarvisModels } from "@/backend/coach.functions";
import { extractMemory } from "@/backend/memory.functions";
import { buildCoachV1Payload, recentTrades, seedProfileMemory } from "../aiContext";
import { useAccounts } from "@/app/contexts/AccountContext";
import { loadScenarios } from "@/app/store/simulations";
import { buildDataset } from "@/modules/probability/dataset";
import { ENGINE_VERSION, runSimulation, type SimulationConfig } from "@/modules/probability/engine";
import type { SimDataset } from "@/modules/probability/dataset";
import { detectWhatIf } from "@/modules/probability/intent";
import { applyLever } from "@/modules/probability/sensitivity";
import type { CoachV1Payload } from "../aiContext";
import { isCalibrated } from "@/app/trading/accountCalibration";
import { loadMemory, remember, type MemoryEntry } from "@/modules/ai/memory";
import { shouldAttemptExtraction } from "@/modules/ai/memory-extract";
import { useTradingRules } from "@/app/trading/useTradingRules";
import { useGoalProgress } from "@/app/features/goals/useGoalProgress";
import { ADHERENCE_WINDOW_DAYS, computeRuleAdherence } from "@/app/trading/ruleAdherence";
import { useVerifiedBalances } from "@/app/trading/useBalanceLedger";
import { loadTradingRules, saveTradingRules } from "@/app/trading/tradingRules";
import { computeBehaviorSignals } from "../behaviorSignals";
import { useContextQuestions } from "../insights/useDailyFocus";
import { useSubscription } from "@/app/hooks/useSubscription";
import { useEdgeScore } from "@/app/trading/useEdgeScore";
import { EDGE_WINDOW_DAYS } from "@/domain/edgeScore";
import { loadTodaySession } from "@/app/store";
import {
  loadTradeIntents,
  loadTradeReflections,
  type TradeIntent,
  type TradeReflection,
} from "@/app/store/tradeIntel";
import { useT } from "@/app/i18n/LanguageContext";
import { useAuth } from "@/app/contexts/AuthContext";
import { useToast } from "@/app/contexts/ToastContext";
import { exceedsDailyLimit, incrementAiUsage, jarvisDailyLimit } from "../aiUsage";
import { effectiveCopyLang, readAutoSpeak } from "../prefs";
import { jarvisConversationStore, peekMessages } from "../conversations";
import {
  listenJarvisThread,
  pendingQuestion,
  startJarvisRequest,
  type JarvisResult,
} from "../pending";
import { BlockList } from "../BlockRenderer";
import { historyTextOf } from "../history";
import type { JarvisMessage, JarvisToolBlock } from "../blocks";
import type { JarvisWorkspaceProps } from "../workspaces";
import { todayLocalDate } from "@/shared/calendar-date";

/**
 * ConversationWorkspace - le module CHAT de Jarvis (multi-conversations).
 *
 * Jarvis est une plateforme ; le chat n'est qu'UN workspace parmi d'autres.
 * Chaque conversation est identifiée par `context.conversationId` et persistée
 * via le ConversationStore. Aucun contenu IA n'est rendu directement - tout
 * passe par `BlockList`.
 */

const JARVIS_SOURCES = [
  {
    key: "trades",
    name: "Mes trades",
    description: "Le contexte de ton journal",
    icon: ChartLineData01Icon,
  },
  { key: "web", name: "Web", description: "Recherche en direct", icon: Globe02Icon },
  { key: "notes", name: "Notes", description: "Notes de la conversation", icon: File02Icon },
];

const JARVIS_COMMANDS = [
  { key: "briefing", name: "/briefing", description: "Le point du jour : priorité et action" },
  { key: "risk", name: "/risk", description: "Audit du risque : taille, overtrading" },
  { key: "discipline", name: "/discipline", description: "La règle que tu enfreins le plus" },
  { key: "plan", name: "/plan", description: "Un plan de 3 étapes pour la semaine" },
];

const FALLBACK_MODELS: PromptBarModel[] = [{ key: "auto", name: "Jarvis Auto", tag: "Auto" }];
const MODEL_STORAGE_KEY = "tv:jarvis:model";
const JARVIS_EFFORTS = ["Rapide", "Standard", "Approfondi"];

function genId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Texte affichable d'un message (bulle utilisateur). */
function textOf(m: JarvisMessage): string {
  const md = m.blocks.find((b) => b.type === "markdown");
  return md && md.type === "markdown" ? md.content : "";
}

/** Le texte d'une réponse tel qu'il se DIT : sans Markdown, borné à la limite
 *  de la voix (600 caractères). Une voix qui lit « astérisque astérisque » ou
 *  des barres de tableau ne se lit plus comme un agent. */
function spokenOf(m: JarvisMessage): string {
  return textOf(m)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\|[^\n]*\|/g, " ")
    .replace(/^#+\s*/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/[*_`>#]/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
}

/** 4xx (quota, validation, auth) → non rétentable ; 5xx/réseau → rétentable. */
/**
 * Ce que le serveur a VRAIMENT répondu. Tout finissait en « Something went
 * wrong » : un quota atteint, une session expirée et une panne réseau se
 * lisaient pareil, et le trader ne savait pas s'il devait attendre, se
 * reconnecter ou passer Pro.
 */
type CoachErrorKind = "quota" | "pro" | "rate" | "auth" | "network" | "busy" | "outage";

/**
 * Le serveur a répondu, mais SANS l'IA (fournisseur saturé ou en panne).
 * C'était servi comme une réponse, coiffée d'un bandeau « analyse hors
 * ligne » : le trader croyait lire une analyse. C'est une erreur, dite comme
 * telle, avec « Réessayer ».
 */
class CoachUnavailableError extends Error {
  constructor(readonly reason: "busy" | "outage") {
    super(`AI_UNAVAILABLE:${reason}`);
    this.name = "CoachUnavailableError";
  }
}

function coachErrorKind(err: unknown): CoachErrorKind {
  const msg = err instanceof Error ? err.message : String(err);
  if (/AI_UNAVAILABLE:busy/.test(msg)) return "busy";
  if (/AI_UNAVAILABLE/.test(msg)) return "outage";
  if (/DAILY_QUOTA_REACHED/.test(msg)) return "quota";
  if (/PRO_REQUIRED/.test(msg)) return "pro";
  if (/RATE_LIMITED/.test(msg)) return "rate";
  if (/Unauthorized/i.test(msg)) return "auth";
  return "network";
}

/** Seule une panne réseau / serveur mérite une seconde tentative automatique :
 *  un refus (quota, abonnement, session) ne change pas en 400 ms. */
function isTransient(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (typeof status === "number") return status >= 500 || status === 0;
  return coachErrorKind(err) === "network";
}

const seededUsers = new Set<string>();

/** Ce que Jarvis recoit d'une simulation - un resume, jamais le moteur. */
type SimulationSummary = NonNullable<CoachV1Payload["simulation"]>;

export default function ConversationWorkspace({ context, initialPrompt }: JarvisWorkspaceProps) {
  const { t, lang } = useT();
  const { activeAccount, activeId: activeAccountId } = useAccounts();
  // Contexte d'échelle transmis à Jarvis. `null` - donc bloc absent du prompt -
  // tant que l'historique est à son échelle d'origine.
  const calibration = useMemo(() => {
    if (!activeAccount || !isCalibrated(activeAccount.calibrationScale)) return null;
    return {
      originalBalance: activeAccount.originalBalance,
      currentBalance: activeAccount.startingBalance,
      scale: activeAccount.calibrationScale,
    };
  }, [activeAccount]);
  const { user } = useAuth();
  const { toast } = useToast();

  // Derniere simulation enregistree pour ce compte, rejouee a l'identique
  // depuis sa graine. Jarvis LIT ce resultat ; il ne simule jamais lui-meme -
  // un pourcentage produit par un modele de langage est invente, avec l'aplomb
  // d'un vrai. Reste `undefined` tant qu'aucun scenario n'a ete enregistre, et
  // la consigne du coach est alors de le dire.
  // Une ref, et non un etat : l'envoi de la question est un `useCallback` dont
  // la liste de dependances est volontairement partielle. Passer par l'etat
  // capturerait la valeur du premier rendu, et Jarvis repondrait « je n'ai pas
  // de simulation » alors qu'elle vient d'etre chargee.
  const lastSimulationRef = useRef<SimulationSummary | undefined>(undefined);
  // La configuration de base est conservee pour pouvoir REJOUER le scenario
  // avec le changement demande par la question. Sans elle, « et si je risquais
  // moitie moins ? » ne pourrait recevoir que le rappel du scenario d'hier.
  const baseConfigRef = useRef<SimulationConfig | null>(null);
  const datasetRef = useRef<SimDataset | null>(null);

  /**
   * La simulation transmise a Jarvis pour CETTE question.
   *
   * Quand la question demande explicitement un changement (« et si je risquais
   * moitie moins ? »), le moteur rejoue le scenario avec ce changement et c'est
   * ce resultat-la qui part. Sinon, c'est le scenario enregistre tel quel.
   *
   * La reconnaissance d'intention est volontairement etroite : au moindre
   * doute, `detectWhatIf` rend `null` et on retombe sur le scenario
   * enregistre. Deviner large ferait recevoir au trader un chiffre calcule sur
   * une intention qu'il n'a pas exprimee - et il le croirait.
   */
  const simulationFor = useCallback((query: string): SimulationSummary | undefined => {
    const base = baseConfigRef.current;
    const dataset = datasetRef.current;
    if (!base || !dataset) return lastSimulationRef.current;

    const lever = detectWhatIf(query);
    if (!lever) return lastSimulationRef.current;

    const result = runSimulation(dataset, applyLever(base, lever));
    return {
      engineVersion: result.engineVersion,
      method: ENGINE_VERSION,
      sampleSize: result.sampleSize,
      passProbability: result.passProbability,
      riskOfRuin: result.riskOfRuin,
      medianPnl: result.pnl.median,
      medianDrawdown: result.drawdown.median,
      horizonTrades: base.tradesPerPath,
      scenario: lever.id,
    };
  }, []);
  const setLastSimulation = useCallback((value: SimulationSummary | undefined) => {
    lastSimulationRef.current = value;
  }, []);
  useEffect(() => {
    let alive = true;
    loadScenarios(activeAccount?.id ?? null)
      .then((list) => {
        if (!alive) return;
        const latest = list.find((s) => s.seed !== null && s.lastRunAt !== null);
        if (!latest) {
          setLastSimulation(undefined);
          return;
        }
        const dataset = buildDataset(context.trades);
        if (dataset.trades.length === 0) return;
        const perDay = Math.max(1, Math.round(dataset.tradesPerDay ?? 1));
        const horizon =
          latest.horizon.unit === "trades"
            ? latest.horizon.value
            : Math.max(1, Math.round(perDay * latest.horizon.value));
        const config: SimulationConfig = {
          rules: latest.rules,
          tradesPerPath: horizon,
          tradesPerDay: perDay,
          runs: latest.runs,
          riskMultiplier: latest.riskMultiplier,
          stopAfterLosses: latest.stopAfterLosses,
          seed: latest.seed as number,
        };
        baseConfigRef.current = config;
        datasetRef.current = dataset;
        const result = runSimulation(dataset, config);
        setLastSimulation({
          engineVersion: result.engineVersion,
          method: ENGINE_VERSION,
          sampleSize: result.sampleSize,
          passProbability: result.passProbability,
          riskOfRuin: result.riskOfRuin,
          medianPnl: result.pnl.median,
          medianDrawdown: result.drawdown.median,
          horizonTrades: horizon,
        });
      })
      .catch(() => setLastSimulation(undefined));
    return () => {
      alive = false;
    };
  }, [activeAccount?.id, context.trades, setLastSimulation]);
  const rules = useTradingRules();
  // Signaux comportementaux - recalculés à partir des trades du contexte, pour
  // adosser la preuve chiffrée (📊) des réponses à de vraies données.
  const signals = useMemo(() => computeBehaviorSignals(context.trades), [context.trades]);
  const userId = user?.id ?? context.userId;
  // Le quota Jarvis du jour dépend du palier - jamais d'un nombre écrit ici.
  const { tier } = useSubscription();
  const dailyLimit = jarvisDailyLimit(tier);
  // Edge Score via le hook PARTAGE avec le tableau de bord - jamais recalcule ici.
  const edge = useEdgeScore(context.trades, userId);
  // Objectifs mesurés - hook PARTAGÉ avec la page Goals. Le pipeline du coach
  // acceptait `goals` depuis le début, mais rien ne les lui envoyait : Jarvis
  // était incapable de relier ses conseils à ce que le trader vise.
  //
  // LE COMPTE ACTIF EST OBLIGATOIRE. Sans lui, `useGoalProgress` ne charge
  // aucun plan (les objectifs sont rattachés à un compte) : `measured` restait
  // vide et Jarvis ne recevait JAMAIS les objectifs - et l'adhérence ci-dessous
  // était calculée sur un solde de départ à 0 (bug B4). Même appel que la page
  // Objectifs.
  const { measured: measuredGoals, ctx: goalCtx } = useGoalProgress(
    context.trades,
    userId,
    activeAccountId,
  );
  // Tenue des règles - réutilise le vérificateur du moteur de discipline, donc
  // une seule définition de « violer une règle » dans tout le produit.
  const verifiedBalances = useVerifiedBalances(context.trades);
  const adherence = useMemo(
    () =>
      computeRuleAdherence(
        context.trades,
        rules,
        goalCtx.startingBalance + goalCtx.stats.totalPnl,
        ADHERENCE_WINDOW_DAYS,
        verifiedBalances,
      ),
    [context.trades, rules, goalCtx.startingBalance, goalCtx.stats.totalPnl, verifiedBalances],
  );
  const conversationId = context.conversationId ?? null;

  /* SÉLECTEUR DE MODÈLE : le serveur dit quels modèles gratuits sont réellement
     joignables (clés configurées côté serveur) ; le choix est gardé par
     navigateur. « auto » laisse Jarvis choisir selon la difficulté. */
  const [jarvisModels, setJarvisModels] = useState<PromptBarModel[]>(FALLBACK_MODELS);
  const [modelChoice, setModelChoice] = useState("auto");
  const modelChoiceRef = useRef("auto");
  useEffect(() => {
    let alive = true;
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(MODEL_STORAGE_KEY);
    } catch {
      /* stockage privé */
    }
    Promise.resolve(getJarvisModels())
      .then((res) => {
        if (!alive) return;
        const list =
          Array.isArray(res?.models) && res.models.length > 0 ? res.models : FALLBACK_MODELS;
        const validStored = stored && list.some((m) => m.key === stored) ? stored : null;
        const preferred = res?.defaultKey && list.some((m) => m.key === res.defaultKey);
        const next = validStored ?? (preferred ? res.defaultKey : list[0].key);
        setJarvisModels(list);
        setModelChoice(next);
        modelChoiceRef.current = next;
      })
      .catch(() => {
        /* serveur injoignable : « auto » suffit, la question dira l'erreur */
      });
    return () => {
      alive = false;
    };
  }, []);
  const pickModel = useCallback((key: string) => {
    setModelChoice(key);
    modelChoiceRef.current = key;
    try {
      localStorage.setItem(MODEL_STORAGE_KEY, key);
    } catch {
      /* stockage privé */
    }
  }, []);
  // Intention / réflexion / session - chargées UNE FOIS par jeu de trades
  // (bulk, 2 requêtes) et lues à chaque question. La session et les capteurs
  /// du coach (6I) ne doivent jamais ralentir l'envoi : des refs, pas du state.
  const intentsRef = useRef<Record<string, TradeIntent>>({});
  const reflectionsRef = useRef<Record<string, TradeReflection>>({});
  const sessionRef = useRef<{
    date: string;
    emotionalState: string | null;
    readinessScore: number | null;
    disciplineScore: number | null;
  } | null>(null);
  useEffect(() => {
    if (!userId || context.trades.length === 0) return;
    let active = true;
    // Les 25 trades les plus RÉCENTS - la même sélection que le bloc d'exemples
    // (`recentTrades`). `slice(-25)` prenait les plus anciens (bug B1).
    const ids = recentTrades(context.trades).map((t) => t.id);
    void Promise.all([
      loadTradeIntents(userId, ids),
      loadTradeReflections(userId, ids),
      loadTodaySession(userId).catch(() => null),
    ]).then(([intents, reflections, session]) => {
      if (!active) return;
      intentsRef.current = intents;
      reflectionsRef.current = reflections;
      sessionRef.current = session
        ? {
            date: session.sessionDate,
            emotionalState: session.emotionalState ?? null,
            readinessScore: session.readinessScore ?? null,
            disciplineScore: session.disciplineScore ?? null,
          }
        : null;
    });
    return () => {
      active = false;
    };
  }, [userId, context.trades]);

  // Store STABLE par utilisateur : le recréer à chaque rendu ferait tourner
  // l'effet de sauvegarde en boucle (save → événement → re-render → nouveau
  /// store → save…), ce qui gelait le site au changement de workspace.
  const store = useMemo(() => (userId ? jarvisConversationStore(userId) : null), [userId]);

  // Peinte dès la première image : la conversation est lue tout de suite
  // (`peekMessages`), le chargement asynchrone plus bas ne fait que confirmer.
  const [messages, setMessages] = useState<JarvisMessage[]>(() =>
    peekMessages(userId, conversationId),
  );
  /* « Chargé » vaut POUR UN FIL : quand le fil change, `loaded` redevient
     faux dans le même rendu. Un booléen seul restait vrai le temps d'un
     rendu, et une question posée à cet instant était effacée par le
     chargement du nouveau fil. */
  const [loadedFor, setLoadedFor] = useState<string | null | undefined>(
    () => conversationId ?? null,
  );
  /* Changement de conversation : la nouvelle est lue PENDANT le rendu (état
     dérivé), pas dans un effet - aucune image ne montre l'ancienne, ni un
     squelette entre les deux. */
  const [shownFor, setShownFor] = useState<string | null>(conversationId);
  if (shownFor !== conversationId) {
    setShownFor(conversationId);
    setMessages(peekMessages(userId, conversationId));
    setLoadedFor(conversationId ?? null);
  }
  const loaded = loadedFor === (conversationId ?? null);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  // La voix de Jarvis - la même que partout (voir `utils/hostedVoice`).
  const voice = useJarvisVoice();
  /* LA CONVERSATION VOCALE (voir `voiceConversation.ts`). Le tour est tenu
     ICI, parce que c'est ici que vivent la question et la voix :
       listening → (phrase finie) thinking → (réponse) speaking → listening.
     Des refs à côté de l'état : le rappel de réponse (`listenJarvisThread`)
     et la reconnaissance vivent plus longtemps qu'un rendu. */
  type VoiceTurn = "off" | "listening" | "thinking" | "speaking";
  const [voiceTurn, setVoiceTurnState] = useState<VoiceTurn>("off");
  const voiceTurnRef = useRef<VoiceTurn>("off");
  const setVoiceTurn = useCallback((next: VoiceTurn) => {
    voiceTurnRef.current = next;
    setVoiceTurnState(next);
  }, []);
  /** La question vocale en attente de réponse - sa réponse sera DITE. */
  const voiceQuestionRef = useRef<string | null>(null);
  /** Réponses déjà lues par le mode vocal : la lecture auto ne les relit pas. */
  const voiceSpokenRef = useRef<Set<string>>(new Set());
  /** La voix a-t-elle réellement démarré pendant ce tour « speaking » ? */
  const sawSpeechRef = useRef(false);
  const onVoiceResultRef = useRef<((r: JarvisResult, msg: JarvisMessage) => void) | null>(null);
  // La réponse en cours de lecture, pour que SON bouton devienne « Stop ».
  const [readingId, setReadingId] = useState<string | null>(null);
  useEffect(() => {
    if (!voice.speaking) setReadingId(null);
  }, [voice.speaking]);
  /* L'ÉTAT DE L'AGENT, pour l'orbe. Réfléchir prime sur tout (la question est
     partie), puis parler, puis écouter. Publié dans le store partagé pour que
     l'en-tête de la fenêtre et la barre de la page s'animent aussi. */
  // La réponse qui s'écrit en ce moment (voir `TypedAnswer`).
  const [typingId, setTypingId] = useState<string | null>(null);
  const activity: JarvisOrbState = loading
    ? "thinking"
    : voice.speaking || typingId
      ? "speaking"
      : listening || voiceTurn === "listening"
        ? "listening"
        : "idle";
  useEffect(() => {
    setJarvisActivity(activity);
  }, [activity]);
  /* LE MODE DU CŒUR NEURONAL - plus fin que l'état de l'orbe : la réflexion
     passe par comprendre, analyser, réfléchir, réviser (voir `neuralMode`). */
  const loadingMs = useElapsed(loading);
  const neuralMode = jarvisMode({
    speaking: voice.speaking,
    writing: typingId !== null,
    loading,
    loadingMs,
    listening: listening || voiceTurn === "listening",
  });
  /* Un seul cœur à la fois : accueil, présence centrale du chat ou scène vocale. */
  const neuralInThread = voiceTurn === "off";
  useEffect(() => () => setJarvisActivity("idle"), []);
  const readAloud = (m: JarvisMessage) => {
    if (readingId === m.id) {
      voice.stop();
      setReadingId(null);
      return;
    }
    const line = spokenOf(m);
    if (!line) return;
    setReadingId(m.id);
    void voice.speak(line);
  };
  /* « Afficher la réponse » : coupe l'écriture progressive. Si la lecture
     automatique est active, la voix part sur le texte complet. */
  const showFullButton = (
    <button
      type="button"
      className="jarvis-show-full"
      onClick={() => {
        const message = messages.find((m) => m.id === typingId);
        setTypingId(null);
        if (message && readAutoSpeak() && !voiceSpokenRef.current.has(message.id))
          readAloud(message);
      }}
    >
      {t("jarvis.showFull")}
    </button>
  );
  // Limite gratuite 5/j : la bannière Premium apparaît quand la limite est
  // atteinte, pour inviter à l'upgrade plutôt que de bloquer en silence.
  const [quotaBanner, setQuotaBanner] = useState(false);
  // La dernière question envoyée - pour « Réessayer » après une panne.
  const lastQuestionRef = useRef<string>("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const scrollToLatest = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    followRef.current = true;
    setShowLatest(false);
    el.scrollTo({
      top: el.scrollHeight,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, []);
  useEffect(() => {
    followRef.current = true;
    setShowLatest(false);
  }, [context.conversationId]);
  // Mémoire persistante chargée UNE fois par utilisateur, hors du chemin de la
  // question : la sélection par intention se fait ensuite en local, à coût nul.
  // Charger au moment de l'envoi ajouterait un aller-retour réseau à CHAQUE
  // question - la mémoire doit rendre Jarvis plus pertinent, jamais plus lent.
  // Une ref plutôt qu'un state : cette donnée ne déclenche aucun rendu.
  const memoryRef = useRef<MemoryEntry[]>([]);
  const SpeechRecognitionCtor = getSpeechRecognition();
  const draftKey = conversationId ? `tv:jarvis:draft:${userId ?? "anon"}:${conversationId}` : null;

  // Charge la conversation active + son brouillon.
  useEffect(() => {
    if (!store || !conversationId) {
      setMessages([]);
      setLoadedFor(conversationId ?? null);
      return;
    }
    let active = true;
    setQuestion(readDraft(draftKey));
    void store
      .get(conversationId)
      .then((conv) => {
        if (!active) return;
        setMessages(conv?.messages ?? []);
        setLoadedFor(conversationId);
      })
      .catch(() => {
        if (active) setLoadedFor(conversationId);
      });
    return () => {
      active = false;
    };
  }, [store, conversationId, draftKey]);

  // Chargement de la mémoire persistante - best-effort et NON bloquant : si la
  // lecture échoue ou n'a pas encore abouti, Jarvis répond exactement comme
  // avant (payload sans mémoire). La mémoire enrichit, elle ne conditionne pas.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void loadMemory(userId)
      .then((entries) => {
        if (!active) return;
        memoryRef.current = entries;
      })
      .catch(() => {
        /* la mémoire est un bonus, jamais un prérequis */
      });
    return () => {
      active = false;
    };
  }, [userId]);

  // Sauvegarde les messages dans la conversation (titrée automatiquement).
  useEffect(() => {
    if (!store || !conversationId || !loaded) return;
    void store.saveMessages(conversationId, messages).catch(() => {});
  }, [store, conversationId, messages, loaded]);

  // Brouillon de saisie par conversation.
  useEffect(() => {
    if (draftKey) writeDraft(draftKey, question);
  }, [draftKey, question]);

  const clearChat = useCallback(() => {
    setMessages([]);
    setTypingId(null);
    if (store && conversationId) void store.saveMessages(conversationId, []);
  }, [store, conversationId]);

  // ── Action exécutable : Jarvis propose une règle, l'utilisateur l'intègre ──
  // « Ajouter cette règle à ma checklist » écrit une vraie TradingRule (dédupée)
  // et diffuse `tv-rules-updated` pour que le reste de l'app se synchronise.
  const handleTool = useCallback(
    async (block: JarvisToolBlock) => {
      // Navigation : on réutilise le canal `tv:navigate` déjà écouté par App
      // (même contrat que la CreditsBar et les notifications) - aucun second
      // mécanisme de navigation n'est introduit.
      if (block.tool === "openPage") {
        const page = block.targetPage ?? (block.payload?.page as string | undefined);
        if (page) window.dispatchEvent(new CustomEvent("tv:navigate", { detail: { page } }));
        return;
      }

      const ruleText =
        typeof block.payload?.ruleText === "string" ? block.payload.ruleText.trim() : "";
      // On LÈVE au lieu de sortir en silence : `ToolView` traite l'absence
      // d'exception comme une réussite et afficherait un ✓ alors que rien n'a
      // été écrit. Un bouton qui ment est pire qu'un bouton inerte.
      if (!userId || !ruleText) {
        throw new Error("tool: missing userId or ruleText");
      }
      const current = await loadTradingRules(userId);
      if (!current.some((r) => r.text.toLowerCase() === ruleText.toLowerCase())) {
        const next = [
          ...current,
          {
            id:
              typeof crypto !== "undefined" && "randomUUID" in crypto
                ? crypto.randomUUID()
                : `rule-${Date.now()}`,
            kind: "custom" as const,
            value: "",
            text: ruleText,
            enabled: true,
          },
        ];
        await saveTradingRules(userId, next);
        window.dispatchEvent(new CustomEvent("tv-rules-updated", { detail: next }));

        // ── Apprentissage ──────────────────────────────────────────────────
        // La règle elle-même vit dans `profiles` (source de vérité unique, déjà
        // envoyée au coach) - on ne la duplique PAS. Ce qu'on mémorise est
        // autre chose : le fait que le trader se soit ENGAGÉ, et quand.
        // C'est une décision, elle n'est recalculable depuis aucune donnée, et
        // c'est le signal le plus fort du produit : il permettra à Jarvis de
        // revenir dessus (« tu l'as tenue 4 fois sur 5 »).
        void remember(
          userId,
          "decision",
          `A accepté la règle « ${ruleText} » le ${todayLocalDate()}.`,
          {
            // Clé dérivée du texte : ré-accepter la même règle rafraîchit la
            // date au lieu de créer un doublon.
            key: `rule:${ruleText.toLowerCase().slice(0, 80)}`,
            importance: 5,
            // Certitude : l'utilisateur a cliqué. Rien n'est déduit ni extrait.
            confidence: 1,
            source: "rule_accepted",
          },
        ).catch(() => {
          /* l'apprentissage ne doit jamais faire échouer l'action de l'utilisateur */
        });
      }
      toast(t("jarvisHome.ruleAdded"), "success");
    },
    [userId, toast, t],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (el && followRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  // Seed Jarvis's long-term memory from the profile the first time the
  // workspace opens for this user. Idempotent + best-effort.
  useEffect(() => {
    if (!userId || seededUsers.has(userId)) return;
    seededUsers.add(userId);
    void seedProfileMemory(userId);
  }, [userId]);

  const [onboarding, setOnboarding] = useState<OnboardingData | null>(null);

  /* TROIS QUESTIONS, SUR LA PAGE VIDE SEULEMENT (D-039, qui remplace la
     décision du 2026-11-15). Elles viennent des mesures du journal, jamais
     d'une liste écrite d'avance, et un appui REMPLIT le champ sans envoyer :
     le trader garde ses mots et son quota. Pas de relance en cours de fil. */
  const questions = useContextQuestions(context.trades);
  /* La salutation de l'accueil : l'heure LOCALE du trader, son prénom. */
  const greeting = useMemo(() => {
    const h = new Date().getHours();
    const hello =
      h < 5
        ? t("dashboard.greetingStillUp")
        : h < 12
          ? t("dashboard.greetingMorning")
          : h < 18
            ? t("dashboard.greetingAfternoon")
            : t("dashboard.greetingEvening");
    const first = (user?.name ?? "").trim().split(/\s+/)[0] || t("jarvisHome.trader");
    return `${hello}, ${first}`;
  }, [t, user?.name]);

  // L'onboarding du trader (objectif, style…) nourrit le contexte des réponses.
  useEffect(() => {
    if (!userId) {
      setOnboarding(null);
      return;
    }
    let active = true;
    loadOnboarding(userId)
      .then((o) => {
        if (active) setOnboarding(o);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId]);

  const threadId = conversationId ?? "__jarvis_default";

  /** Une réponse (ou un échec) de Jarvis, en message de conversation. */
  const resultToMessage = useCallback(
    (r: JarvisResult): JarvisMessage => {
      if (!r.ok) {
        return {
          role: "error",
          id: genId(),
          blocks: [{ type: "markdown", content: t(`ai.error.${coachErrorKind(r.error)}`) }],
          createdAt: new Date().toISOString(),
        };
      }
      return {
        role: "assistant",
        id: genId(),
        blocks: [{ type: "markdown", content: r.answer }],
        createdAt: new Date().toISOString(),
      };
    },
    [t],
  );

  /* LE RETOUR D'UNE QUESTION - celle-ci ou une posée avant la dernière
     fermeture de la fenêtre. */
  useEffect(() => {
    if (!loaded) return;
    if (pendingQuestion(threadId)) {
      setLoading(true);
      lastQuestionRef.current = pendingQuestion(threadId) ?? "";
    }
    return listenJarvisThread(threadId, (r) => {
      setLoading(false);
      const msg = resultToMessage(r);
      setMessages((prev) => [...prev, msg]);
      onVoiceResultRef.current?.(r, msg);
      if (!r.ok) {
        console.error("[coach] request failed", r.error);
        if (coachErrorKind(r.error) === "quota") setQuotaBanner(true);
        return;
      }
      setTypingId(msg.id);
      // Une analyse consommée - comptée APRÈS la réponse.
      if (r.fromAi) incrementAiUsage(userId);
      learnFrom(r.question);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId, loaded, resultToMessage, userId]);

  /* ── Apprentissage ──────────────────────────────────────────────────────
     APRÈS la réponse, sans l'attendre. Éteinte par défaut côté serveur
     (`AI_MEMORY_EXTRACTION`) ; l'écriture passe par le `remember()` existant. */
  const learnFrom = (question: string) => {
    void (async () => {
      if (!userId) return;
      // Même pré-filtre déterministe que le serveur : la très grande majorité
      // des questions ne porte aucun engagement, inutile d'en faire un aller-
      // retour réseau (le serveur refait ce contrôle, il ne s'y fie pas).
      if (!shouldAttemptExtraction(question)) return;
      const known = memoryRef.current.map((m) => m.key).filter((k): k is string => !!k);
      const out = await extractMemory({ data: { userMessage: question, knownKeys: known } });
      for (const c of out.candidates) {
        await remember(userId, c.kind, c.content, {
          key: c.key,
          importance: c.importance,
          confidence: c.confidence,
          source: c.source,
        });
        memoryRef.current = [
          ...memoryRef.current,
          {
            id: c.key,
            kind: c.kind,
            content: c.content,
            key: c.key,
            importance: c.importance,
            confidence: c.confidence,
            source: c.source,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ];
      }
    })().catch(() => {
      /* l'apprentissage ne doit JAMAIS dégrader la conversation */
    });
  };

  /** Les commandes / de la barre de prompt deviennent de vraies questions. */
  const resolveCommand = useCallback((raw: string) => {
    const [head, ...rest] = raw.trim().split(/\s+/);
    const extra = rest.join(" ").trim();
    const map: Record<string, string> = {
      "/briefing":
        "Give me today's briefing: my priority, one strength to keep, and the single action for tomorrow.",
      "/risk":
        "Review my risk management from my data: size drift after losses, overtrading, and one rule to fix it.",
      "/discipline":
        "Grade my discipline from my rules and mistakes. What is the one rule I break the most, and how do I stop?",
      "/plan":
        "Turn my weaknesses into a concrete 3-step trading plan for this week, measurable on Friday.",
    };
    const prompt = map[head?.toLowerCase() ?? ""];
    if (!prompt) return raw.trim();
    return extra ? `${prompt} Extra context: ${extra}` : raw.trim();
  }, []);

  /** Pose une question. Rend `false` quand rien n'est parti (quota, fil pas
   *  prêt) - le mode vocal doit le savoir pour ne pas attendre une réponse. */
  const ask = useCallback(
    async (
      q: string,
      channel: "text" | "voice" = "text",
      selectedModel?: string,
    ): Promise<boolean> => {
      const query = q.trim();
      // Le fil est créé à l'ouverture (AiAssistant) : on n'envoie pas avant,
      // sinon la question ne serait enregistrée nulle part.
      if (!query || loading || !loaded || (store && !conversationId)) return false;
      // Quota du jour (3 en gratuit, 20 en Pro, aucun en Elite) : au-delà, on
      // explique et on oriente vers l'offre supérieure - aucune requête n'est
      // envoyée, donc zéro token consommé.
      if (exceedsDailyLimit(userId, dailyLimit)) {
        setQuotaBanner(true);
        setQuestion("");
        return false;
      }
      const priorTurns = messages
        .filter((m) => m.role !== "error")
        .map((m) => ({ role: m.role as "user" | "assistant", content: historyTextOf(m) }));
      const push = (role: JarvisMessage["role"], text: string) =>
        setMessages((prev) => [
          ...prev,
          {
            role,
            id: genId(),
            blocks: [{ type: "markdown", content: text }],
            createdAt: new Date().toISOString(),
          },
        ]);
      push("user", query);
      setQuestion("");
      setLoading(true);
      const payload = buildCoachV1Payload({
        trades: context.trades,
        // Indicateur de tête du tableau de bord - canal DÉDIÉ (avec période et
        // sous-scores pour l'interprétation), plus confondu avec les signals.
        edge: {
          score: edge.score,
          weakest: edge.weakest,
          windowDays: EDGE_WINDOW_DAYS,
          subs: Object.entries(edge.subs ?? {}).reduce<
            Record<string, { value: number | null; detail?: string }>
          >((acc, [k, v]) => {
            acc[k] = v;
            return acc;
          }, {}),
        },
        // Intentions + réflexions des 25 derniers trades - ce que le trader
        // pensait AVANT vs ce qu'il conclut APRÈS (6I). Absents si aucune
        // capture : le bâtiment ne fabrique jamais une intention que l'utilisateur
        // n'a pas saisie.
        intent: Object.values(intentsRef.current)
          .filter((i) => i.tradeId)
          .map((i) => ({
            tradeId: i.tradeId as string,
            // Texte libre saisi par le trader : borné aux limites du serveur,
            // sinon une seule longue note faisait rejeter toute la question.
            setup: i.setup?.slice(0, 100) ?? null,
            reasoning: i.reasoning?.slice(0, 500) ?? null,
            confidence: i.confidence ?? null,
            plannedRisk: i.plannedRisk ?? null,
            plan: i.plan?.slice(0, 500) ?? null,
            emotion: i.emotion?.slice(0, 40) ?? null,
          })),
        reflection: Object.values(reflectionsRef.current).map((r) => ({
          tradeId: r.tradeId,
          planRespected: r.planRespected ?? null,
          reason: r.reason?.slice(0, 40) ?? null,
          note: r.note?.slice(0, 500) ?? null,
        })),
        session: sessionRef.current,
        conversation: priorTurns,
        language: effectiveCopyLang(lang),
        onboarding,
        jarvisProfile: context.profile,
        rules,
        goals: measuredGoals,
        adherence,
        question: query.slice(0, AI_LIMITS.question),
        memory: memoryRef.current,
        // Déjà mémoïsés au-dessus : sans ça, `buildCoachV1Payload` reparcourait
        // tous les trades une seconde fois à chaque question.
        signals,
        // Sans ce contexte, Jarvis lirait des montants recalibrés comme s'ils
        // avaient été tradés tels quels et conclurait « tu as doublé ton
        // risque » alors que le trader risque toujours 1 %.
        calibration,
        // La derniere simulation enregistree pour ce compte. C'est la SEULE
        // source d'ou une probabilite a le droit de venir : sans ce bloc, la
        // consigne du coach est de dire qu'il n'a pas de simulation, pas d'en
        // estimer une.
        simulation: simulationFor(query),
      });
      lastQuestionRef.current = query;
      const accountId = activeAccountId ?? undefined;
      /* LA QUESTION PART HORS DU COMPOSANT (`pending.ts`) : fermer la fenêtre
         pendant l'analyse ne la perd plus. La réponse est remise à la
         conversation affichée si elle écoute, sinon écrite dans la
         conversation stockée. */
      const chosenModel = selectedModel ?? modelChoiceRef.current;
      const run = async (): Promise<JarvisResult> => {
        const call = () =>
          askCoach({
            data: {
              ...payload,
              // La question ENTIÈRE (bornée à la limite du serveur) : elle
              // était coupée à 500 caractères, et sa fin - souvent la vraie
              // question - n'arrivait jamais à Jarvis.
              question: query.slice(0, AI_LIMITS.question),
              ...(chosenModel && chosenModel !== "auto" ? { model: chosenModel } : {}),
              channel,
              accountId,
              currency: getCurrency(),
              // La date LOCALE : le serveur tourne en UTC, et le modèle ne
              // connaît pas le jour qu'il est.
              today: todayLocalDate(),
            },
          });
        let res;
        try {
          res = await call();
        } catch (firstErr) {
          // Une erreur 4xx (quota, validation, session) ne se résout pas avec un
          // retry - on ne double pas la consommation de quota.
          if (!isTransient(firstErr)) throw firstErr;
          console.warn("[coach] first attempt failed, retrying", firstErr);
          await new Promise((r) => setTimeout(r, 400));
          res = await call();
        }
        // Le serveur dit d'où vient la réponse - on ne le devine pas. Sans
        // l'IA, ce n'est pas une réponse : c'est une erreur, et elle se dit.
        if (res.source !== "ai") {
          throw new CoachUnavailableError(
            (res as { reason?: string }).reason === "busy" ? "busy" : "outage",
          );
        }
        return {
          ok: true,
          question: query,
          answer: res.answer || t("ai.noResponse"),
          fromAi: true,
        };
      };
      const persist = async (r: JarvisResult) => {
        if (!store || !conversationId) return;
        const conv = await store.get(conversationId);
        const prev = conv?.messages ?? [];
        await store.saveMessages(conversationId, [...prev, resultToMessage(r)]);
        if (r.ok && r.fromAi) incrementAiUsage(userId);
      };
      startJarvisRequest(threadId, query, run, persist);
      return true;
    },
    [
      loading,
      messages,
      loaded,
      store,
      conversationId,
      threadId,
      resultToMessage,
      context.trades,
      context.profile,
      lang,
      t,
      onboarding,
      rules,
      userId,
      signals,
      activeAccountId,
      // Tout ce que la question emporte : sans eux, `ask` gardait une version
      // figée - un Edge Score calculé avant le chargement du solde et du plan,
      // des objectifs vides, la limite gratuite d'un compte Pro.
      edge,
      measuredGoals,
      adherence,
      calibration,
      simulationFor,
      dailyLimit,
    ],
  );

  /** Réessayer : on retire la bulle d'erreur ET la question restée sans
   *  réponse, puis on renvoie la même question. */
  const retry = () => {
    const q = lastQuestionRef.current;
    if (!q || loading) return;
    setMessages((prev) => {
      const next = prev[prev.length - 1]?.role === "error" ? prev.slice(0, -1) : [...prev];
      const last = next[next.length - 1];
      return last?.role === "user" && textOf(last) === q ? next.slice(0, -1) : next;
    });
    // Laisse React retirer les bulles avant de relancer.
    window.setTimeout(() => void ask(q), 0);
  };

  // A page (Checklist, Missed…) opened Jarvis with a ready-made prompt.
  const askedRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      initialPrompt &&
      askedRef.current !== initialPrompt &&
      loaded &&
      (!store || conversationId)
    ) {
      askedRef.current = initialPrompt;
      void ask(initialPrompt);
    }
  }, [initialPrompt, ask, loaded, store, conversationId]);

  /* LA DICTÉE EN GRAINS : résultats provisoires ET finaux, en continu, pour
     que chaque mot sorte du monticule au moment où il est entendu
     (`VoiceMound`). Le texte ne rejoint le champ qu'à la fin de la prise -
     relu et corrigé avant l'envoi, jamais envoyé tout seul. */
  const [heard, setHeard] = useState("");
  const [dictationClosing, setDictationClosing] = useState(false);
  const heardRef = useRef("");
  const toggleMic = useCallback(() => {
    if (!SpeechRecognitionCtor) return;
    if (listening) {
      setDictationClosing(true);
      recognitionRef.current?.stop();
      return;
    }
    const recognition: SpeechRecognitionLike = new SpeechRecognitionCtor();
    recognition.lang = speechLangTag(lang);
    recognition.interimResults = true;
    recognition.continuous = true;
    heardRef.current = "";
    setHeard("");
    setDictationClosing(false);
    recognition.onresult = (e) => {
      const parts: string[] = [];
      for (let i = 0; i < e.results.length; i++) {
        const part = e.results[i]?.[0]?.transcript?.trim();
        if (part) parts.push(part);
      }
      heardRef.current = parts.join(" ");
      setHeard(heardRef.current);
    };
    // `onerror` puis `onend` peuvent tomber tous les deux : la seconde fois,
    // la prise est déjà versée et vidée - rien n'est ajouté deux fois.
    const finish = () => {
      const said = heardRef.current.trim();
      heardRef.current = "";
      if (said) setQuestion((prev) => (prev ? `${prev} ${said}` : said));
      setHeard("");
      setDictationClosing(false);
      setListening(false);
    };
    recognition.onend = finish;
    recognition.onerror = finish;
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  }, [SpeechRecognitionCtor, listening, lang]);

  // ── Conversation vocale ────────────────────────────────────────────────
  const copyLang = effectiveCopyLang(lang);
  const askRef = useRef(ask);
  useEffect(() => {
    askRef.current = ask;
  }, [ask]);
  const talkStopRef = useRef<() => void>(() => {});
  const talk = useVoiceConversation({
    lang: copyLang,
    onUtterance: (text) => {
      voiceQuestionRef.current = text.trim();
      setVoiceTurn("thinking");
      followRef.current = true;
      void askRef.current(text, "voice").then((sent) => {
        if (sent) return;
        // Rien n'est parti (quota, fil pas prêt) : on ne fait pas attendre
        // une réponse qui ne viendra pas.
        voiceQuestionRef.current = null;
        talkStopRef.current();
        setVoiceTurn("off");
      });
    },
  });
  const {
    active: talkActive,
    listening: talkListening,
    interim: talkInterim,
    error: talkError,
    start: talkStart,
    stop: talkStop,
    listen: talkListen,
    finish: talkFinish,
  } = talk;
  const stopVoice = voice.stop;
  useEffect(() => {
    talkStopRef.current = talkStop;
  }, [talkStop]);
  const endVoice = useCallback(() => {
    talkStop();
    stopVoice();
    voiceQuestionRef.current = null;
    setVoiceTurn("off");
  }, [talkStop, stopVoice, setVoiceTurn]);
  const startVoice = useCallback(() => {
    // La dictée et la conversation ne partagent pas le micro.
    recognitionRef.current?.stop();
    stopVoice();
    setVoiceTurn("listening");
    talkStart();
  }, [talkStart, stopVoice, setVoiceTurn]);

  /* LA RÉPONSE À UNE QUESTION VOCALE SE DIT, tout de suite - pas après
     l'animation d'écriture. Une erreur ferme le mode : relancer le micro sur
     un service en panne ferait une boucle. */
  useEffect(() => {
    onVoiceResultRef.current = (r, msg) => {
      const q = voiceQuestionRef.current;
      if (!q || voiceTurnRef.current !== "thinking" || r.question !== q) return;
      voiceQuestionRef.current = null;
      if (!r.ok) {
        endVoice();
        return;
      }
      const line = spokenOf(msg);
      if (!line) {
        setVoiceTurn("listening");
        return;
      }
      voiceSpokenRef.current.add(msg.id);
      sawSpeechRef.current = false;
      setVoiceTurn("speaking");
      setReadingId(msg.id);
      void voice.speak(line, { lang: copyLang }).finally(() => {
        // Aucune voix n'a démarré (navigateur muet, lecture refusée) : on
        // rend la parole au trader au lieu de rester bloqué sur « parle ».
        window.setTimeout(() => {
          if (voiceTurnRef.current === "speaking" && !sawSpeechRef.current)
            setVoiceTurn("listening");
        }, 600);
      });
    };
  });

  // Jarvis a fini de parler (ou a été interrompu) : le micro se rouvre.
  useEffect(() => {
    if (voiceTurn !== "speaking") return;
    if (voice.speaking) {
      sawSpeechRef.current = true;
      return;
    }
    if (sawSpeechRef.current) {
      sawSpeechRef.current = false;
      setVoiceTurn("listening");
    }
  }, [voiceTurn, voice.speaking, setVoiceTurn]);

  // Le tour d'écoute : rouvrir le micro s'il ne tourne pas déjà.
  useEffect(() => {
    if (voiceTurn === "listening" && talkActive && !talkListening) talkListen();
  }, [voiceTurn, talkActive, talkListening, talkListen]);

  // Le mode s'est fermé de lui-même (silences, « stop », micro refusé).
  useEffect(() => {
    if (!talkActive && voiceTurnRef.current !== "off" && voiceTurnRef.current !== "thinking")
      setVoiceTurn("off");
  }, [talkActive, setVoiceTurn]);

  useEffect(() => {
    if (talkError === "denied") toast(t("jarvis.voice.denied"), "error");
  }, [talkError, toast, t]);

  // Changer de conversation (ou quitter Jarvis) ferme le mode vocal : la
  // réponse irait dans un autre fil.
  useEffect(() => endVoice, [context.conversationId, endVoice]);

  /* Le sous-titre de la scène live : ce que le trader dit pendant qu'il parle,
     puis la dernière réponse de Jarvis - celle que la voix est en train de dire. */
  const lastAnswer = [...messages].reverse().find((m) => m.role === "assistant");
  const liveSubtitle =
    voiceTurn === "listening"
      ? talkInterim
      : voiceTurn === "speaking" && lastAnswer
        ? spokenOf(lastAnswer)
        : "";

  const voiceOrbState: JarvisOrbState =
    voiceTurn === "speaking" ? "speaking" : voiceTurn === "thinking" ? "thinking" : "listening";
  const onVoiceOrb = () => {
    if (voiceTurn === "speaking") {
      // Couper la parole à Jarvis : la voix s'arrête, l'écoute reprend.
      stopVoice();
      sawSpeechRef.current = false;
      setVoiceTurn("listening");
    } else if (voiceTurn === "listening") {
      talkFinish();
    }
  };

  return (
    <div className="jarvis-conversation relative flex flex-1 min-h-0 gap-4">
      {/* UN SEUL CORPS (D-024) : la scène de la page Jarvis porte le buste en
          particules, sur ordinateur comme sur téléphone. La colonne de gauche
          et la copie mobile en montaient deux de plus - trois contextes WebGL
          pour la même silhouette. */}
      <div className="flex flex-col flex-1 min-h-0">
        {/* LA BANDE D'OUTILS N'EXISTE QUE QUAND ELLE PORTE QUELQUE CHOSE.
          Elle occupait une hauteur pleine pour afficher le mot
          « Conversation » - un titre qui répète ce que la page est déjà, sur
          une bande qui prenait la place du dialogue. Il ne reste que le bouton
          « effacer », et seulement quand il y a quelque chose à effacer. */}
        {messages.length > 0 && (
          <div className="jarvis-tools">
            <button
              onClick={clearChat}
              aria-label={t("assistant.clear")}
              title={t("assistant.clear")}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-400"
            >
              <Eraser className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Messages - rendus UNIQUEMENT via les blocs */}
        {/* `aria-live="polite"` : les réponses arrivent de façon asynchrone. Sans
          région live, une réponse de Jarvis n'existe tout simplement PAS pour un
          lecteur d'écran - l'utilisateur envoie sa question et n'apprend jamais
          qu'on lui a répondu. `polite` et non `assertive` pour ne pas couper la
          lecture en cours ; `relevant="additions"` pour n'annoncer que les
          nouveaux messages, pas le re-rendu de tout le fil. */}
        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            followRef.current = near;
            setShowLatest(!near);
          }}
          /* `grid place-items-center` UNIQUEMENT sur la conversation vide : le
           bloc d'accueil se pose alors au milieu du panneau au lieu de
           s'accrocher au coin haut-gauche. Dès qu'il y a des messages, on
           repasse en flux normal - un fil de discussion se lit du haut. */
          className={cn(
            messages.length === 0 && loaded
              ? "jarvis-thread jarvis-thread-empty grid flex-1 place-items-center overflow-y-auto"
              : "jarvis-thread flex-1 overflow-y-auto",
            // En mode vocal, la scène « live » prend la place du fil, qui
            // continue de s'écrire derrière.
            !neuralInThread && "hidden",
          )}
          aria-live="polite"
          aria-relevant="additions"
          aria-busy={loading || typingId !== null}
        >
          {!loaded ? (
            /* Plus de squelette : la conversation est lue de façon synchrone,
             ce cas ne dure jamais plus d'une image. */
            <div aria-busy="true" />
          ) : messages.length === 0 ? (
            /* ── L'ACCUEIL DE LA CONVERSATION ──
             ══ CE QUI LE RENDAIT PAUVRE ══

               • L'IDENTITÉ ÉTAIT DITE DEUX FOIS. La barre de tête affiche
                 déjà « Jarvis · un coach qui a lu tes trades et dit quoi
                 corriger demain ». Le panneau reposait en dessous l'avatar,
                 le nom, et « Ton copilote IA de trading » - la même chose,
                 en moins précis, à 40px d'écart. Le commentaire en tête de
                 `Jarvis.tsx` déclarait ce défaut corrigé ; il ne l'était que
                 d'un côté.
               • TOUT ÉTAIT COLLÉ EN HAUT À GAUCHE d'un panneau plein écran.
                 Un bloc de 300px dans le coin d'une surface de 1200 se lit
                 comme une page qui n'a pas fini de charger.
               • LES SURVOLS ÉTAIENT CYAN, reste de l'identité d'avant.

             ══ CE QU'IL EST ══

             Un seul bloc, CENTRÉ dans le panneau (c'est le `grid
             place-items-center` du conteneur quand la conversation est
             vide). Pas de second avatar : l'invitation, puis les questions
             tirées des trades (`contextQuestions`). */
            <div className="jarvis-accueil animate-fade-in-up">
              {/* Une salutation au nom du trader, une phrase, des questions. */}
              <h2 className="jarvis-accueil-greeting">{greeting}</h2>
              <p className="jarvis-accueil-invite">{t("assistant.empty")}</p>
              {questions.length > 0 && (
                <div className="jarvis-questions" role="group" aria-label={t("focus.questions")}>
                  {questions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={(e) => {
                        setQuestion(q);
                        e.currentTarget
                          .closest(".jarvis-conversation")
                          ?.querySelector<HTMLElement>(".prompt-bar__input")
                          ?.focus();
                      }}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            messages.map((m) =>
              m.role === "user" ? (
                /* L'utilisateur garde la bulle : l'asymétrie devient le repère de
                 tour, sans enfermer le contenu analytique de Jarvis. */
                <div key={m.id} className="jarvis-user-turn flex justify-end">
                  {/* LA BULLE N'EST PLUS VERTE. Chaque question du trader
                    s'affichait en vert plein : dans une conversation de dix
                    messages, la couleur d'action du produit se retrouvait
                    répétée cinq fois, et elle ne désignait plus rien. La bulle
                    est une plaque neutre - l'asymétrie suffit à dire qui
                    parle, et le vert reste à Jarvis et aux boutons. */}
                  <div className="jarvis-bubble-user max-w-[85%] whitespace-pre-wrap">
                    {numericText(textOf(m) || "")}
                  </div>
                </div>
              ) : (
                /* Jarvis : CANVAS pleine largeur. Plus de bulle autour des cartes
                 - fin des cartes-dans-une-carte, les blocs respirent enfin. */
                <div key={m.id} className="jarvis-turn animate-fade-in-up" data-message-id={m.id}>
                  <div className="mb-2.5 flex items-center gap-2">
                    {/* L'identité du tour reste légère : le cœur animé vit
                      dans la présence centrale, au-dessus du fil. */}
                    <span className="jarvis-avatar">
                      <JarvisMark className="h-4 w-4" />
                    </span>
                    <span className="tv-label text-[var(--tv-highlight)]">
                      {t("assistant.title")}
                    </span>
                  </div>
                  {m.role === "assistant" && typingId === m.id ? (
                    <TypedAnswer
                      content={textOf(m)}
                      onProgress={() => {
                        const el = scrollRef.current;
                        if (el && followRef.current) el.scrollTop = el.scrollHeight;
                      }}
                      onDone={() => {
                        setTypingId(null);
                        // Réglage « lire les réponses » : la voix part quand le
                        // texte a fini de s'écrire, jamais par-dessus.
                        if (readAutoSpeak() && !voiceSpokenRef.current.has(m.id)) readAloud(m);
                      }}
                    />
                  ) : m.role === "assistant" ? (
                    <BlockList blocks={m.blocks} onTool={handleTool} />
                  ) : (
                    <div className="jarvis-error">
                      <span className="min-w-0 flex-1">{textOf(m) || ""}</span>
                      {m.id === messages[messages.length - 1]?.id && lastQuestionRef.current && (
                        <button type="button" onClick={retry} className="jarvis-error-retry">
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                          {t("ai.retry")}
                        </button>
                      )}
                    </div>
                  )}
                  {m.role === "assistant" && typingId !== m.id && (
                    <ResponseActions text={responseTextOf(m)}>
                      {m.role === "assistant" && typingId !== m.id && spokenOf(m) && (
                        <button
                          type="button"
                          onClick={() => readAloud(m)}
                          className="jarvis-listen"
                          aria-pressed={readingId === m.id}
                        >
                          {readingId === m.id ? (
                            <Square className="h-3 w-3" aria-hidden />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5" aria-hidden />
                          )}
                          {readingId === m.id ? t("jarvis.stopListening") : t("jarvis.listen")}
                        </button>
                      )}
                    </ResponseActions>
                  )}
                </div>
              ),
            )
          )}
        </div>

        {!neuralInThread && (
          <LiveStage
            mode={neuralMode}
            subtitle={liveSubtitle}
            loading={loading}
            elapsedMs={loadingMs}
          />
        )}

        {showLatest && neuralInThread && (
          <button type="button" className="jarvis-latest" onClick={scrollToLatest}>
            <ArrowDown className="h-3.5 w-3.5" />
            {t("jarvis.latest")}
          </button>
        )}
        {/* Saisie */}
        <div className="jarvis-composer-dock shrink-0">
          {/* LE CŒUR VIT SUR LE CHAMP DE SAISIE, PAS AU-DESSUS DU FIL.
            Centré au-dessus de la conversation, il prenait ~300px en
            permanence et repoussait la discussion. Une ligne de 44px suffit
            à dire que Jarvis est là, ce qu'il fait, et où il en est - et le
            bouton « afficher la réponse » y prend la place de l'ancienne
            barre de rédaction : un seul endroit pour l'état de Jarvis. */}
          {typingId && (
            <div className="jarvis-generation-controls">
              <span role="status">{t("jarvis.generating")}</span>
              {showFullButton}
            </div>
          )}

          {(quotaBanner || exceedsDailyLimit(userId, dailyLimit)) && (
            /* La limite du jour : le message et l'offre dépendent du palier -
             un abonné Pro ne se voit jamais proposer « Pro ». */
            <div className="jarvis-quota mb-2.5">
              <Zap className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold leading-snug text-amber-200">
                  {tier === "free" ? t("credits.exhausted") : t("credits.exhaustedPro")}
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  {tier === "free" ? t("credits.freePitch") : t("credits.exhaustedBody")}
                </p>
              </div>
              <button
                onClick={() => window.dispatchEvent(new CustomEvent("tv:upgrade"))}
                className="jarvis-upgrade jarvis-upgrade-hot shrink-0"
              >
                {tier === "free" ? t("credits.upgrade") : t("credits.upgradePro")}
              </button>
            </div>
          )}
          {/* LE MICRO ET LE CHAMP NE FONT PLUS DEUX BLOCS. Le micro vivait à
            GAUCHE du champ, dans sa propre boîte, et le champ avait en plus un
            bouton qui faisait tourner un placeholder animé : trois contrôles
            sur une ligne pour écrire une phrase. Tout est dans le compositeur
            maintenant, à sa place - micro à gauche, envoi à droite. */}
          {voiceTurn !== "off" ? (
            <VoiceBar
              state={voiceOrbState}
              interim={talkInterim}
              onOrb={onVoiceOrb}
              onEnd={endVoice}
            />
          ) : listening ? (
            /* La dictée garde son design : le monticule de voix et les lettres
               blanches qui apparaissent une par une pendant qu'on parle. */
            <Composer
              value={question}
              onChange={setQuestion}
              onSubmit={() => {
                followRef.current = true;
                setShowLatest(false);
                void ask(resolveCommand(question));
              }}
              disabled={loading}
              listening={listening}
              heard={heard}
              closing={dictationClosing}
              onMic={toggleMic}
              micAvailable={!!SpeechRecognitionCtor}
            />
          ) : (
            <PromptBar
              placeholder={t("jarvis.composerPlaceholder")}
              value={question}
              onValueChange={setQuestion}
              sources={JARVIS_SOURCES}
              commands={JARVIS_COMMANDS}
              models={jarvisModels}
              defaultModel={modelChoice}
              onModelChange={pickModel}
              efforts={JARVIS_EFFORTS}
              busy={loading}
              onSend={(text, meta) => {
                followRef.current = true;
                setShowLatest(false);
                const chosen = meta?.model?.key ?? modelChoiceRef.current;
                void ask(resolveCommand(text), "text", chosen);
              }}
              onDictate={
                SpeechRecognitionCtor
                  ? () => {
                      toggleMic();
                      return "";
                    }
                  : undefined
              }
              background="var(--tv-plate-0)"
              color="#f4f5f6"
              menuBackground="var(--tv-plate-1)"
              sparkColor="#d7dde5"
              sparkBoost={1}
              width={860}
              radius={22}
              maxRows={5}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// Brouillons en `localStorage`, comme les conversations : une question a
// moitie ecrite perdue en fermant l'onglet est une frustration gratuite, et
// c'est souvent la question la plus difficile a formuler.
function readDraft(key: string | null): string {
  if (!key || typeof localStorage === "undefined") return "";
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeDraft(key: string, value: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, value);
  } catch {
    /* best-effort */
  }
}
