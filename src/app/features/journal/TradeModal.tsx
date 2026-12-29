import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { radioKeys } from "@/shared/ui/radioKeys";
import { platformLabel } from "@/modules/platforms/types";
import {
  X,
  Plus,
  CandlestickChart,
  ImagePlus,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  FilePenLine,
  Newspaper,
  Star,
  Wallet,
  Paperclip,
  FileText,
  Download,
  Bold,
  Italic,
  Underline,
} from "@/shared/ui/icons";
import { Trade, STRATEGIES, MISTAKE_OPTIONS } from "@/app/types";
import { POINT_VALUES, calcContracts as calcContractsFor } from "@/app/trading/positionCalc";
import { generateId } from "@/app/store";
import {
  loadConfluences,
  saveConfluences,
  loadAccountBalance,
  saveAccountBalance,
  uploadScreenshot,
  uploadTradeFile,
  deleteScreenshot,
} from "@/app/store";
import { useAuth } from "@/app/contexts/AuthContext";
import { useT } from "@/app/i18n/LanguageContext";
import { cn } from "@/shared/ui/cn";
import { useConfirm } from "@/app/contexts/ConfirmContext";
import { compressImageToFile } from "@/app/utils/image";
import { useScreenshotUrls } from "@/app/hooks/useScreenshotUrls";
import { ScreenshotImage } from "@/app/components/ScreenshotImage";
import { useDraftAutosave } from "@/app/hooks/useDraftAutosave";
import Lightbox from "@/app/components/Lightbox";
import {
  Modal,
  Textarea,
  Button,
  Chip,
  RemovableChip,
  CHIP_ROW,
  DateField,
  TimeField,
  Input,
  SignedNumberInput,
  Field,
  ChoiceGroup,
  Disclosure,
  SelectPicker,
  FormSection,
  FormLabel,
  FORM_LABEL,
  RichTextarea,
} from "@/shared/ui";
import { intlLocale } from "@/app/i18n/locale";
import {
  tradeDraftKey,
  nsKey,
  readJSON,
  writeJSON,
  removeKey,
  type TradeDraft,
} from "@/app/utils/persistence";
import {
  REFLECTION_REASONS,
  isIntentEmpty,
  isReflectionEmpty,
  type PlanRespected,
  type ReflectionReason,
  type TradeIntentInput,
  type TradeReflectionInput,
  type TradeJournalMeta,
  loadTradeIntent,
  loadTradeReflection,
} from "@/app/store/tradeIntel";
import { EMOTIONAL_STATES, type EmotionalState } from "@/app/trading/readiness";
import { currencySymbol, formatMoney } from "@/shared/currency";
import { pnlToKeep, resolveTradeResult } from "@/domain/tradeResult";
import { getSessionForTrade } from "@/domain/quantStats";
import { getDuration } from "@/domain/tradeCalcs";
import { provenanceAfterEdit } from "@/domain/tradeProvenance";
import { todayLocalDate } from "@/shared/calendar-date";
import { takeHandoff } from "@/app/utils/handoff";
import { useTradeNews } from "../news/useTradeNews";
import { useLiveTable } from "@/app/hooks/useLiveTable";
import { SymbolLogo } from "@/app/trading/SymbolLogo";
import { symbolChoices } from "@/app/trading/symbolCatalog";
import {
  draftOnlyScreenshots,
  restoreDraftAttachments,
  restoreDraftScreenshots,
} from "./tradeDraft";
import { normalizeAttachments, type TradeAttachment } from "@/domain/trade";
import { TradePricesSection } from "./TradePricesSection";
import { applyDefaults, loadTradeDefaults, rememberTradeDefaults } from "./tradeDefaults";
import { useAccounts } from "@/app/contexts/AccountContext";
import { loadTradingPlan } from "@/app/trading/tradingPlan";
import type { PlannedLevels } from "@/domain/executionPlan";

interface TradeModalProps {
  trade: Trade | null;
  /** Symboles déjà journalisés : proposés en tête du sélecteur. */
  usedSymbols?: readonly string[];
  onClose: () => void;
  onSave: (trade: Trade, meta: TradeJournalMeta) => Promise<boolean | void> | boolean | void;
}

// Plafonds d'un trade. Les captures vont dans Storage (compressées), la base ne
// garde que leurs chemins ; la note est bornée comme dans l'extension.
const MAX_SCREENSHOTS = 8;
const MAX_NOTE_LENGTH = 10_000;
/* Pièces jointes (D-051) : documents et PDF, 20 Mo chacun, 6 par trade. */
const MAX_ATTACHMENTS = 6;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const FILE_ACCEPT =
  ".pdf,.csv,.txt,.md,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp,application/pdf,text/plain,text/csv,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/png,image/jpeg,image/webp";

/** Taille lisible d'un fichier : « 431 Ko », « 2,4 Mo ». */
function fileSize(bytes: number): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/* Une fonction, pas une constante : lue au chargement du module, « aujourd'hui »
   restait la veille dans un onglet ouvert depuis hier. */
const newForm = () => ({ ...defaultForm, date: todayLocalDate() });

const defaultForm = {
  // La date CIVILE du trader, pas celle d'UTC (un trade du soir à Los Angeles
  // tombait au lendemain).
  date: todayLocalDate(),
  symbol: "",
  direction: "long" as "long" | "short" | "be",
  riskAmount: "",
  riskType: "dollar" as "dollar" | "percent",
  rMultiple: "",
  /** Montant tapé par le trader ; vide : risque × R. */
  pnlInput: "",
  pnl: 0,
  strategy: "Scalping",
  mistakes: [] as string[],
  setupQuality: 3,
  notes: "",
  screenshots: [] as string[],
  attachments: [] as TradeAttachment[],
  entryTime: "09:30",
  exitTime: "10:00",
  confluences: [] as string[],
  confidence: 70,
  mae: "",
  mfe: "",
  slippage: "",
  // Trade importé : P&L net et exécution, préremplis par le broker et
  // modifiables (le broker peut se tromper de frais, le trader de compte).
  brokerPnl: "",
  quantity: "",
  entryPrice: "",
  exitPrice: "",
  fees: "",
  intentEmotion: null as EmotionalState | null,
  intentReasoning: "",
  intentPlan: "",
  // Stop et cible réellement posés, en prix ; le plan de séance, figé (lecture seule).
  initialStop: "",
  initialTarget: "",
  planned: null as PlannedLevels | null,
  reflectionPlan: null as PlanRespected | null,
  reflectionReason: null as ReflectionReason | null,
  reflectionNote: "",
  // Après le trade, DÉCLARÉ : intensité 1-5 et envie de reprendre tout de suite.
  intensity: null as number | null,
  reentryUrge: null as boolean | null,
};

// L'émotion reprend `EMOTIONAL_STATES` de readiness.ts — un seul vocabulaire.
const EMOTION_LABELS: Record<EmotionalState, string> = {
  calm: "session.stateCalm",
  focused: "session.stateFocused",
  tired: "session.stateTired",
  anxious: "session.stateAnxious",
  frustrated: "session.stateFrustrated",
  overconfident: "session.stateOverconfident",
};

const REASON_LABELS: Record<ReflectionReason, string> = {
  fomo: "trade.reason.fomo",
  revenge: "trade.reason.revenge",
  early_entry: "trade.reason.early_entry",
  late_entry: "trade.reason.late_entry",
  wrong_setup: "trade.reason.wrong_setup",
  wrong_timing: "trade.reason.wrong_timing",
  wrong_risk: "trade.reason.wrong_risk",
  other: "trade.reason.other",
};

