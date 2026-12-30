import { fill } from "@/shared/plural";
import { useEffect, useMemo, useState } from "react";
import { X, Upload, FileSpreadsheet, Check, Loader2, AlertCircle } from "@/shared/ui/icons";
import { Trade } from "@/app/types";
import { formatPnl } from "@/domain/tradeCalcs";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import { Button, ChoiceGroup, Modal, SelectPicker } from "@/shared/ui";
import { withFrenchFirst } from "@/shared/calendar-date";
import { intlLocale } from "@/app/i18n/locale";
import {
  analyzeTradingViewOrders,
  decodeImportBuffer,
  isTradingViewOrders,
  parseCsvWithRescue,
  suggestedPointValue,
} from "./importRescue";
import {
  FIELDS,
  JOURNAL_REQUIRED,
  detectFormat,
  mapRowsToTrades,
  parseDateTime,
  rejectFile,
  type Field,
  type FileRejection,
} from "./csvImport";
import { withReadableDates, type DateOrder } from "./csvDates";
import {
  METATRADER_MAPPING,
  isHtml,
  readMetaTraderReport,
  withReportPrices,
} from "./metatraderReport";
import {
  decideDateOrder,
  earlierReadings,
  guessJournalMapping,
  readJournalRows,
} from "./csvReading";
import {
  assignImportKeys,
  planCsvImport,
  sha256Hex,
  type EarlierReading,
  type KeyedRow,
} from "@/domain/importKey";
import type { ImportMeta, RawRowRecord } from "@/app/store/imports";

interface ImportCsvModalProps {
  existing: Trade[];
  onClose: () => void;
  /** Rend le nombre de trades réellement écrits, d'échecs et de conflits
   *  mis en quarantaine par la base. */
  onImport: (
    trades: Trade[],
    onProgress?: (done: number, total: number) => void,
    provenance?: { meta: ImportMeta; records: RawRowRecord[] },
  ) => Promise<{
    saved: number;
    failed: number;
    conflicts?: number;
    /** Refus de l'offre gratuite, pas une panne : réessayer n'y changera rien. */
  }>;
}

/** Chaque refus a son message : « il ne s'est rien passé » n'est pas une
 *  réponse acceptable quand l'utilisateur vient de choisir un fichier. */
const ERROR_KEY = {
  tooLarge: "import.errTooLarge",
  notCsv: "import.errNotCsv",
  empty: "import.errEmpty",
  noHeaders: "import.errNoHeaders",
  unreadable: "import.errUnreadable",
  notReport: "import.errNotReport",
} as const;

/** Trades mal datés cités en exemple : assez pour reconnaître, sans noyer. */
const MISREAD_SHOWN = 3;