export default function TradeModal({ trade, usedSymbols, onClose, onSave }: TradeModalProps) {
  const { user } = useAuth();
  const userId = user?.id || "";
  const { t, lang } = useT();
  const draftKey = trade ? nsKey(userId, `draft.trade.${trade.id}`) : tradeDraftKey(userId);
  const hadDraftOnOpenRef = useRef(Boolean(readJSON<TradeDraft | null>(draftKey, null)));
  // Unsaved inputs outside the trade row (new confluence and calculator) are
  // still user edits; recover them just like the trade fields.
  const restoredUiRef = useRef(
    readJSON<{
      __ui?: {
        newConfluence?: string;
        stopPoints?: string;
        pointValue?: string;
        rDraft?: string | null;
      };
    } | null>(draftKey, null)?.__ui,
  );

  const [userConfluences, setUserConfluences] = useState<string[]>([]);
  const [newConfluence, setNewConfluence] = useState(
    () => restoredUiRef.current?.newConfluence ?? "",
  );
  const [accountBalance, setAccountBalance] = useState<number>(25000);
  // Confluences ou solde changés sur un autre appareil : la liste suit.
  useLiveTable("profiles", () => {
    if (!userId) return;
    loadConfluences(userId)
      .then((c) => setUserConfluences(c))
      .catch(() => {});
    loadAccountBalance(userId)
      .then((b) => setAccountBalance(b))
      .catch(() => {});
  });

  useEffect(() => {
    if (!userId) return;
    let active = true;
    loadConfluences(userId)
      .then((c) => {
        if (active) setUserConfluences(c);
      })
      .catch(() => {});
    loadAccountBalance(userId)
      .then((b) => {
        if (active) setAccountBalance(b);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId]);

  // Draft memory: all fields, including Storage screenshot paths, survive a
  // close, reload or account page switch. Existing edits use a separate key.
  // Only references are stored locally, never photo bytes or signed URLs.
  // Un trade EN COURS D'ÉDITION a son propre brouillon, distinct de celui du
  // formulaire vierge : corriger la note d'un trade existant, cliquer à côté
  // par accident et tout reperdre était exactement le même drame que pour une
  // nouvelle saisie — la seule différence était qu'on ne protégeait que l'une
  // des deux.
  const [draftRestored, setDraftRestored] = useState(false);
  const [form, setForm] = useState(() => {
    if (trade) {
      const base = {
        ...defaultForm,
        date: trade.date,
        symbol: trade.symbol,
        direction: trade.direction,
        // Un trade importé sans stop retrouvé arrive à risque 0 : le champ
        // reste VIDE (et non « 0 ») pour que le trader voie qu'il est à saisir.
        riskAmount:
          (trade.broker || trade.reviewPending) && !(trade.riskAmount > 0)
            ? ""
            : String(trade.riskAmount),
        rMultiple: String(trade.rMultiple),
        pnlInput: trade.direction === "be" ? "" : pnlToKeep(trade),
        pnl: trade.pnl,
        strategy: trade.strategy,
        mistakes: trade.mistakes,
        setupQuality: trade.setupQuality,
        notes: trade.notes,
        screenshots: trade.screenshots,
        attachments: normalizeAttachments(trade.attachments),
        entryTime: trade.entryTime,
        exitTime: trade.exitTime,
        confluences: trade.confluences,
        confidence: trade.confidence,
        mae: trade.mae != null ? String(trade.mae) : "",
        mfe: trade.mfe != null ? String(trade.mfe) : "",
        slippage: trade.slippage != null ? String(trade.slippage) : "",
        brokerPnl: trade.broker || trade.reviewPending ? String(trade.pnl) : "",
        quantity: trade.quantity != null ? String(trade.quantity) : "",
        entryPrice: trade.entryPrice != null ? String(trade.entryPrice) : "",
        exitPrice: trade.exitPrice != null ? String(trade.exitPrice) : "",
        fees: trade.fees != null ? String(trade.fees) : "",
      };
      // Reprendre aussi les photos ajoutées, retirées ou réordonnées.
      const pending = readJSON<TradeDraft | null>(draftKey, null);
      return pending
        ? {
            ...base,
            ...pending,
            screenshots: restoreDraftScreenshots(pending.screenshots, trade.screenshots),
            attachments: restoreDraftAttachments(
              pending.attachments,
              normalizeAttachments(trade.attachments),
            ),
          }
        : base;
    }
    const saved = readJSON<TradeDraft | null>(draftKey, null);
    if (saved)
      return {
        ...newForm(),
        ...saved,
        screenshots: restoreDraftScreenshots(saved.screenshots, []),
        attachments: restoreDraftAttachments(saved.attachments, []),
      };
    return newForm();
  });

  // Flag the restored-draft badge on first mount (post-state, avoids SSR mismatch).
  useEffect(() => {
    if (readJSON<TradeDraft | null>(draftKey, null)) setDraftRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [showCalc, setShowCalc] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  // Barre de style fixe pour les notes (D-051) + téléversement des fichiers.
  const notesFormatRef = useRef<((cmd: "bold" | "italic" | "underline") => void) | null>(null);
  const [filesBusy, setFilesBusy] = useState(false);
  const [fileNotice, setFileNotice] = useState<string | null>(null);
  const filesBusyRef = useRef(false);
  const [showIntent, setShowIntent] = useState(false);
  const [showReflection, setShowReflection] = useState(false);
  // Ouvert d'office quand le trade porte déjà un plan ou des prix : on les voit.
  const [showPrices, setShowPrices] = useState<boolean | null>(null);
  const [stopPoints, setStopPoints] = useState(() => restoredUiRef.current?.stopPoints ?? "");
  const [pointValue, setPointValue] = useState(() => restoredUiRef.current?.pointValue ?? "20");

  // ÉDITION : recharge l'intention et la réflexion DÉJÀ capturées pour ce trade.
  // Sans ça, les sections « Avant/après trade » s'ouvraient vides même quand le
  // trader avait rempli ces champs au moment du log — la donnée existait mais
  // devenait INVISIBLE dès qu'on réouvrait le formulaire. On les rouvre aussi
  // quand elles existent, pour que le trader les VOIE.
  useEffect(() => {
    if (!userId || !trade) return;
    let active = true;
    void Promise.all([
      loadTradeIntent(userId, trade.id).catch(() => null),
      loadTradeReflection(userId, trade.id).catch(() => null),
    ]).then(([intent, reflection]) => {
      if (!active) return;
      if (!intent && !reflection) return;
      // Server metadata must never overwrite a recovered draft or fields
      // already edited while this request was in flight.
      if (!hadDraftOnOpenRef.current && !hasInteractedRef.current) {
        setForm((f) => ({
          ...f,
          intentEmotion: intent?.emotion ?? f.intentEmotion,
          intentReasoning: intent?.reasoning ?? f.intentReasoning,
          intentPlan: intent?.plan ?? f.intentPlan,
          initialStop: intent?.initialStop != null ? String(intent.initialStop) : f.initialStop,
          initialTarget:
            intent?.initialTarget != null ? String(intent.initialTarget) : f.initialTarget,
          planned: intent?.planned ?? f.planned,
          reflectionPlan: reflection?.planRespected ?? f.reflectionPlan,
          reflectionReason: reflection?.reason ?? f.reflectionReason,
          reflectionNote: reflection?.note ?? f.reflectionNote,
          intensity: reflection?.intensity ?? f.intensity,
          reentryUrge: reflection?.reentryUrge ?? f.reentryUrge,
        }));
      }
      if (intent) setShowIntent(true);
      if (reflection) setShowReflection(true);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, trade?.id]);

  // NOUVEAU TRADE OUVERT DEPUIS LA CHECKLIST : le plan de séance a déposé ce
  // qu'il sait déjà (sens, risque, état, plan, réflexion du bilan). Pris dans
  // un effet et non dans l'état initial : le relais se consomme une seule
  // fois, et le double rendu du mode strict l'aurait lu deux fois. Le relais
  // l'emporte sur un brouillon : il décrit le trade qu'on est en train d'encoder.
  useEffect(() => {
    if (trade) return;
    const prefill = takeHandoff("trade");
    if (!prefill) return;
    setForm((f) => ({ ...f, ...prefill }));
    if (prefill.intentEmotion || prefill.intentPlan || prefill.intentReasoning) setShowIntent(true);
    if (prefill.reflectionPlan) setShowReflection(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // TRADE EXISTANT OUVERT DEPUIS LE BILAN DE SÉANCE : on le complète, on ne
  // l'écrase pas. Les erreurs s'ajoutent à celles déjà cochées ; la réflexion
  // et l'intention ne remplissent que les champs vides. Celles déjà en base,
  // chargées par l'effet précédent, gardent le dernier mot.
  useEffect(() => {
    if (!trade) return;
    const review = takeHandoff("tradeReview");
    if (!review || review.tradeId !== trade.id) return;
    setForm((f) => ({
      ...f,
      mistakes: Array.from(new Set([...f.mistakes, ...(review.mistakes ?? [])])),
      intentEmotion: f.intentEmotion ?? review.intentEmotion ?? null,
      intentReasoning: f.intentReasoning || review.intentReasoning || "",
      intentPlan: f.intentPlan || review.intentPlan || "",
      reflectionPlan: f.reflectionPlan ?? review.reflectionPlan ?? null,
      reflectionReason: f.reflectionReason ?? review.reflectionReason ?? null,
      reflectionNote: f.reflectionNote || review.reflectionNote || "",
    }));
    setShowIntent(true);
    setShowReflection(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* LES DÉFAUTS DU COMPTE ACTIF — un nouveau trade part du symbole, du setup
     et du risque du dernier trade encodé sur CE compte. Seulement dans un
     formulaire vierge (ni brouillon, ni trade existant), seulement les
     champs vides : le relais de la séance garde le dernier mot. */
  const { activeId, activeAccount } = useAccounts();
  useEffect(() => {
    if (trade || !userId || hadDraftOnOpenRef.current) return;
    let active = true;
    void loadTradeDefaults(userId, activeId)
      .then((d) => {
        if (active && d && !hasInteractedRef.current) {
          setForm((f) => applyDefaults(f, d, defaultForm.strategy));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, activeId]);

  // Les setups du plan de trading passent en tête des stratégies : le
  // vocabulaire du trader, pas une liste générique.
  const [planSetups, setPlanSetups] = useState<string[]>([]);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void loadTradingPlan(userId)
      .then((p) => {
        if (active) setPlanSetups(p.setups.map((s) => s.name.trim()).filter(Boolean));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId]);

  const [showAllMistakes, setShowAllMistakes] = useState(false);
  const [uploading, setUploading] = useState(false);
  // Notes mises en forme : gras / italique / souligné (voir `shared/richText`).
  const setNotes = useCallback((notes: string) => setForm((f) => ({ ...f, notes })), []);
  const richTextLabels = useMemo(
    () => ({
      toolbar: t("richText.toolbar"),
      bold: t("richText.bold"),
      italic: t("richText.italic"),
      underline: t("richText.underline"),
    }),
    [t],
  );
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const riskDollar = useMemo(() => {
    const val = parseFloat(form.riskAmount) || 0;
    if (form.riskType === "dollar") return val;
    return (val / 100) * accountBalance;
  }, [form.riskAmount, form.riskType, accountBalance]);

  /* LE P&L D'UN TRADE IMPORTÉ EST LA RÉFÉRENCE, PAS UN CALCUL. Pour une
     saisie manuelle, P&L = risque × R. Pour un trade venu du broker, le P&L
     net est ce que le compte a encaissé : c'est lui qui fait foi, et le R qui
     s'en DÉDUIT avec le risque que le trader confirme. Sans ce renversement,
     saisir le risque d'un trade importé (R encore à 0) aurait écrit un P&L
     nul par-dessus celui du broker.
     Les deux restent MODIFIABLES : corriger le P&L recalcule le R, saisir un
     R réécrit le P&L (risque × R). Le trader a toujours le dernier mot. */
  // Un import CSV encore à relire porte lui aussi un P&L OBSERVÉ (la colonne
  // du fichier). Le recalculer « risque × R » au moment de la relecture
  // écrivait un P&L nul quand le fichier n'avait pas de risque (R à 0), et
  // arrondissait le P&L réel au R près sinon.
  // Backtest d'une plateforme : son P&L est celui de la plateforme, qui fait
  // foi sur l'exécution — même règle qu'un trade broker.
  const pnlLocked = !!trade?.broker || !!trade?.platform || !!trade?.reviewPending;
  const pnlLabelKey = trade?.broker ? "trade.brokerPnl" : "trade.importedPnl";
  const brokerPnl = pnlLocked ? parseFloat(form.brokerPnl) || 0 : null;
  const derivedR = pnlLocked && riskDollar > 0 ? (brokerPnl as number) / riskDollar : 0;
  // Saisie du R en cours : le champ montre ce qui est tapé, pas l'arrondi
  // recalculé à chaque frappe (« 1. » deviendrait « 1.00 » sous le curseur).
  const [rDraft, setRDraft] = useState<string | null>(() => restoredUiRef.current?.rDraft ?? null);
  const editBrokerR = (value: string) => {
    setRDraft(value);
    const r = parseFloat(value);
    if (riskDollar > 0 && Number.isFinite(r)) {
      setForm((f) => ({ ...f, brokerPnl: String(Math.round(riskDollar * r * 100) / 100) }));
    }
  };
  /** Un nombre saisi, ou `null` si le champ est vide (donnée inconnue). */
  const optionalNumber = (v: string): number | null => {
    if (v.trim() === "") return null;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
  };

  const pricesOpen =
    showPrices ??
    (form.planned != null ||
      form.initialStop !== "" ||
      form.initialTarget !== "" ||
      (!trade?.broker && (form.entryPrice !== "" || form.exitPrice !== "")));

  const calculatedPnl = useMemo(() => {
    if (pnlLocked) return brokerPnl as number;
    if (form.direction === "be") return 0;
    return resolveTradeResult(riskDollar, form.rMultiple, form.pnlInput).pnl;
  }, [riskDollar, form.rMultiple, form.pnlInput, form.direction, pnlLocked, brokerPnl]);
  /* LE RÉSULTAT PAR L'UN OU L'AUTRE BOUT. Taper le montant remplit le R, taper
     le R remplit le montant : beaucoup de traders ne connaissent que l'un. */
  const byAmount = form.pnlInput !== "";
  const shownR = byAmount
    ? riskDollar > 0 && Number.isFinite(parseFloat(form.pnlInput))
      ? resolveTradeResult(riskDollar, "", form.pnlInput).r.toFixed(2)
      : ""
    : form.rMultiple;
  const shownPnl = byAmount
    ? form.pnlInput
    : form.direction === "be"
      ? "0"
      : riskDollar > 0 && Number.isFinite(parseFloat(form.rMultiple))
        ? String(calculatedPnl)
        : "";

  // Position-size helper — shared math with the Lot Size Calculator page.
  const calcContracts = useMemo(
    () => calcContractsFor(riskDollar, parseFloat(stopPoints) || 0, parseFloat(pointValue) || 0),
    [riskDollar, stopPoints, pointValue],
  );

  // Images are uploaded to private Supabase Storage. The draft keeps their
  // paths, so closing the modal MUST NOT delete them. Only an explicit remove
  // or discard may delete draft-owned files.
  const savedRef = useRef(false);
  const uploadGenerationRef = useRef(0);
  const uploadingRef = useRef(false);
  const mountedRef = useRef(false);
  const latestFormRef = useRef(form);
  latestFormRef.current = form;
  const screenshotUrls = useScreenshotUrls(form.screenshots);
  const attachmentUrls = useScreenshotUrls(form.attachments.map((a) => a.path));

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleScreenshotUpload = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || files.length === 0 || !userId || uploadingRef.current) return;
      uploadingRef.current = true;
      setUploading(true);
      const generation = uploadGenerationRef.current;
      try {
        for (const file of Array.from(files)) {
          if (latestFormRef.current.screenshots.length >= MAX_SCREENSHOTS) break;
          try {
            const compressed = await compressImageToFile(file);
            const path = await uploadScreenshot(userId, compressed);
            // A discarded/saved draft must never be resurrected by a late upload.
            if (generation !== uploadGenerationRef.current || savedRef.current) {
              void deleteScreenshot(path).catch(() => {});
              continue;
            }
            // A modal may close while an upload is in flight. In that case
            // finish writing the Storage path into the draft without setState.
            const current = mountedRef.current
              ? latestFormRef.current
              : (readJSON<typeof form | null>(draftKey, null) ?? latestFormRef.current);
            const next = {
              ...current,
              screenshots: [...current.screenshots, path].slice(0, MAX_SCREENSHOTS),
            };
            latestFormRef.current = next;
            const pending = readJSON<TradeDraft | null>(draftKey, null);
            writeJSON(draftKey, { ...pending, ...next, __ui: pending?.__ui });
            if (mountedRef.current) {
              setForm(next);
              setDraftRestored(true);
            }
          } catch {
            // An unsuccessful upload is not shown or saved as a broken image.
          }
        }
      } finally {
        uploadingRef.current = false;
        if (mountedRef.current) setUploading(false);
      }
    },
    [draftKey, userId],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files = Array.from(items)
        .filter((it) => it.type.startsWith("image/"))
        .map((it) => it.getAsFile())
        .filter((f): f is File => !!f);
      if (files.length === 0) return;
      e.preventDefault();
      handleScreenshotUpload(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [handleScreenshotUpload]);

  // Every modification is draft-worthy: one letter, direction, time, date,
  // notes, checkbox, and also screenshot order/selection. Never require the
  // symbol or another field to be populated first. Keep saving even if the
  // user undoes a change, so storage matches the last visible state.
  const initialSnapshot = useRef<string | null>(null);
  const hasInteractedRef = useRef(false);
  const draftState = useMemo(
    () => ({ ...form, __ui: { newConfluence, stopPoints, pointValue, rDraft } }),
    [form, newConfluence, stopPoints, pointValue, rDraft],
  );
  const draftBody = JSON.stringify(draftState);
  if (initialSnapshot.current === null) initialSnapshot.current = draftBody;
  if (draftBody !== initialSnapshot.current) hasInteractedRef.current = true;
  const dirty = hasInteractedRef.current || draftRestored;

  useDraftAutosave(draftKey, draftState, {
    dirty,
    immediate: true,
    guard: () => !savedRef.current,
  });

  useEffect(() => {
    if (dirty) setDraftRestored(true);
  }, [dirty]);

  const confirm = useConfirm();
  /* SUPPRIMER UN BROUILLON SE CONFIRME. Un clic sur le badge effaçait tout ce
     qui avait été saisi, sans retour possible — et le badge est posé à côté du
     titre, là où le pouce passe. */
  const discardDraft = async () => {
    const ok = await confirm(t("trade.discardDraftConfirm"), {
      danger: true,
      detail: t("common.irreversible"),
      confirmLabel: t("trade.discardDraft"),
    });
    if (!ok) return;
    // Do not delete a screenshot that still belongs to the original trade.
    uploadGenerationRef.current++;
    for (const path of draftOnlyScreenshots(form.screenshots, trade?.screenshots)) {
      void deleteScreenshot(path).catch(() => {});
    }
    for (const path of draftOnlyScreenshots(
      form.attachments.map((a) => a.path),
      (trade?.attachments ?? []).map((a) => a.path),
    )) {
      void deleteScreenshot(path).catch(() => {});
    }
    removeKey(draftKey);
    setDraftRestored(false);
    const fresh = newForm();
    latestFormRef.current = fresh;
    initialSnapshot.current = JSON.stringify({
      ...fresh,
      __ui: { newConfluence: "", stopPoints: "", pointValue: "20", rDraft: null },
    });
    hasInteractedRef.current = false;
    setNewConfluence("");
    setStopPoints("");
    setPointValue("20");
    setRDraft(null);
    setForm(fresh);
  };

  // Ordre des captures : la première image est la vignette du trade et la
  // séquence raconte le trade (contexte → entrée → sortie). On peut la
  // réarranger sans devoir tout resupprimer et réuploader : glisser-déposer
  // au bureau, flèches au doigt sur mobile.
  const dragIndex = useRef<number | null>(null);
  const moveScreenshot = useCallback((from: number, to: number) => {
    setForm((f) => {
      if (to < 0 || to >= f.screenshots.length || from === to) return f;
      const next = [...f.screenshots];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return { ...f, screenshots: next };
    });
  }, []);

  const removeScreenshot = (idx: number) => {
    const removed = form.screenshots[idx];
    // Also works after a reload: newly uploaded draft photos are draft-owned,
    // but existing trade photos are only removed after a successful save.
    if (removed && draftOnlyScreenshots([removed], trade?.screenshots).length) {
      void deleteScreenshot(removed).catch(() => {});
    }
    setForm((f) => ({ ...f, screenshots: f.screenshots.filter((_, i) => i !== idx) }));
  };

  /* FICHIERS JOINTS (D-051) — PDF, CSV, texte, Word, Excel ou image, dans le
     même bucket privé que les captures. Le trade ne garde que le chemin et
     la fiche du fichier ; le brouillon les reprend comme les captures. */
  const handleFileUpload = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0 || !userId || filesBusyRef.current) return;
    filesBusyRef.current = true;
    setFilesBusy(true);
    setFileNotice(null);
    try {
      for (const file of Array.from(files)) {
        if (latestFormRef.current.attachments.length >= MAX_ATTACHMENTS) {
          setFileNotice(t("trade.filesMax").replace("{max}", String(MAX_ATTACHMENTS)));
          break;
        }
        if (file.size > MAX_FILE_BYTES) {
          setFileNotice(t("trade.fileTooLarge").replace("{name}", file.name));
          continue;
        }
        try {
          const path = await uploadTradeFile(userId, file);
          if (!mountedRef.current) {
            void deleteScreenshot(path).catch(() => {});
            return;
          }
          const entry: TradeAttachment = {
            path,
            name: file.name,
            size: file.size,
            type: file.type || "",
          };
          setForm((f) => ({
            ...f,
            attachments: [...f.attachments, entry].slice(0, MAX_ATTACHMENTS),
          }));
        } catch {
          setFileNotice(t("trade.fileFailed").replace("{name}", file.name));
        }
      }
    } finally {
      filesBusyRef.current = false;
      setFilesBusy(false);
    }
  };

  const removeAttachment = (idx: number) => {
    const removed = form.attachments[idx];
    if (
      removed &&
      draftOnlyScreenshots(
        [removed.path],
        (trade?.attachments ?? []).map((a) => a.path),
      ).length
    ) {
      void deleteScreenshot(removed.path).catch(() => {});
    }
    setForm((f) => ({ ...f, attachments: f.attachments.filter((_, i) => i !== idx) }));
  };

  const addConfluence = () => {
    const trimmed = newConfluence.trim();
    if (trimmed && !userConfluences.includes(trimmed)) {
      const updated = [...userConfluences, trimmed];
      setUserConfluences(updated);
      saveConfluences(userId, updated);
    }
    setNewConfluence("");
  };

  /* La croix touche le libellé qu'on coche, et la liste sert à TOUS les trades :
     un appui à côté l'amputait sans retour. */
  const removeConfluence = async (c: string) => {
    const ok = await confirm(t("trade.removeConfluenceConfirm").replace("{name}", c), {
      danger: true,
      confirmLabel: t("common.remove"),
    });
    if (!ok) return;
    const updated = userConfluences.filter((x) => x !== c);
    setUserConfluences(updated);
    saveConfluences(userId, updated);
    setForm((f) => ({ ...f, confluences: f.confluences.filter((x) => x !== c) }));
  };

  const toggleConfluence = (c: string) => {
    setForm((f) => ({
      ...f,
      confluences: f.confluences.includes(c)
        ? f.confluences.filter((x) => x !== c)
        : [...f.confluences, c],
    }));
  };

  const handleSave = async () => {
    // A trade must not be committed before its files finish uploading.
    if (uploadingRef.current || filesBusyRef.current) return;
    const isBE = form.direction === "be";
    const risk = riskDollar;
    // Trade importé : le R se déduit du P&L broker (exact, sans arrondi au
    // centième qui ferait dériver le P&L d'un cent).
    const outcome = resolveTradeResult(risk, form.rMultiple, form.pnlInput);
    const rm = pnlLocked ? Math.round(derivedR * 10000) / 10000 : isBE ? 0 : outcome.r;
    // Keep the draft during the server write. If it fails, the user can
    // reopen TradeModal without losing text or screenshot references.
    // Les captures retirées d'un trade existant sont supprimées par
    // `App.handleSave` APRÈS l'enregistrement réussi (`orphanedScreenshots`) :
    // si l'écriture échoue, le trade restauré garde des fichiers intacts.
    const intent: TradeIntentInput = {
      emotion: form.intentEmotion,
      reasoning: form.intentReasoning.trim() ? form.intentReasoning : null,
      plan: form.intentPlan.trim() ? form.intentPlan : null,
      planned: form.planned,
      initialStop: optionalNumber(form.initialStop),
      initialTarget: optionalNumber(form.initialTarget),
    };
    const reflection: TradeReflectionInput = {
      planRespected: form.reflectionPlan,
      reason: form.reflectionReason,
      note: form.reflectionNote.trim() ? form.reflectionNote : null,
      intensity: form.intensity,
      reentryUrge: form.reentryUrge,
    };
    const tradeId = trade?.id || generateId();
    try {
      const result = await onSave(
        {
          id: tradeId,
          date: form.date,
          symbol: form.symbol.toUpperCase(),
          direction: form.direction,
          pnl: pnlLocked ? Math.round((brokerPnl as number) * 100) / 100 : isBE ? 0 : outcome.pnl,
          riskAmount: Math.round(risk * 100) / 100,
          rMultiple: rm,
          strategy: form.strategy,
          mistakes: form.mistakes,
          setupQuality: form.setupQuality,
          notes: form.notes,
          screenshots: form.screenshots,
          attachments: form.attachments,
          entryTime: form.entryTime,
          exitTime: form.exitTime,
          confluences: form.confluences,
          confidence: form.confidence,
          mae: form.mae === "" ? null : parseFloat(form.mae) || 0,
          mfe: form.mfe === "" ? null : parseFloat(form.mfe) || 0,
          slippage: form.slippage === "" ? null : parseFloat(form.slippage) || 0,
          // Any save through the form makes the trade "real" — demo badge drops.
          isExample: false,
          // Le compte du trade VOYAGE avec lui : le formulaire ne l'édite pas, il
          // ne doit pas non plus le perdre (sans `accountId`, un trade modifié
          // depuis un autre compte actif y était réaffecté — voir `tradeToRow`).
          accountId: trade?.accountId,
          // L'exécution est éditable pour tous les trades (le formulaire part
          // des valeurs enregistrées) ; les frais d'un trade manuel restent ceux
          // déjà connus.
          quantity: optionalNumber(form.quantity),
          entryPrice: optionalNumber(form.entryPrice),
          exitPrice: optionalNumber(form.exitPrice),
          fees: pnlLocked ? optionalNumber(form.fees) : trade?.fees,
          broker: trade?.broker,
          // Backtest : la plateforme et ses niveaux voyagent avec le trade
          // (le formulaire ne les édite pas).
          platform: trade?.platform,
          initialStopLoss: trade?.initialStopLoss,
          currentStopLoss: trade?.currentStopLoss,
          initialTakeProfit: trade?.initialTakeProfit,
          currentTakeProfit: trade?.currentTakeProfit,
          externalId: trade?.externalId,
          brokerAccount: trade?.brokerAccount,
          copiedFrom: trade?.copiedFrom,
          // Enregistré depuis le formulaire = relu.
          reviewPending: false,
          // Provenance (lot 1) : un risque modifié devient déclaré par le
          // trader, une heure corrigée retire l'instant qui ne la prouve plus.
          ...provenanceAfterEdit(trade ?? null, {
            date: form.date,
            entryTime: form.entryTime,
            exitTime: form.exitTime,
            riskAmount: Math.round(risk * 100) / 100,
          }),
        },
        {
          intent: isIntentEmpty(intent) ? null : intent,
          reflection: isReflectionEmpty(reflection) ? null : reflection,
        },
      );
      if (result !== false) {
        savedRef.current = true;
        if (!trade && userId) {
          void rememberTradeDefaults(userId, activeId, {
            symbol: form.symbol.toUpperCase(),
            strategy: form.strategy,
            riskAmount: form.riskAmount,
            riskType: form.riskType,
          }).catch(() => {});
        }
        // Avoid deleting a newer draft created while the server was saving.
        const saved = readJSON<TradeDraft | null>(draftKey, null);
        if (saved && JSON.stringify(saved) === JSON.stringify(draftState)) removeKey(draftKey);
      }
    } catch (error) {
      console.error("Trade save failed; draft preserved", error);
    }
  };

  /* Une sortie AVANT l'entrée est une donnée impossible pour un trade du jour
     (le modèle n'a qu'une date par trade : pas de trade de nuit à préserver).
     Même minute = autorisé : un scalp tient souvent dans la minute. Les heures
     sont normalisées (« 9:05 » importé d'un CSV → « 09:05 ») avant comparaison. */
  const hhmm = (v: string) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(v ?? "");
    return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
  };
  // Un trade IMPORTÉ peut passer minuit (session du soir) : ses heures sont
  // celles du broker, pas une saisie à corriger.
  const timeError =
    !pnlLocked && form.entryTime && form.exitTime && hhmm(form.exitTime) < hhmm(form.entryTime)
      ? t("trade.error.exitBeforeEntry")
      : null;
  const rMultipleError =
    form.direction !== "be" &&
    (byAmount
      ? isNaN(parseFloat(form.pnlInput))
      : form.rMultiple !== "" && isNaN(parseFloat(form.rMultiple)))
      ? t("trade.error.resultNumber")
      : null;
  const rOk = pnlLocked || form.direction === "be" || byAmount || form.rMultiple !== "";
  const isValid =
    form.symbol &&
    form.date &&
    parseFloat(form.riskAmount) > 0 &&
    rOk &&
    // P&L d'un trade importé vidé : refusé plutôt qu'enregistré à 0, ce qui
    // ferait d'un gain un trade nul dans toutes les statistiques.
    (!pnlLocked || (form.brokerPnl.trim() !== "" && Number.isFinite(parseFloat(form.brokerPnl)))) &&
    !timeError &&
    !rMultipleError;

  /* LES REPÈRES DE SAISIE. Chaque section porte un numéro qui devient une
     coche quand ses champs obligatoires sont remplis : le trader voit d'un
     coup d'œil ce qu'il reste à saisir, et où. */
  const symbolOk = form.symbol.trim() !== "";
  const symbolOptions = useMemo(
    () =>
      symbolChoices(usedSymbols ?? [], form.symbol).map((c) => ({
        value: c.symbol,
        label: c.symbol,
        hint: c.name || undefined,
        icon: <SymbolLogo symbol={c.symbol} size="sm" />,
      })),
    [usedSymbols, form.symbol],
  );
  const riskOk = parseFloat(form.riskAmount) > 0;
  const tradeDone = symbolOk && !!form.date;
  const resultDone = riskOk && rOk && !rMultipleError;
  // Libellé sans l'astérisque : la pastille du champ dit déjà « obligatoire ».
  const req = (key: Parameters<typeof t>[0]) => t(key).replace(/\s*\*$/, "");
  const session = getSessionForTrade({
    entryTime: form.entryTime,
    broker: trade?.broker,
    reviewPending: trade?.reviewPending,
  });
  const tone =
    form.direction === "be"
      ? "flat"
      : calculatedPnl > 0
        ? "up"
        : calculatedPnl < 0
          ? "down"
          : "flat";
  const qualityLabels = [
    t("trade.quality1"),
    t("trade.quality2"),
    t("trade.quality3"),
    t("trade.quality4"),
    t("trade.quality5"),
  ];
  const confidenceLevel = form.confidence >= 75 ? "high" : form.confidence >= 50 ? "mid" : "low";

  return (
    <>
      <Modal
        open
        onClose={onClose}
        closeOnBackdrop={!dirty}
        labelledBy="trade-form-title"
        className="tv-trade-modal tv-trade-modal-v2 tv-compact-form relative flex max-h-[min(94dvh,880px)] flex-col overflow-hidden md:max-w-[1060px]"
      >
        {/* Le liseré du haut dit le SIGNE de la saisie : vert gagnant, rouge
            perdant, neutre sinon. Un trait plein de deux pixels, sans effet. */}
        <div className="tv-trade-stripe" data-tone={tone} aria-hidden />
        <header className="flex shrink-0 items-center gap-2.5 border-b border-[var(--tv-border)] px-4 py-2.5 sm:px-5">
          <span className="tv-trade-pill" data-tone={tone}>
            <CandlestickChart className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="trade-form-title" className="tv-title leading-tight">
              {trade ? t("trade.editTitle") : t("trade.newTitle")}
            </h2>
            <p className="tv-row-label truncate">
              {!trade && activeAccount ? `${activeAccount.name} · ` : ""}
              {form.symbol ? `${form.symbol.toUpperCase()} · ` : ""}
              {form.direction === "long"
                ? t("common.long")
                : form.direction === "short"
                  ? t("common.short")
                  : t("common.be")}
            </p>
          </div>
          {!trade && draftRestored && (
            <button
              type="button"
              onClick={() => void discardDraft()}
              title={t("trade.discardDraft")}
              className="tv-draft-badge"
            >
              <FilePenLine className="h-3.5 w-3.5" /> {t("trade.draftBadge")}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <form
          id="trade-entry-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (isValid && !uploading) void handleSave();
          }}
          className="tv-trade-form min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6"
        >
          <div className="tv-trade-cols">
            {/* COLONNE GAUCHE — LES IMAGES ET LES FICHIERS (D-051) */}
            <aside className="tv-trade-media" aria-label={t("trade.media")}>
              <div className="tv-trade-media-panel">
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="tv-label">
                      {t("trade.screenshots").replace("{max}", String(MAX_SCREENSHOTS))}
                    </span>
                    {/* Un raccourci clavier : sans objet au doigt. */}
                    <span className="text-[11px] text-slate-600 pointer-coarse:hidden">
                      {t("common.pasteHint")}
                    </span>
                  </div>
                  <div className="tv-trade-shots">
                    {form.screenshots.map((shot, i) => (
                      <div
                        key={shot || i}
                        draggable
                        onDragStart={() => {
                          dragIndex.current = i;
                        }}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (dragIndex.current !== null) moveScreenshot(dragIndex.current, i);
                          dragIndex.current = null;
                        }}
                        onDragEnd={() => {
                          dragIndex.current = null;
                        }}
                        className="group relative aspect-square cursor-grab overflow-hidden rounded-xl border border-[var(--tv-border)] active:cursor-grabbing"
                      >
                        <button
                          type="button"
                          onClick={() => setLightboxIndex(i)}
                          className="block h-full w-full"
                        >
                          <ScreenshotImage
                            path={shot}
                            url={screenshotUrls[shot] ?? ""}
                            alt={`Screenshot ${i + 1}`}
                            boxClassName="h-full w-full"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        </button>
                        {/* Rang + flèches de réordonnancement (tactile). */}
                        <span className="tv-figure absolute left-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-md bg-black/70 text-[11px] text-white">
                          {i + 1}
                        </span>
                        {form.screenshots.length > 1 && (
                          <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                            <button
                              type="button"
                              disabled={i === 0}
                              onClick={() => moveScreenshot(i, i - 1)}
                              aria-label={t("trade.moveScreenshotLeft")}
                              className="grid flex-1 place-items-center py-1 text-white disabled:opacity-25"
                            >
                              <ArrowLeft className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={i === form.screenshots.length - 1}
                              onClick={() => moveScreenshot(i, i + 1)}
                              aria-label={t("trade.moveScreenshotRight")}
                              className="grid flex-1 place-items-center py-1 text-white disabled:opacity-25"
                            >
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => removeScreenshot(i)}
                          aria-label={t("common.remove")}
                          className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--tv-plate-3)] opacity-60 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                        >
                          <X className="h-3 w-3 text-white" />
                        </button>
                      </div>
                    ))}
                    {form.screenshots.length < MAX_SCREENSHOTS && (
                      <label className="tv-trade-drop aspect-square">
                        {uploading ? (
                          <div className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--tv-border)] border-t-[var(--tv-accent)]" />
                        ) : (
                          <>
                            <ImagePlus className="h-5 w-5" />
                            <span className="mt-1 text-[11px]">{t("trade.upload")}</span>
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={(e) => handleScreenshotUpload(e.target.files)}
                          className="sr-only"
                        />
                      </label>
                    )}
                  </div>
                </div>

                {/* FICHIERS — PDF, CSV, texte, Word, Excel, image. */}
                <div className="tv-trade-files">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="tv-label">{t("trade.files")}</span>
                    <span className="tv-figure text-[11px] text-slate-600">
                      {form.attachments.length}/{MAX_ATTACHMENTS}
                    </span>
                  </div>
                  {form.attachments.length > 0 && (
                    <ul className="tv-trade-filelist">
                      {form.attachments.map((file, i) => (
                        <li key={file.path} className="tv-trade-file">
                          <span className="tv-trade-fileicon" aria-hidden>
                            <FileText className="h-4 w-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              className="block truncate text-[12.5px] text-slate-200"
                              title={file.name}
                            >
                              {file.name}
                            </span>
                            <span className="tv-figure block text-[11px] text-slate-500">
                              {file.size ? fileSize(file.size) : t("trade.files")}
                            </span>
                          </span>
                          <a
                            href={attachmentUrls[file.path] ?? undefined}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`${t("common.view")} ${file.name}`}
                            title={t("common.view")}
                            className="tv-trade-filebtn"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => removeAttachment(i)}
                            aria-label={`${t("common.remove")} ${file.name}`}
                            title={t("common.remove")}
                            className="tv-trade-filebtn"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {form.attachments.length < MAX_ATTACHMENTS && (
                    <label className="tv-trade-filedrop">
                      {filesBusy ? (
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--tv-border)] border-t-[var(--tv-accent)]" />
                      ) : (
                        <Paperclip className="h-4 w-4" />
                      )}
                      <span className="text-[12px]">{t("trade.addFile")}</span>
                      <input
                        type="file"
                        multiple
                        accept={FILE_ACCEPT}
                        onChange={(e) => {
                          const picked = Array.from(e.target.files ?? []);
                          e.target.value = "";
                          void handleFileUpload(picked);
                        }}
                        className="sr-only"
                      />
                    </label>
                  )}
                  <p className="text-[11px] leading-snug text-slate-600">{t("trade.fileHint")}</p>
                  {fileNotice && (
                    <p role="alert" className="text-[11px] leading-snug text-amber-300/90">
                      {fileNotice}
                    </p>
                  )}
                </div>
              </div>
            </aside>

            {/* COLONNE DROITE — LE TEXTE ET LES CHAMPS */}
            <div className="tv-trade-fields">
              {/* TRADE IMPORTÉ — ce que le broker a exécuté, prérempli et
              corrigeable. Il ne reste au trader que son jugement. */}
              {(trade?.broker || trade?.platform) && (
                <div className="tv-trade-imported mb-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="tv-label text-[var(--tv-highlight)]">
                      {trade.platform
                        ? t("trade.backtestFrom").replace(
                            "{platform}",
                            platformLabel(trade.platform),
                          )
                        : t("trade.importedFrom").replace("{broker}", "Tradovate")}
                    </span>
                    {trade.brokerAccount && (
                      <span className="text-[12px] font-semibold text-slate-300">
                        {trade.brokerAccount}
                      </span>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                      [
                        ["quantity", "trade.execContracts", "1"],
                        ["entryPrice", "trade.execEntry", "0.25"],
                        ["exitPrice", "trade.execExit", "0.25"],
                        ["fees", "trade.execFees", "0.01"],
                      ] as const
                    ).map(([key, label, step]) => (
                      <label key={key} className="block min-w-0">
                        <span className={FORM_LABEL}>{t(label)}</span>
                        <Input
                          aria-label={t(label)}
                          type="number"
                          step={step}
                          inputMode="decimal"
                          value={form[key]}
                          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                          placeholder="—"
                          className="tv-figure"
                        />
                      </label>
                    ))}
                  </div>
                  {trade.reviewPending && (
                    <p className="mt-1.5 text-[11px] leading-snug text-slate-500">
                      {riskDollar > 0 ? t("trade.reviewHint") : t("trade.reviewHintRisk")}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-3">
                {/* 1 — LE TRADE */}
                <FormSection n={1} title={t("trade.secTrade")} done={tradeDone}>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    <div className="block min-w-0">
                      <FormLabel ok={symbolOk}>{req("trade.symbol")}</FormLabel>
                      <SelectPicker
                        variant="field"
                        label={t("trade.symbol")}
                        value={form.symbol.toUpperCase()}
                        options={symbolOptions}
                        onChange={(symbol) => setForm((f) => ({ ...f, symbol }))}
                        placeholder={t("trade.symbolPh")}
                        searchLabel={t("trade.symbolSearch")}
                        icon={
                          form.symbol ? <SymbolLogo symbol={form.symbol} size="xs" /> : undefined
                        }
                        className="tv-figure"
                        custom={{
                          label: (q) => `${t("trade.symbolUse")} ${q.toUpperCase()}`,
                          onPick: (q) => setForm((f) => ({ ...f, symbol: q.toUpperCase() })),
                        }}
                      />
                    </div>
                    <div className="order-last col-span-2 min-w-0 sm:order-none sm:col-span-1">
                      <FormLabel>{t("trade.direction")}</FormLabel>
                      <ChoiceGroup
                        label={t("trade.direction")}
                        className="tv-direction"
                        value={form.direction}
                        options={[
                          {
                            value: "long",
                            label: t("common.long"),
                            icon: <ArrowUpRight className="h-3.5 w-3.5" />,
                            tone: "positive",
                          },
                          {
                            value: "short",
                            label: t("common.short"),
                            icon: <ArrowDownRight className="h-3.5 w-3.5" />,
                            tone: "negative",
                          },
                          {
                            value: "be",
                            label: t("common.be"),
                            icon: <Minus className="h-3.5 w-3.5" />,
                          },
                        ]}
                        onChange={(direction) =>
                          setForm((f) => ({
                            ...f,
                            direction,
                            ...(direction === "be" ? { rMultiple: "0", pnlInput: "" } : {}),
                          }))
                        }
                      />
                    </div>
                    <div className="min-w-0">
                      <FormLabel ok={!!form.date}>{req("trade.date")}</FormLabel>
                      <DateField
                        value={form.date}
                        onChange={(date) => setForm((f) => ({ ...f, date }))}
                        locale={intlLocale(lang)}
                        todayLabel={t("common.today")}
                        aria-label={t("trade.date")}
                      />
                    </div>
                  </div>
                  <TradeNewsLine
                    symbol={form.symbol}
                    date={form.date}
                    entryTime={form.entryTime}
                    exitTime={form.exitTime}
                  />
                </FormSection>

                {/* 2 — RISQUE ET RÉSULTAT */}
                <FormSection n={2} title={t("trade.secResult")} done={resultDone}>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    <div className="min-w-0">
                      <FormLabel ok={riskOk}>{req("trade.riskAmount")}</FormLabel>
                      <div className="flex items-center gap-1.5">
                        <Input
                          aria-label={t("trade.riskAmount")}
                          type="number"
                          step="0.01"
                          inputMode="decimal"
                          value={form.riskAmount}
                          onChange={(e) => setForm((f) => ({ ...f, riskAmount: e.target.value }))}
                          placeholder={form.riskType === "dollar" ? "200" : "1.0"}
                          className="tv-figure min-w-0 flex-1"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              riskType: f.riskType === "dollar" ? "percent" : "dollar",
                            }))
                          }
                          aria-label={t("trade.riskUnit")}
                          title={t("trade.riskUnit")}
                          className="tv-trade-unit tv-figure"
                        >
                          {form.riskType === "dollar" ? currencySymbol() : "%"}
                        </button>
                      </div>
                    </div>
                    <div className="min-w-0">
                      <FormLabel ok={rOk && !rMultipleError}>{req("trade.rrMultiple")}</FormLabel>
                      {pnlLocked ? (
                        <SignedNumberInput
                          aria-label={t("trade.rrMultiple")}
                          value={rDraft ?? (riskDollar > 0 ? derivedR.toFixed(2) : "")}
                          onValueChange={editBrokerR}
                          signToggleLabel={t("trade.toggleSign")}
                          onBlur={() => setRDraft(null)}
                          disabled={!(riskDollar > 0)}
                          placeholder="—"
                          className="tv-figure"
                        />
                      ) : (
                        <SignedNumberInput
                          aria-label={t("trade.rrMultiple")}
                          value={shownR}
                          onValueChange={(value) =>
                            setForm((f) => ({ ...f, rMultiple: value, pnlInput: "" }))
                          }
                          signToggleLabel={t("trade.toggleSign")}
                          disabled={form.direction === "be"}
                          placeholder="2.0"
                          className={cn("tv-figure", rMultipleError && "border-red-500/50")}
                        />
                      )}
                      <p className="mt-1 text-[11px] leading-snug text-slate-500">
                        {rMultipleError ??
                          (pnlLocked ? t("trade.rDerivedHint") : t("trade.rrHintShort"))}
                      </p>
                    </div>
                    <div className="col-span-2 min-w-0 sm:col-span-1">
                      <FormLabel>{pnlLocked ? t(pnlLabelKey) : t("trade.pnl")}</FormLabel>
                      {pnlLocked ? (
                        <SignedNumberInput
                          aria-label={t(pnlLabelKey)}
                          value={form.brokerPnl}
                          onValueChange={(value) => {
                            setRDraft(null);
                            setForm((f) => ({ ...f, brokerPnl: value }));
                          }}
                          signToggleLabel={t("trade.toggleSign")}
                          className="tv-figure tv-trade-pnl-input"
                          data-tone={tone}
                        />
                      ) : (
                        <SignedNumberInput
                          aria-label={t("trade.pnl")}
                          value={shownPnl}
                          onValueChange={(value) => setForm((f) => ({ ...f, pnlInput: value }))}
                          signToggleLabel={t("trade.toggleSign")}
                          disabled={form.direction === "be"}
                          placeholder="400"
                          className="tv-figure tv-trade-pnl-input"
                          data-tone={tone}
                        />
                      )}
                    </div>
                  </div>
                  {form.riskType === "percent" && (
                    <div className="tv-trade-strip">
                      <Wallet className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span className="shrink-0 text-[12px] text-slate-500">
                        {t("trade.accountBalance")}
                      </span>
                      <input
                        aria-label={t("trade.accountBalance")}
                        type="number"
                        value={accountBalance}
                        onChange={(e) => {
                          const value = parseFloat(e.target.value) || 0;
                          setAccountBalance(value);
                          saveAccountBalance(userId, value);
                        }}
                        className="tv-figure min-w-0 flex-1 bg-transparent text-[13px] text-white focus:outline-none"
                      />
                      <span className="tv-figure shrink-0 text-[12px] text-slate-400">
                        = {formatMoney(riskDollar)}
                      </span>
                    </div>
                  )}
                  <Disclosure
                    title={t("trade.positionCalc")}
                    open={showCalc}
                    onChange={setShowCalc}
                  >
                    <div className={CHIP_ROW}>
                      {POINT_VALUES.map((p) => (
                        <Chip
                          key={p.label}
                          selected={pointValue === String(p.value)}
                          onClick={() => setPointValue(String(p.value))}
                        >
                          {p.label} <span className="tv-figure">{p.value}</span>
                        </Chip>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block min-w-0">
                        <span className={FORM_LABEL}>{t("trade.stopPoints")}</span>
                        <Input
                          aria-label={t("trade.stopPoints")}
                          type="number"
                          step="0.25"
                          min="0"
                          value={stopPoints}
                          onChange={(e) => setStopPoints(e.target.value)}
                          placeholder="10"
                          className="tv-figure"
                        />
                      </label>
                      <label className="block min-w-0">
                        <span className={FORM_LABEL}>{t("trade.pointValue")}</span>
                        <Input
                          aria-label={t("trade.pointValue")}
                          type="number"
                          step="0.5"
                          min="0"
                          value={pointValue}
                          onChange={(e) => setPointValue(e.target.value)}
                          className="tv-figure"
                        />
                      </label>
                    </div>
                    <p
                      className={cn(
                        "tv-trade-strip text-[12px]",
                        calcContracts ? "text-[var(--tv-highlight)]" : "text-slate-500",
                      )}
                    >
                      {calcContracts ? (
                        <>
                          <span className="tv-figure">
                            {calcContracts.contracts} {t("trade.contracts")}
                          </span>
                          <span className="ml-auto text-slate-400">
                            {t("trade.effectiveRisk")}:{" "}
                            <span className="tv-figure">
                              {formatMoney(calcContracts.effectiveRisk)}
                            </span>
                          </span>
                        </>
                      ) : (
                        t("trade.calcHint")
                      )}
                    </p>
                  </Disclosure>
                  <Disclosure title={t("trade.prices")} open={pricesOpen} onChange={setShowPrices}>
                    <TradePricesSection
                      symbol={form.symbol}
                      direction={form.direction}
                      values={form}
                      onChange={(key, value) => setForm((f) => ({ ...f, [key]: value }))}
                      planned={form.planned}
                      executionShownAbove={!!trade?.broker}
                      riskDollar={riskDollar}
                      rMultiple={shownR}
                      rLocked={pnlLocked}
                      onUseR={(r) => setForm((f) => ({ ...f, rMultiple: String(r), pnlInput: "" }))}
                      onUseRisk={(risk) =>
                        setForm((f) => ({ ...f, riskAmount: String(risk), riskType: "dollar" }))
                      }
                    />
                  </Disclosure>
                  {/* Les mesures avancées vivent avec le résultat : MAE et MFE
                  mesurent le déroulement du trade, pas la note (D-051). */}
                  <Disclosure
                    title={t("trade.advanced")}
                    open={showAdvanced}
                    onChange={setShowAdvanced}
                  >
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      {(
                        [
                          ["mae", `MAE (${currencySymbol()})`],
                          ["mfe", `MFE (${currencySymbol()})`],
                          ["slippage", `${t("trade.slippage")} (${currencySymbol()})`],
                        ] as const
                      ).map(([key, label]) => (
                        <label key={key} className="block min-w-0">
                          <span className={FORM_LABEL}>{label}</span>
                          <Input
                            aria-label={label}
                            type="number"
                            step="0.01"
                            value={form[key]}
                            onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                            placeholder="—"
                            className="tv-figure"
                          />
                          {key !== "slippage" && (
                            <span className="mt-1 block text-[11px] leading-snug text-slate-500">
                              {t(key === "mae" ? "trade.maeHint" : "trade.mfeHint")}
                            </span>
                          )}
                        </label>
                      ))}
                    </div>
                  </Disclosure>
                </FormSection>

                {/* 3 — HORAIRES ET SETUP */}
                <FormSection
                  n={3}
                  title={t("trade.secTiming")}
                  done={!!form.entryTime && !timeError}
                >
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    <div className="min-w-0">
                      <FormLabel>{t("trade.entryTime")}</FormLabel>
                      <TimeField
                        value={form.entryTime}
                        onChange={(entryTime) => setForm((f) => ({ ...f, entryTime }))}
                        locale={intlLocale(lang)}
                        aria-label={t("trade.entryTime")}
                        doneLabel={t("common.done")}
                      />
                    </div>
                    <div className="min-w-0">
                      <FormLabel>{t("trade.exitTime")}</FormLabel>
                      <TimeField
                        value={form.exitTime}
                        onChange={(exitTime) => setForm((f) => ({ ...f, exitTime }))}
                        locale={intlLocale(lang)}
                        aria-label={t("trade.exitTime")}
                        doneLabel={t("common.done")}
                        className={cn(timeError && "border-red-500/50")}
                      />
                      {timeError && (
                        <p role="alert" className="mt-1 text-[11px] text-red-400">
                          {timeError}
                        </p>
                      )}
                    </div>
                    <div className="col-span-2 min-w-0 sm:col-span-1">
                      <FormLabel>{t("trade.strategy")}</FormLabel>
                      <SelectPicker
                        variant="field"
                        label={t("trade.strategy")}
                        value={form.strategy}
                        onChange={(strategy) => setForm((f) => ({ ...f, strategy }))}
                        searchLabel={t("picker.search")}
                        options={Array.from(new Set([...planSetups, ...STRATEGIES, form.strategy]))
                          .filter(Boolean)
                          .map((value) => ({ value, label: value }))}
                      />
                    </div>
                  </div>
                  {/* Un tap remplit entrée + sortie, puis tout reste ajustable. */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="tv-label mr-0.5 text-slate-500">{t("trade.timePresets")}</span>
                    {[
                      ["09:30", "10:15"],
                      ["10:00", "11:00"],
                      ["15:30", "16:00"],
                      ["16:00", "17:00"],
                    ].map(([a, b]) => {
                      const on = form.entryTime === a && form.exitTime === b;
                      return (
                        <button
                          key={a}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setForm((f) => ({ ...f, entryTime: a, exitTime: b }))}
                          className="tv-trade-preset tv-figure"
                        >
                          {a} → {b}
                        </button>
                      );
                    })}
                  </div>
                </FormSection>

                {/* 4 — QUALITÉ D'EXÉCUTION */}
                <FormSection n={4} title={t("trade.secQuality")}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="min-w-0">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <FormLabel className="mb-0">{t("trade.setupQuality")}</FormLabel>
                        <span className="tv-trade-badge" data-level={form.setupQuality}>
                          {qualityLabels[form.setupQuality - 1]}
                        </span>
                      </div>
                      <div
                        className="flex items-center gap-1.5"
                        role="radiogroup"
                        onKeyDown={radioKeys}
                        aria-label={t("trade.setupQuality")}
                      >
                        {[1, 2, 3, 4, 5].map((n) => {
                          const on = n <= form.setupQuality;
                          return (
                            <button
                              key={n}
                              type="button"
                              role="radio"
                              aria-checked={form.setupQuality === n}
                              aria-label={`${n} / 5`}
                              tabIndex={form.setupQuality === n ? 0 : -1}
                              onClick={() => setForm((f) => ({ ...f, setupQuality: n }))}
                              className="tv-trade-star"
                              data-on={on}
                            >
                              <Star className="h-4 w-4" strokeWidth={on ? 2 : 1.75} />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <FormLabel className="mb-0">{t("trade.confidence")}</FormLabel>
                        <span className="tv-trade-badge" data-conf={confidenceLevel}>
                          {confidenceLevel === "high"
                            ? t("trade.confHigh")
                            : confidenceLevel === "mid"
                              ? t("trade.confMid")
                              : t("trade.confLow")}
                        </span>
                      </div>
                      <div className="tv-trade-strip" data-conf={confidenceLevel}>
                        <input
                          aria-label={t("trade.confidence")}
                          type="range"
                          min="1"
                          max="100"
                          value={form.confidence}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, confidence: Number(e.target.value) }))
                          }
                          className="tv-trade-range min-w-0 flex-1"
                        />
                        <span className="tv-figure w-10 shrink-0 text-right text-[13px] text-white">
                          {form.confidence}%
                        </span>
                      </div>
                    </div>
                  </div>
                  <Disclosure title={t("trade.intent")} open={showIntent} onChange={setShowIntent}>
                    <Field label={t("trade.intentEmotion")}>
                      <div className={CHIP_ROW}>
                        {EMOTIONAL_STATES.map((value) => (
                          <Chip
                            key={value}
                            selected={form.intentEmotion === value}
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                intentEmotion: f.intentEmotion === value ? null : value,
                              }))
                            }
                          >
                            {t(EMOTION_LABELS[value] as never)}
                          </Chip>
                        ))}
                      </div>
                    </Field>
                    <Field label={t("trade.intentReasoning")}>
                      <Textarea
                        aria-label={t("trade.intentReasoning")}
                        value={form.intentReasoning}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, intentReasoning: e.target.value }))
                        }
                        placeholder={t("trade.intentReasoningPh")}
                        rows={2}
                      />
                    </Field>
                    <Field label={t("trade.intentPlan")}>
                      <Textarea
                        aria-label={t("trade.intentPlan")}
                        value={form.intentPlan}
                        onChange={(e) => setForm((f) => ({ ...f, intentPlan: e.target.value }))}
                        placeholder={t("trade.intentPlanPh")}
                        rows={2}
                      />
                    </Field>
                  </Disclosure>
                </FormSection>

                {/* 5 — CONFLUENCES ET ERREURS */}
                <FormSection n={5} title={t("trade.secContext")}>
                  <div>
                    <FormLabel>{t("trade.confluences")}</FormLabel>
                    {userConfluences.length > 0 && (
                      <div className={cn(CHIP_ROW, "mb-2")}>
                        {userConfluences.map((c) => (
                          <RemovableChip
                            key={c}
                            selected={form.confluences.includes(c)}
                            onClick={() => toggleConfluence(c)}
                            onRemove={() => void removeConfluence(c)}
                            removeLabel={t("common.remove")}
                          >
                            {c}
                          </RemovableChip>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-1.5">
                      <Input
                        aria-label={t("trade.confluences")}
                        value={newConfluence}
                        onChange={(e) => setNewConfluence(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addConfluence();
                          }
                        }}
                        placeholder={t("trade.addConfluencePlaceholder")}
                      />
                      <Button
                        type="button"
                        variant="subtle"
                        onClick={addConfluence}
                        aria-label={t("common.add")}
                        className="tv-trade-unit px-0"
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div>
                    <FormLabel>{t("trade.mistakes")}</FormLabel>
                    <div className={CHIP_ROW}>
                      {(showAllMistakes ? MISTAKE_OPTIONS : MISTAKE_OPTIONS.slice(0, 5)).map(
                        (m) => (
                          <Chip
                            key={m}
                            tone="danger"
                            selected={form.mistakes.includes(m)}
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                mistakes: f.mistakes.includes(m)
                                  ? f.mistakes.filter((x) => x !== m)
                                  : [...f.mistakes, m],
                              }))
                            }
                          >
                            {m}
                          </Chip>
                        ),
                      )}
                      <button
                        type="button"
                        onClick={() => setShowAllMistakes((v) => !v)}
                        className="tv-trade-more"
                      >
                        {showAllMistakes ? t("common.showLess") : t("common.showMore")}
                      </button>
                    </div>
                  </div>
                  <Disclosure
                    title={t("trade.reflection")}
                    open={showReflection}
                    onChange={setShowReflection}
                  >
                    <Field label={t("trade.reflectionPlanRespected")}>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(["yes", "partial", "no"] as const).map((p) => (
                          <button
                            key={p}
                            type="button"
                            aria-pressed={form.reflectionPlan === p}
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                reflectionPlan: f.reflectionPlan === p ? null : p,
                              }))
                            }
                            className="tv-trade-plan"
                            data-plan={p}
                          >
                            {p === "yes"
                              ? t("trade.reflectionYes")
                              : p === "partial"
                                ? t("trade.reflectionPartial")
                                : t("trade.reflectionNo")}
                          </button>
                        ))}
                      </div>
                    </Field>
                    <Field label={t("trade.reflectionReason")}>
                      <div className={CHIP_ROW}>
                        {REFLECTION_REASONS.map((r) => (
                          <Chip
                            key={r}
                            tone="warning"
                            selected={form.reflectionReason === r}
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                reflectionReason: f.reflectionReason === r ? null : r,
                              }))
                            }
                          >
                            {t(REASON_LABELS[r] as never)}
                          </Chip>
                        ))}
                      </div>
                    </Field>
                    <Field label={t("trade.reflectionNote")}>
                      <Textarea
                        aria-label={t("trade.reflectionNote")}
                        value={form.reflectionNote}
                        onChange={(e) => setForm((f) => ({ ...f, reflectionNote: e.target.value }))}
                        placeholder={t("trade.reflectionNotePh")}
                        rows={2}
                      />
                    </Field>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <Field label={t("trade.intensity")}>
                        <div className={CHIP_ROW} role="group" aria-label={t("trade.intensity")}>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Chip
                              key={n}
                              selected={form.intensity === n}
                              onClick={() =>
                                setForm((f) => ({ ...f, intensity: f.intensity === n ? null : n }))
                              }
                            >
                              <span className="tv-figure">{n}</span>
                            </Chip>
                          ))}
                        </div>
                      </Field>
                      <Field label={t("trade.reentryUrge")}>
                        <ChoiceGroup<"yes" | "no">
                          label={t("trade.reentryUrge")}
                          value={form.reentryUrge === null ? null : form.reentryUrge ? "yes" : "no"}
                          options={[
                            { value: "no", label: t("chk.no") },
                            { value: "yes", label: t("chk.yes"), tone: "negative" },
                          ]}
                          onChange={(v) =>
                            setForm((f) => {
                              const next = v === "yes";
                              return { ...f, reentryUrge: f.reentryUrge === next ? null : next };
                            })
                          }
                        />
                      </Field>
                    </div>
                  </Disclosure>
                </FormSection>

                {/* 6 — NOTES */}
                <FormSection n={6} title={t("trade.secNotes")}>
                  <div
                    className="tv-trade-stylebar"
                    role="toolbar"
                    aria-label={t("trade.textStyle")}
                  >
                    <span className="tv-label mr-0.5">{t("trade.textStyle")}</span>
                    {(
                      [
                        ["bold", Bold, t("richText.bold")],
                        ["italic", Italic, t("richText.italic")],
                        ["underline", Underline, t("richText.underline")],
                      ] as const
                    ).map(([cmd, Icon, label]) => (
                      <button
                        key={cmd}
                        type="button"
                        aria-label={label}
                        title={label}
                        className="tv-trade-stylebtn"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => notesFormatRef.current?.(cmd)}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </button>
                    ))}
                  </div>
                  <RichTextarea
                    aria-label={t("trade.notes")}
                    value={form.notes}
                    onChange={setNotes}
                    labels={richTextLabels}
                    placeholder={t("trade.notesPlaceholder")}
                    maxLength={MAX_NOTE_LENGTH}
                    formatRef={notesFormatRef}
                  />
                  {form.notes.length > MAX_NOTE_LENGTH * 0.8 && (
                    <p
                      className="tv-figure -mt-1 text-right text-[11px] text-slate-500"
                      aria-live="polite"
                    >
                      {form.notes.length} / {MAX_NOTE_LENGTH}
                    </p>
                  )}
                </FormSection>
              </div>
            </div>
          </div>
        </form>
        <footer className="shrink-0 border-t border-[var(--tv-border)] bg-[var(--tv-plate-1)] px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-2">
            {/* Le récapitulatif de ce qui sera enregistré. */}
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-[12px] text-slate-500">
              {isValid ? (
                <>
                  <SymbolLogo symbol={form.symbol} size="xs" />
                  <span className="tv-figure shrink-0 text-white">{form.symbol.toUpperCase()}</span>
                  {session && (
                    <span className="tv-label hidden shrink-0 rounded px-1.5 py-0.5 text-[var(--tv-highlight)] sm:inline tv-trade-session">
                      {t(`session.${session}` as never)}
                    </span>
                  )}
                  <span className="tv-figure hidden shrink-0 sm:inline">
                    {getDuration(form.entryTime, form.exitTime)}
                  </span>
                  <span
                    className="tv-figure tv-trade-recap-pnl shrink-0 text-[0.875rem]"
                    data-tone={tone}
                  >
                    {form.direction === "be" ? "BE" : formatMoney(calculatedPnl, { signed: true })}
                  </span>
                </>
              ) : (
                // Sur plusieurs lignes plutôt que coupé : c'est la raison pour
                // laquelle le bouton d'à côté est grisé.
                <span className="leading-tight">{t("trade.fillRequired")}</span>
              )}
            </div>
            <Button variant="ghost" type="button" onClick={onClose} className="shrink-0">
              {t("common.cancel")}
            </Button>
            <Button
              variant="entry"
              type="submit"
              form="trade-entry-form"
              disabled={!isValid || uploading}
              className="shrink-0"
            >
              {trade ? t("trade.updateTrade") : t("trade.saveTrade")}
            </Button>
          </div>
        </footer>
      </Modal>
      {lightboxIndex !== null && (
        <Lightbox
          paths={form.screenshots}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onIndexChange={setLightboxIndex}
        />
      )}
    </>
  );
}

/**
 * Les annonces économiques de la journée, sur une ligne discrète : la devise
 * du trade, les annonces fortes (point rouge) et moyennes (point ambre), leur
 * heure, et celles tombées PENDANT la position. Rien si le symbole est inconnu.
 */
function TradeNewsLine({
  symbol,
  date,
  entryTime,
  exitTime,
}: {
  symbol: string;
  date: string;
  entryTime: string;
  exitTime: string;
}) {
  const { t } = useT();
  const input = useMemo(
    () => ({ symbol, date, entryTime, exitTime }),
    [symbol, date, entryTime, exitTime],
  );
  const { news, loading, failed } = useTradeNews(input);
  if (!news.currencies.length || !date || failed) return null;
  const ccy = news.currencies.join("/");
  const shown = news.items.slice(0, 3);
  const more = news.items.length - shown.length;
  return (
    <p
      className="tv-trade-news"
      title={news.items
        .map((i) => `${i.time ?? "—"} ${i.event.currency} ${i.event.title}`)
        .join("\n")}
    >
      <Newspaper className="h-3 w-3 shrink-0" aria-hidden />
      {loading ? (
        <span className="text-slate-600">…</span>
      ) : news.items.length === 0 ? (
        <span>{t("trade.newsNone").replace("{ccy}", ccy)}</span>
      ) : (
        <>
          <span className="shrink-0 text-slate-400">{ccy}</span>
          {shown.map((i) => (
            <span key={i.event.id} className="tv-trade-news-item" data-during={i.duringTrade}>
              <span className="tv-trade-news-dot" data-impact={i.event.impact} aria-hidden />
              <span className="truncate">{i.event.title}</span>
              {i.time && <span className="tv-figure shrink-0">{i.time}</span>}
            </span>
          ))}
          {more > 0 && <span className="tv-figure shrink-0">+{more}</span>}
          {news.items.some((i) => i.duringTrade) && (
            <span className="shrink-0 text-amber-300/90">· {t("trade.newsDuring")}</span>
          )}
          {news.approximate && <span className="shrink-0">· {t("trade.newsApprox")}</span>}
        </>
      )}
    </p>
  );
}