export default function ImportCsvModal({ existing, onClose, onImport }: ImportCsvModalProps) {
  const { t, lang } = useT();
  const tr = (fr: string, en: string) => (lang === "fr" ? fr : en);
  const [parsed, setParsed] = useState<{
    headers: string[];
    rows: string[][];
    format: string | null;
    /** Rapport MetaTrader : volume et prix sont lus en plus. */
    report?: boolean;
  } | null>(null);
  const [mapping, setMapping] = useState<Partial<Record<Field, number>>>({});
  /** Réponse du trader quand le fichier ne prouve pas l'ordre jour / mois. */
  const [chosenOrder, setChosenOrder] = useState<DateOrder | null>(null);
  /** « Ce sont d'autres trades » : passe outre l'alerte de mauvaise lecture. */
  const [addMisread, setAddMisread] = useState(false);
  const [sourceMode, setSourceMode] = useState<"journal" | "orders" | "manual">("journal");
  const [recovery, setRecovery] = useState<{
    warnings: string[];
    discarded: number;
    fragments: string[];
  } | null>(null);
  const [fragmentIndex, setFragmentIndex] = useState(0);
  const [pointValues, setPointValues] = useState<Record<string, string>>({});
  const [anchorDecision, setAnchorDecision] = useState<Record<string, "exclude" | "keep">>({});
  const [confirmedData, setConfirmedData] = useState(false);
  const [manualTrades, setManualTrades] = useState<Trade[]>([]);
  const [repairedRows, setRepairedRows] = useState<Record<number, Trade>>({});
  const [repairIndex, setRepairIndex] = useState<number | null>(null);
  const [manualForm, setManualForm] = useState({
    date: "",
    symbol: "",
    pnl: "",
    direction: "long",
  });
  const [manualError, setManualError] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<FileRejection | "unreadable" | "notReport" | null>(null);
  /** Étape de confirmation : ce qui SERA écrit, avant d'écrire quoi que ce soit. */
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{
    imported: number;
    duplicates: number;
    probableDuplicates: number;
    misread: number;
    conflicts: number;
    invalid: number;
    failed: number;
  } | null>(null);
  const [fileMeta, setFileMeta] = useState<{ name: string; sha256: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const importing = progress !== null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    // Contrôle AVANT lecture : sans lui, choisir un PDF ou un fichier vide ne
    // produisait rien du tout à l'écran et l'application semblait figée.
    const rejection = rejectFile(file, { reports: true });
    if (rejection) {
      setError(rejection);
      return;
    }
    setReading(true);
    try {
      const decoded = decodeImportBuffer(await file.arrayBuffer(), lang);
      const report = readMetaTraderReport(decoded.text);
      if (!report && isHtml(decoded.text)) {
        setError("notReport");
        return;
      }
      // L'empreinte du fichier porte sur le texte décodé : c'est lui que
      // l'import idempotent compare d'un envoi à l'autre.
      setFileMeta({ name: file.name, sha256: await sha256Hex(decoded.text) });
      const recovered = report
        ? { ...report, warnings: [], discarded: 0, fragments: [] }
        : parseCsvWithRescue(decoded.text, lang);
      const { headers, rows } = recovered;
      const warnings = [...(decoded.warning ? [decoded.warning] : []), ...recovered.warnings];
      setRecovery({ warnings, discarded: recovered.discarded, fragments: recovered.fragments });
      setFragmentIndex(0);
      setManualTrades([]);
      setRepairedRows({});
      setRepairIndex(null);
      setShowManual(false);
      setAnchorDecision({});
      setConfirmedData(false);
      setChosenOrder(null);
      setAddMisread(false);
      if (headers.length === 0 || rows.length === 0) {
        // Même si le fichier est irrécupérable, le parcours de saisie reste ouvert.
        setParsed({ headers: ["Date", "Symbol", "P&L", "Direction"], rows: [], format: "Manual" });
        setMapping({ date: 0, symbol: 1, pnl: 2, direction: 3 });
        setSourceMode("manual");
        setRecovery({
          warnings: [
            ...warnings,
            tr(
              "Le fichier ne contient aucune ligne exploitable. Tu peux encoder tes trades ici.",
              "No usable rows found. You can enter your trades here.",
            ),
          ],
          discarded: recovered.discarded,
          fragments: recovered.fragments,
        });
      } else {
        const orders = isTradingViewOrders(headers);
        setParsed({
          headers,
          rows,
          format:
            report?.platform ?? (orders ? "TradingView Paper Trading" : detectFormat(headers)),
          report: report !== null,
        });
        setMapping(report ? METATRADER_MAPPING : guessJournalMapping(headers));
        setSourceMode(orders ? "orders" : "journal");
        if (orders) {
          const symIndex = headers.findIndex((h) => h.trim().toLowerCase() === "symbol");
          const values: Record<string, string> = {};
          for (const row of rows) {
            const symbol = (row[symIndex] || "").trim().toUpperCase();
            if (symbol && values[symbol] === undefined) {
              values[symbol] = String(suggestedPointValue(symbol) ?? "");
            }
          }
          setPointValues(values);
        }
      }
      setResult(null);
      setConfirming(false);
    } catch (e) {
      console.error("Could not read the CSV file", e);
      setError("unreadable");
      setParsed({ headers: ["Date", "Symbol", "P&L", "Direction"], rows: [], format: "Manual" });
      setMapping({ date: 0, symbol: 1, pnl: 2, direction: 3 });
      setSourceMode("manual");
      setRecovery({
        warnings: [
          tr(
            "Le fichier est illisible. Saisie manuelle disponible ci-dessous.",
            "The file is unreadable. Manual entry is available below.",
          ),
        ],
        discarded: 0,
        fragments: [],
      });
    } finally {
      setReading(false);
    }
  };

  const reset = () => {
    setParsed(null);
    setMapping({});
    setChosenOrder(null);
    setAddMisread(false);
    setError(null);
    setConfirming(false);
    setSourceMode("journal");
    setRecovery(null);
    setFragmentIndex(0);
    setRepairedRows({});
    setManualTrades([]);
    setAnchorDecision({});
    setPointValues({});
    setConfirmedData(false);
    setRepairIndex(null);
    setShowManual(false);
  };

  const orderAnalysis = useMemo(() => {
    if (!parsed || sourceMode !== "orders") return null;
    const values: Record<string, number> = {};
    for (const [symbol, value] of Object.entries(pointValues)) {
      if (value.trim() && Number.isFinite(Number(value)) && Number(value) > 0)
        values[symbol] = Number(value);
    }
    return analyzeTradingViewOrders(
      parsed.headers,
      parsed.rows,
      values,
      lang,
      Object.entries(anchorDecision)
        .filter(([, decision]) => decision === "exclude")
        .map(([symbol]) => symbol),
    );
  }, [parsed, sourceMode, pointValues, anchorDecision, lang]);

  const dates = useMemo(
    () =>
      parsed && sourceMode === "journal"
        ? decideDateOrder(parsed.rows, mapping, chosenOrder)
        : null,
    [parsed, sourceMode, mapping, chosenOrder],
  );
  /** `null` : aucune ligne n'est lue tant que l'ordre des dates n'est pas sûr. */
  const order = dates?.kind === "known" ? dates.order : null;
  const orderPending = dates !== null && order === null;
  const readableRows = useMemo(
    () => (parsed && order ? withReadableDates(parsed.rows, mapping, order) : []),
    [parsed, mapping, order],
  );

  const problems = useMemo(() => {
    return readableRows
      .map((row, index) => (mapRowsToTrades([row], mapping).valid.length ? -1 : index))
      .filter((index) => index >= 0 && repairedRows[index] === undefined);
  }, [readableRows, mapping, repairedRows]);

  /* Les trades lus du fichier gardent leur identifiant et leur ligne source
     (clés d'occurrence, provenance) ; ceux venus de l'assistant - ordres
     TradingView reconstitués, lignes réparées, saisies manuelles - n'ont pas
     de ligne source : leur clé se calcule sur leur contenu. */
  const mappedTrades = useMemo(() => {
    const base =
      parsed && order
        ? readJournalRows(parsed.rows, mapping, order)
        : {
            valid: [] as Trade[],
            invalid: 0,
            sourceIds: [] as (string | null)[],
            sourceRows: [] as string[][],
            rejected: [] as { row: string[]; reason: string }[],
          };
    const extra = [
      ...(sourceMode === "orders" ? (orderAnalysis?.trades ?? []) : []),
      ...Object.values(repairedRows),
      ...manualTrades,
    ];
    return {
      valid: [
        ...(parsed?.report ? withReportPrices(base.valid, base.sourceRows) : base.valid),
        ...extra,
      ],
      invalid:
        sourceMode === "journal" ? Math.max(0, base.invalid - Object.keys(repairedRows).length) : 0,
      sourceIds: [...base.sourceIds, ...extra.map(() => null)],
      sourceRows: [...base.sourceRows, ...extra.map(() => [] as string[])],
      rejected: base.rejected,
    };
  }, [parsed, sourceMode, mapping, order, orderAnalysis, repairedRows, manualTrades]);

  const startManual = (rowIndex: number | null) => {
    setShowManual(true);
    setManualError("");
    setRepairIndex(rowIndex);
    const row = rowIndex === null ? null : readableRows[rowIndex];
    const get = (f: Field) => row?.[mapping[f] ?? -1] ?? "";
    setManualForm({
      date: parseDateTime(get("date"))?.date ?? "",
      symbol: get("symbol"),
      pnl: get("pnl"),
      direction: /short|sell/i.test(get("direction")) ? "short" : "long",
    });
  };
  const saveManual = () => {
    const { date, symbol, pnl, direction } = manualForm;
    const fixed = mapRowsToTrades([[date, symbol, pnl, direction]], {
      date: 0,
      symbol: 1,
      pnl: 2,
      direction: 3,
    }).valid[0];
    if (
      !fixed ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(new Date(date + "T00:00:00").getTime())
    ) {
      setManualError(
        tr("Vérifie la date, le symbole et le P&L.", "Check the date, symbol, and P&L."),
      );
      return;
    }
    fixed.reviewPending = true;
    fixed.notes =
      repairIndex === null
        ? tr("Trade saisi à la main pendant l'import.", "Trade entered by hand during the import.")
        : tr(
            `Ligne ${repairIndex + 2} corrigée à la main pendant l'import, à vérifier dans la source.`,
            `Row ${repairIndex + 2} fixed by hand during the import, check the source.`,
          );
    if (repairIndex === null) setManualTrades((prev) => [...prev, fixed]);
    else setRepairedRows((prev) => ({ ...prev, [repairIndex]: fixed }));
    setManualError("");
    setRepairIndex(null);
    if (sourceMode !== "manual") setShowManual(false);
    setManualForm({ date: "", symbol: "", pnl: "", direction: "long" });
  };

  /** Clés d'occurrence (empreinte asynchrone) : tant qu'elles ne sont pas
   *  calculées, rien ne peut être confirmé. */
  const [keyed, setKeyed] = useState<{
    rows: KeyedRow<Trade>[];
    /** Lectures passées possibles de chaque ligne, alignées sur `rows`. */
    earlier: EarlierReading[][];
  } | null>(null);
  useEffect(() => {
    let live = true;
    setKeyed(null);
    void Promise.all([
      assignImportKeys(mappedTrades.valid, mappedTrades.sourceIds),
      parsed && order ? earlierReadings(parsed.rows, mapping, order) : null,
    ]).then(([rows, earlier]) => {
      if (!live) return;
      setKeyed({ rows, earlier: mappedTrades.sourceRows.map((r) => earlier?.get(r) ?? []) });
    });
    return () => {
      live = false;
    };
  }, [mappedTrades, parsed, mapping, order]);

  /** Ce que l'import fera exactement - calculé AVANT toute écriture, pour que
   *  la confirmation porte sur des chiffres et pas sur une promesse. */
  const { plan, misread, canAddMisread } = useMemo(() => {
    const rows = keyed?.rows ?? [];
    const checked = planCsvImport(rows, existing, keyed?.earlier);
    const unchecked = planCsvImport(rows, existing);
    return {
      plan: addMisread ? unchecked : checked,
      misread: checked.misread,
      canAddMisread: checked.misread.some((m) => !m.sameId),
    };
  }, [keyed, existing, addMisread]);

  /** La ligne brute (en-tête → cellule) d'un trade lu. */
  const rawOf = (row: string[]): Record<string, string> => {
    const out: Record<string, string> = {};
    (parsed?.headers ?? []).forEach((h, i) => (out[h || `col${i + 1}`] = row[i] ?? ""));
    return out;
  };

  /** La preuve de l'import : chaque ligne du fichier, acceptée ou non. */
  const buildRecords = async (): Promise<RawRowRecord[]> => {
    const indexOf = new Map(mappedTrades.valid.map((tr, i) => [tr.id, i]));
    const records: RawRowRecord[] = plan.statuses.map(({ row, status, misread }) => ({
      // Même identifiant, date autrement lue : ce n'est pas le broker qui se
      // contredit. Une clé à part évite une fausse quarantaine en base.
      key: misread ? `misread:${row.key}` : row.key,
      sha256: row.contentSha256,
      status,
      raw: rawOf(mappedTrades.sourceRows[indexOf.get(row.trade.id) ?? -1] ?? []),
      tradeId: status === "accepted" ? row.trade.id : undefined,
      diagnostic: misread ? "stored_with_earlier_date_reading" : undefined,
    }));
    for (const r of mappedTrades.rejected) {
      const raw = rawOf(r.row);
      const sha = await sha256Hex(JSON.stringify(raw));
      records.push({
        key: `rejected:${sha.slice(0, 40)}`,
        sha256: sha,
        status: "rejected",
        raw,
        diagnostic: r.reason,
      });
    }
    return records;
  };

  const doImport = async () => {
    if (plan.fresh.length === 0) return;
    setConfirming(false);
    setProgress({ done: 0, total: plan.fresh.length });
    const fresh = plan.fresh.map((r) => ({ ...r.trade, importKey: r.key }));
    try {
      const provenance = fileMeta
        ? {
            meta: {
              fileName: fileMeta.name,
              fileSha256: fileMeta.sha256,
              rowCount: parsed?.rows.length ?? 0,
            },
            records: await buildRecords(),
          }
        : undefined;
      const { saved, failed, conflicts } = await onImport(
        fresh,
        (done, total) => setProgress({ done, total }),
        provenance,
      );
      setResult({
        imported: saved,
        duplicates: plan.duplicates,
        probableDuplicates: plan.probableDuplicates,
        misread: plan.misread.length,
        conflicts: plan.inFileConflicts + (conflicts ?? 0),
        invalid: mappedTrades.invalid + (recovery?.discarded ?? 0),
        failed,
      });
    } catch (e) {
      console.error("Import failed", e);
      setResult({
        imported: 0,
        duplicates: plan.duplicates,
        probableDuplicates: plan.probableDuplicates,
        misread: plan.misread.length,
        conflicts: plan.inFileConflicts,
        invalid: mappedTrades.invalid + (recovery?.discarded ?? 0),
        failed: plan.fresh.length,
      });
    } finally {
      setProgress(null);
    }
  };

  const anchorsReviewed =
    orderAnalysis?.anchors.every((candidate) => Boolean(anchorDecision[candidate.symbol])) ?? true;
  const canImport =
    keyed !== null &&
    !orderPending &&
    mappedTrades.valid.length > 0 &&
    (sourceMode !== "journal" ||
      JOURNAL_REQUIRED.every((f) => mapping[f] !== undefined) ||
      manualTrades.length > 0) &&
    (sourceMode !== "orders" ||
      ((orderAnalysis?.missingMultipliers.length ?? 0) === 0 && anchorsReviewed && confirmedData));
  /* L'astérisque du formulaire de trade dit « requis ICI » : l'import a sa
     propre liste de champs requis et pose le sien. */
  const formLabel = (key: Parameters<typeof t>[0]) => t(key).replace(/\s*\*$/, "");
  const fieldLabel: Record<Field, string> = {
    date: formLabel("trade.date"),
    symbol: formLabel("trade.symbol"),
    pnl: t("journal.colPnl"),
    direction: formLabel("trade.direction"),
    entryTime: formLabel("trade.entryTime"),
    exitTime: formLabel("trade.exitTime"),
    risk: formLabel("trade.riskAmount"),
    rMultiple: formLabel("trade.rrMultiple"),
    strategy: formLabel("trade.strategy"),
    fees: tr("Frais", "Fees"),
    slippage: formLabel("trade.slippage"),
    tradeId: tr("N° du trade", "Trade ID"),
    notes: formLabel("trade.notes"),
  };
  /** `YYYY-MM-DD` en toutes lettres : le mois écrit ne se confond pas. */
  const longDate = (iso: string) =>
    withFrenchFirst(
      new Intl.DateTimeFormat(intlLocale(lang), { dateStyle: "long", timeZone: "UTC" }).format(
        new Date(`${iso}T00:00:00Z`),
      ),
      lang,
    );
  const misreadDates = misread.filter((m) => m.kind === "date");
  const misreadTimes = misread.length - misreadDates.length;
  const selectClass =
    "w-full bg-white/[0.04] border border-white/[0.08] rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-white/20 cursor-pointer";

  return (
    <Modal
      open
      onClose={onClose}
      className="md:max-w-2xl max-h-[96vh] md:max-h-[90vh] overflow-hidden"
    >
      <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.06]">
        <h2 className="tv-title flex items-center gap-2">
          <Upload className="w-4 h-4 text-white/70" />
          {t("import.title")}
        </h2>
        <button
          onClick={onClose}
          className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="overflow-y-auto max-h-[calc(90vh-70px)] px-6 py-5 space-y-4">
        {importing ? (
          /* Progression réelle : le compteur vient des lots effectivement
             écrits, pas d'une animation décorative. */
          <div className="py-10 text-center">
            <Loader2 className="w-8 h-8 text-white/70 animate-spin mx-auto mb-4" />
            <div className="text-sm font-semibold text-white mb-3">
              {t("import.importing")
                .replace("{done}", String(progress.done))
                .replace("{total}", String(progress.total))}
            </div>
            <div className="h-1.5 w-full max-w-xs mx-auto rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--tv-accent)] transition-[width] duration-300"
                style={{
                  width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%`,
                }}
              />
            </div>
            <p className="tv-row-label mt-3">{t("import.dontClose")}</p>
          </div>
        ) : result ? (
          <div className="text-center py-8">
            <div
              className={cn(
                "w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4",
                result.imported > 0 ? "bg-white/[0.06]" : "bg-red-500/10",
              )}
            >
              {result.imported > 0 ? (
                <Check className="w-7 h-7 text-emerald-400" />
              ) : (
                <AlertCircle className="w-7 h-7 text-red-400" />
              )}
            </div>
            <div className="tv-num text-sm font-bold text-white mb-1">
              {fill(t("count.tradesImported"), { n: result.imported })}
            </div>
            <div className="text-xs text-slate-500">
              {[
                result.duplicates > 0 &&
                  fill(t("import.duplicatesSkipped"), { n: result.duplicates }),
                result.probableDuplicates > 0 &&
                  fill(t("import.probableSkipped"), { n: result.probableDuplicates }),
                result.misread > 0 && fill(t("import.misreadSkipped"), { n: result.misread }),
                result.conflicts > 0 &&
                  fill(t("import.conflictsQuarantined"), { n: result.conflicts }),
                result.invalid > 0 && fill(t("import.invalidSkipped"), { n: result.invalid }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
            {/* Un échec silencieux ferait croire que tout est passé. */}
            {result.failed > 0 && (
              <p className="mt-3 tv-prose text-red-400">
                {fill(t("import.failedRows"), { n: result.failed })}
              </p>
            )}
            <div className="mt-6 flex justify-center">
              <Button onClick={onClose}>{t("common.close")}</Button>
            </div>
          </div>
        ) : !parsed ? (
          <>
            {/* Message d'erreur explicite : avant, un fichier refusé ne
                déclenchait strictement rien. */}
            {error && (
              <div className="flex items-start gap-2.5 rounded-xl bg-red-500/[0.07] border border-red-500/20 px-3.5 py-3">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <p className="tv-prose text-red-300">{t(ERROR_KEY[error])}</p>
              </div>
            )}
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                handleFile(e.dataTransfer.files?.[0]);
              }}
              className={cn(
                "block rounded-2xl border-2 border-dashed p-10 text-center cursor-pointer transition focus-within:border-white/40",
                dragOver
                  ? "border-white/25 bg-white/[0.03]"
                  : "border-white/[0.08] hover:border-white/15 hover:bg-white/[0.02]",
              )}
            >
              {reading ? (
                <Loader2 className="w-10 h-10 text-white/70 animate-spin mx-auto mb-3" />
              ) : (
                <FileSpreadsheet className="w-10 h-10 text-slate-600 mx-auto mb-3" />
              )}
              <div className="text-sm font-semibold text-white mb-1">
                {reading ? t("import.analyzing") : t("import.dropHint")}
              </div>
              <div className="text-[11px] text-slate-500">
                MetaTrader 4 / 5 · NinjaTrader · TradingView · TopStep · TradeVault · CSV
              </div>
              <div className="text-[11px] text-slate-500 mt-1">{t("import.metatraderHint")}</div>
              <input
                type="file"
                accept=".csv,.htm,.html,text/csv,text/plain,text/html"
                onChange={(e) => handleFile(e.target.files?.[0])}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setParsed({
                  headers: ["Date", "Symbol", "P&L", "Direction"],
                  rows: [],
                  format: "Manual",
                });
                setSourceMode("manual");
                setMapping({ date: 0, symbol: 1, pnl: 2, direction: 3 });
                setRecovery(null);
                setManualTrades([]);
                setShowManual(true);
              }}
              className="w-full text-sm rounded-xl border border-white/10 p-3 text-slate-300 hover:bg-white/[0.05]"
            >
              {tr(
                "Je n'ai pas de CSV exploitable - encoder mes trades avec de l'aide",
                "I don't have a usable CSV - guide me through entering my trades",
              )}
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="tv-num text-xs text-slate-400">
                {fill(t("import.rowsDetected"), { n: parsed.rows.length })}
                {parsed.format && (
                  <span className="ml-2 px-2 py-0.5 rounded-lg bg-white/10 text-white/70 text-[10px] font-bold">
                    {parsed.format}
                  </span>
                )}
              </div>
              <button
                onClick={reset}
                className="text-[11px] text-slate-500 hover:text-white transition-colors"
              >
                {t("import.otherFile")}
              </button>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-slate-300 space-y-1">
              <p className="font-semibold text-white">
                {sourceMode === "orders"
                  ? tr("Étape 1 - Reconstruction des exécutions", "Step 1 - Reconstruct fills")
                  : sourceMode === "manual"
                    ? tr(
                        "Saisie accompagnée - un trade à la fois",
                        "Guided entry - one trade at a time",
                      )
                    : tr("Étape 1 - Vérification des colonnes", "Step 1 - Verify columns")}
              </p>
              {recovery?.warnings.map((warning, i) => (
                <p key={i} className="text-amber-300">
                  {warning}
                </p>
              ))}
              {sourceMode === "orders" && (
                <p>
                  {tr(
                    "Les ordres annulés/rejetés ne créent jamais de trade. Seules les positions clôturées et vérifiables sont proposées.",
                    "Cancelled/rejected orders never create trades. Only verifiable closed positions are proposed.",
                  )}
                </p>
              )}
              {sourceMode === "journal" && (
                <p>
                  {tr(
                    "TradeVault importe ce qui est certain et t'aide à corriger le reste avant confirmation.",
                    "TradeVault imports reliable rows and helps you repair the rest before confirmation.",
                  )}
                </p>
              )}
            </div>

            {recovery && recovery.fragments.length > 0 && (
              <div className="rounded-xl border border-amber-500/20 p-3 space-y-2">
                <p className="text-xs font-semibold text-amber-300">
                  {tr("Données abîmées à examiner", "Damaged data to review")} · {fragmentIndex + 1}
                  /{recovery.fragments.length}
                </p>
                <p className="text-[11px] text-slate-400">
                  {tr(
                    "Le contenu brut n'a pas été supprimé. S'il contient un trade, utilise la saisie guidée ; TradeVault ne complète jamais les valeurs illisibles à ta place.",
                    "The raw content was kept. If it contains a trade, use guided entry; TradeVault never invents unreadable values.",
                  )}
                </p>
                <pre className="text-[11px] text-slate-200 whitespace-pre-wrap break-all p-2 rounded-lg bg-white/[0.04] max-h-24 overflow-y-auto">
                  {recovery.fragments[fragmentIndex]?.slice(0, 800)}
                </pre>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFragmentIndex((i) => Math.max(0, i - 1))}
                    disabled={fragmentIndex === 0}
                    className="text-xs rounded-lg border border-white/10 px-2 py-1 text-slate-300 disabled:opacity-40"
                  >
                    {tr("Précédent", "Previous")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFragmentIndex((i) => Math.min(recovery.fragments.length - 1, i + 1))
                    }
                    disabled={fragmentIndex === recovery.fragments.length - 1}
                    className="text-xs rounded-lg border border-white/10 px-2 py-1 text-slate-300 disabled:opacity-40"
                  >
                    {tr("Suivant", "Next")}
                  </button>
                  {sourceMode !== "orders" && (
                    <button
                      type="button"
                      onClick={() => {
                        startManual(null);
                        const candidate =
                          recovery.fragments[fragmentIndex].match(/\b\d{4}-\d{2}-\d{2}\b/);
                        if (candidate) setManualForm((v) => ({ ...v, date: candidate[0] }));
                      }}
                      className="ml-auto text-xs rounded-lg border border-white/10 bg-white/10 px-2 py-1 text-white"
                    >
                      {tr("Saisir ce trade", "Enter this trade")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Column mapping - uniquement pour les exports de TRADES, pas les ordres. */}
            {sourceMode === "journal" && (
              <div>
                <div className="tv-label text-slate-400 mb-2">{t("import.mapColumns")}</div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                  {FIELDS.map((f) => (
                    <div key={f}>
                      <label className="block text-[10px] text-slate-500 mb-1">
                        {fieldLabel[f]}
                        {JOURNAL_REQUIRED.includes(f) && <span className="text-red-400"> *</span>}
                      </label>
                      <SelectPicker
                        variant="field"
                        label={fieldLabel[f]}
                        value={mapping[f] === undefined ? "" : String(mapping[f])}
                        onChange={(v) =>
                          setMapping((m) => ({
                            ...m,
                            [f]: v === "" ? undefined : Number(v),
                          }))
                        }
                        className={selectClass}
                        searchLabel={t("picker.search")}
                        options={[
                          { value: "", label: "-" },
                          ...parsed.headers.map((h, i) => ({
                            value: String(i),
                            label: h || `(col ${i + 1})`,
                          })),
                        ]}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {dates && dates.kind !== "mixed" && dates.example && (
              <div className="rounded-xl border border-white/[0.08] p-3 space-y-2">
                <p className="text-xs font-semibold text-white">{t("import.dateOrderTitle")}</p>
                <p className="text-xs text-slate-400">
                  {fill(t("import.dateOrderHint"), { date: dates.example.raw })}
                </p>
                <ChoiceGroup<DateOrder>
                  label={t("import.dateOrderTitle")}
                  value={chosenOrder}
                  onChange={(v) => {
                    setChosenOrder(v);
                    setAddMisread(false);
                    setConfirming(false);
                  }}
                  options={[
                    {
                      value: "dmy",
                      label: fill(t("import.dayFirst"), { date: longDate(dates.example.dmy) }),
                    },
                    {
                      value: "mdy",
                      label: fill(t("import.monthFirst"), { date: longDate(dates.example.mdy) }),
                    },
                  ]}
                />
              </div>
            )}
            {dates?.kind === "mixed" && (
              <p className="text-xs text-amber-300" role="alert">
                {t("import.dateMixed")}
              </p>
            )}

            {sourceMode === "orders" && orderAnalysis && (
              <div className="space-y-3">
                <div className="text-xs text-slate-400">
                  {[
                    fill(tr("{n} [ordre exécuté~ordres exécutés]", "{n} filled [order|orders]"), {
                      n: orderAnalysis.filled,
                    }),
                    fill(tr("{n} [trade clôturé~trades clôturés]", "{n} closed [trade|trades]"), {
                      n: orderAnalysis.trades.length,
                    }),
                    fill(tr("{n} [ligne ignorée~lignes ignorées]", "{n} [row|rows] skipped"), {
                      n: orderAnalysis.skipped,
                    }),
                  ].join(" · ")}
                </div>
                <div className="rounded-xl border border-white/[0.08] p-3 space-y-3">
                  <p className="text-xs font-semibold text-white">
                    {tr(
                      "Étape 2 - Vérifier la valeur monétaire du point",
                      "Step 2 - Verify each instrument's point value",
                    )}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {tr(
                      "Le P&L = variation de prix × quantité × valeur du point. Les valeurs Futures suggérées doivent être vérifiées ; les CFD et autres instruments ne sont jamais devinés.",
                      "P&L = price change × quantity × point value. Suggested futures values require verification; CFD and other instruments are never guessed.",
                    )}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {Object.keys(pointValues).map((symbol) => (
                      <label key={symbol} className="text-xs text-slate-300 space-y-1">
                        <span className="block truncate" title={symbol}>
                          {symbol}
                        </span>
                        <input
                          type="number"
                          min="0.0000001"
                          step="any"
                          inputMode="decimal"
                          value={pointValues[symbol]}
                          onChange={(e) => {
                            setPointValues((v) => ({
                              ...v,
                              [symbol]: e.target.value,
                            }));
                            setConfirmedData(false);
                          }}
                          placeholder={tr(
                            "Valeur du point en devise du compte",
                            "Point value in account currency",
                          )}
                          className="w-full bg-white/[0.04] border border-white/[0.12] rounded-lg p-2 text-white"
                        />
                      </label>
                    ))}
                  </div>
                  {orderAnalysis.missingMultipliers.length > 0 && (
                    <p className="text-amber-300 text-xs">
                      {tr("À compléter pour calculer : ", "Point value needed for: ")}
                      {orderAnalysis.missingMultipliers.join(", ")}
                    </p>
                  )}
                </div>
                {orderAnalysis.anchors.map((anchor) => (
                  <div
                    key={anchor.symbol}
                    className="rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-3 space-y-2"
                  >
                    <p className="text-xs font-semibold text-white">
                      {tr("Historique possiblement incomplet : ", "Possibly incomplete history: ")}
                      {anchor.symbol}
                    </p>
                    <p className="text-[11px] text-slate-300">
                      {tr(
                        "Les premières exécutions pourraient clôturer une position antérieure absente du CSV. Confirme ce qu'il faut en faire ; aucune opération n'est masquée automatiquement.",
                        "The first fills may close a position opened before this export. Choose explicitly; nothing is hidden automatically.",
                      )}{" "}
                      (
                      {fill(tr("{n} [exécution~exécutions]", "{n} [fill|fills]"), {
                        n: anchor.initialExecutions,
                      })}
                      )
                    </p>
                    <div className="flex gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          setAnchorDecision((v) => ({ ...v, [anchor.symbol]: "exclude" }));
                          setConfirmedData(false);
                        }}
                        className={cn(
                          "rounded-lg border p-2 text-xs",
                          anchorDecision[anchor.symbol] === "exclude"
                            ? "border-white/15 text-white"
                            : "border-white/10 text-slate-300",
                        )}
                      >
                        {tr(
                          "Exclure les exécutions antérieures non appariables",
                          "Exclude unmatched historic fills",
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAnchorDecision((v) => ({ ...v, [anchor.symbol]: "keep" }));
                          setConfirmedData(false);
                        }}
                        className={cn(
                          "rounded-lg border p-2 text-xs",
                          anchorDecision[anchor.symbol] === "keep"
                            ? "border-white/15 text-white"
                            : "border-white/10 text-slate-300",
                        )}
                      >
                        {tr("Conserver l'historique tel quel", "Keep the history as-is")}
                      </button>
                    </div>
                  </div>
                ))}
                {orderAnalysis.warnings.length > 0 && (
                  <div className="space-y-1 text-[11px] text-amber-300" role="status">
                    {orderAnalysis.warnings.map((warning, i) => (
                      <p key={i}>{warning}</p>
                    ))}
                  </div>
                )}
                <label className="flex gap-2 text-xs items-start text-slate-300 border border-white/[0.08] rounded-xl p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={confirmedData}
                    onChange={(e) => setConfirmedData(e.target.checked)}
                  />
                  <span>
                    {tr(
                      "J'ai vérifié les multiplicateurs et compris que le P&L calculé est estimé (brut si frais manquants), que des exécutions peuvent rester non appariées et que les horaires suivent le fuseau exporté.",
                      "I checked point values and understand that computed P&L is an estimate (gross when fees are missing), some fills may remain unmatched, and times follow the source timezone.",
                    )}
                  </span>
                </label>
              </div>
            )}

            {(sourceMode === "manual" || sourceMode === "journal") && (
              <div className="rounded-xl border border-white/[0.08] p-3 space-y-3">
                {sourceMode === "journal" && problems.length > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-amber-300">
                      {tr("Étape 2 - ", "Step 2 - ")}
                      {fill(
                        tr(
                          "{n} [ligne~lignes] à compléter, rien n'est perdu.",
                          "{n} [row needs|rows need] your help, nothing is discarded.",
                        ),
                        { n: problems.length },
                      )}
                    </p>
                    {!showManual && (
                      <button
                        type="button"
                        onClick={() => startManual(problems[0])}
                        className="text-xs rounded-lg bg-white/10 border border-white/10 p-2 text-white"
                      >
                        {tr("Corriger ensemble", "Guide me through repairs")}
                      </button>
                    )}
                  </div>
                )}
                {sourceMode === "manual" && (
                  <p className="text-xs text-slate-300">
                    {tr(
                      "Remplis les trois champs indispensables pour chaque trade. Ajoute-en autant que nécessaire, puis vérifie le récapitulatif.",
                      "Fill in the three required fields for each trade. Add as many as needed, then review the summary.",
                    )}
                  </p>
                )}
                {(sourceMode === "manual" || showManual) && (
                  <div className="space-y-3">
                    {repairIndex !== null && (
                      <div className="text-xs text-slate-400">
                        {tr("Ligne du fichier", "File row")} {repairIndex + 2} ·{" "}
                        {parsed.rows[repairIndex]?.slice(0, 6).join(" | ")}
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[11px] text-slate-400">
                        {tr("Date", "Date")}
                        <input
                          type="date"
                          value={manualForm.date}
                          onChange={(e) => setManualForm((v) => ({ ...v, date: e.target.value }))}
                          className="block w-full mt-1 rounded-lg bg-white/[0.04] border border-white/10 p-2 text-white"
                        />
                      </label>
                      <label className="text-[11px] text-slate-400">
                        {tr("Symbole", "Symbol")}
                        <input
                          value={manualForm.symbol}
                          onChange={(e) => setManualForm((v) => ({ ...v, symbol: e.target.value }))}
                          placeholder="NQ / ES / EURUSD"
                          className="block w-full mt-1 rounded-lg bg-white/[0.04] border border-white/10 p-2 text-white"
                        />
                      </label>
                      <label className="text-[11px] text-slate-400">
                        {tr("P&L réalisé", "Realized P&L")}
                        <input
                          value={manualForm.pnl}
                          onChange={(e) => setManualForm((v) => ({ ...v, pnl: e.target.value }))}
                          placeholder="-125.50"
                          className="block w-full mt-1 rounded-lg bg-white/[0.04] border border-white/10 p-2 text-white"
                        />
                      </label>
                      <label className="text-[11px] text-slate-400">
                        {tr("Sens", "Direction")}
                        <select
                          value={manualForm.direction}
                          onChange={(e) =>
                            setManualForm((v) => ({ ...v, direction: e.target.value }))
                          }
                          className="block w-full mt-1 rounded-lg bg-slate-900 border border-white/10 p-2 text-white"
                        >
                          <option value="long">Long</option>
                          <option value="short">Short</option>
                        </select>
                      </label>
                    </div>
                    {manualError && (
                      <p className="text-xs text-red-400" role="alert">
                        {manualError}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={saveManual}
                        className="rounded-lg tv-accent-fill font-semibold px-3 py-2 text-xs"
                      >
                        {tr("Enregistrer cette ligne", "Save this trade")}
                      </button>
                      {sourceMode === "journal" && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowManual(false);
                            setRepairIndex(null);
                          }}
                          className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300"
                        >
                          {tr("Passer cette ligne", "Skip this row")}
                        </button>
                      )}
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => startManual(null)}
                  className="text-xs text-white hover:text-white"
                >
                  {tr("+ Ajouter un trade manuellement", "+ Add a trade manually")}
                </button>
                {manualTrades.length > 0 && (
                  <p className="text-xs text-slate-400">
                    {fill(
                      tr(
                        "{n} [trade ajouté~trades ajoutés] manuellement",
                        "{n} [trade|trades] entered manually",
                      ),
                      { n: manualTrades.length },
                    )}
                  </p>
                )}
              </div>
            )}

            {/* Preview - rien à montrer tant que l'ordre des dates est inconnu. */}
            <div className={cn(orderPending && "hidden")}>
              <div className="tv-num tv-label text-slate-400 mb-2">
                {[
                  t("import.preview"),
                  fill(t("import.validRows"), { n: mappedTrades.valid.length }),
                  mappedTrades.invalid > 0 &&
                    fill(t("import.invalidSkipped"), { n: mappedTrades.invalid }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              <div className="rounded-xl border border-white/[0.06] overflow-hidden divide-y divide-white/[0.04]">
                {mappedTrades.valid.slice(0, 5).map((tr, i) => (
                  <div key={i} className="flex items-center gap-3 px-3 py-2 text-xs">
                    <span className="text-slate-500 w-20 shrink-0">{tr.date}</span>
                    <span className="font-bold text-white w-16 truncate">{tr.symbol}</span>
                    <span className="tv-label text-slate-500">{tr.direction}</span>
                    {tr.entryTime && (
                      <span className="text-slate-600 text-[10px]">{tr.entryTime}</span>
                    )}
                    <span
                      className={cn(
                        "tv-figure ml-auto",
                        tr.pnl >= 0 ? "text-emerald-400" : "text-red-400",
                      )}
                    >
                      {formatPnl(tr.pnl)}
                    </span>
                  </div>
                ))}
                {mappedTrades.valid.length === 0 && (
                  <div className="px-3 py-6 text-center text-xs text-slate-600">
                    {t("import.noValidRows")}
                  </div>
                )}
              </div>
            </div>

            {/* Le même fichier, importé autrefois avec de mauvaises dates : dit
                AVANT l'import, sinon chaque trade serait doublé en silence. */}
            {misread.length > 0 && (
              <div
                className="rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-3 space-y-2 text-xs"
                role="status"
              >
                {misreadDates.length > 0 && (
                  <>
                    <p className="font-semibold text-amber-300">
                      {fill(t("import.misreadDate"), { n: misreadDates.length })}
                    </p>
                    <ul className="text-slate-300 space-y-1">
                      {misreadDates.slice(0, MISREAD_SHOWN).map(({ row, stored }) => (
                        <li key={row.key}>
                          {fill(t("import.misreadExample"), {
                            trade: `${row.trade.symbol} ${formatPnl(row.trade.pnl)}`,
                            stored: longDate(stored.date),
                            file: longDate(row.trade.date),
                          })}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {misreadTimes > 0 && (
                  <p className="font-semibold text-amber-300">
                    {fill(t("import.misreadTime"), { n: misreadTimes })}
                  </p>
                )}
                {!addMisread && (
                  <p className="text-slate-400">
                    {t(
                      misread.some((m) => m.sameId) ? "import.misreadFixById" : "import.misreadFix",
                    )}
                  </p>
                )}
                {canAddMisread && (
                  <label className="flex gap-2 items-start text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={addMisread}
                      onChange={(e) => {
                        setAddMisread(e.target.checked);
                        setConfirming(false);
                      }}
                    />
                    <span>{t("import.misreadAdd")}</span>
                  </label>
                )}
              </div>
            )}

            {/* Confirmation chiffrée AVANT écriture : l'utilisateur voit
                exactement ce qui sera ajouté et ce qui sera ignoré. */}
            {confirming ? (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                <p className="text-sm font-semibold text-white">{t("import.confirmTitle")}</p>
                <ul className="text-xs text-slate-400 space-y-1">
                  <li className="font-semibold text-white">
                    {fill(t("import.willAdd"), { n: plan.fresh.length })}
                  </li>
                  {[
                    plan.duplicates > 0 &&
                      fill(t("import.duplicatesSkipped"), { n: plan.duplicates }),
                    plan.probableDuplicates > 0 &&
                      fill(t("import.probableSkipped"), { n: plan.probableDuplicates }),
                    plan.misread.length > 0 &&
                      fill(t("import.misreadSkipped"), { n: plan.misread.length }),
                    plan.inFileConflicts > 0 &&
                      fill(t("import.conflictsQuarantined"), { n: plan.inFileConflicts }),
                    mappedTrades.invalid > 0 &&
                      fill(t("import.invalidSkipped"), { n: mappedTrades.invalid }),
                  ].map((line) => line && <li key={line}>{line}</li>)}
                </ul>
                <p className="tv-row-label">{t("import.confirmSafe")}</p>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setConfirming(false)} className="flex-1">
                    {t("common.cancel")}
                  </Button>
                  <Button onClick={doImport} disabled={plan.fresh.length === 0} className="flex-1">
                    <Upload className="w-4 h-4" />
                    {t("import.confirmBtn")}
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                onClick={() => setConfirming(true)}
                disabled={!canImport}
                className={cn(
                  "w-full py-3 rounded-xl text-sm font-bold transition flex items-center justify-center gap-2",
                  canImport ? "tv-accent-fill" : "bg-slate-800 text-slate-500 cursor-not-allowed",
                )}
              >
                <Upload className="w-4 h-4" />
                {t("import.importBtn")}
                {!orderPending && ` (${mappedTrades.valid.length})`}
              </Button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
