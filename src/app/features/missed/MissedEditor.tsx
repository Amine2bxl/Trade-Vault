import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, Loader2, Save, Target, X } from "@/shared/ui/icons";
import { useAuth } from "@/app/contexts/AuthContext";
import { MissedOpportunity } from "@/app/types";
import { uploadMissedScreenshot, deleteScreenshot } from "@/app/store";
import { useScreenshotUrls } from "@/app/hooks/useScreenshotUrls";
import { ScreenshotImage } from "@/app/components/ScreenshotImage";
import { compressImageToFile } from "@/app/utils/image";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import type { TKey } from "@/app/i18n/translations";
import { useToast } from "@/app/contexts/ToastContext";
import Lightbox from "@/app/components/Lightbox";
import {
  Button,
  Modal,
  Textarea,
  Input,
  DateField,
  FormSection,
  FormLabel,
  Chip,
  CHIP_ROW,
  ChoiceGroup,
} from "@/shared/ui";
import { intlLocale } from "@/app/i18n/locale";
import { useDraftAutosave } from "@/app/hooks/useDraftAutosave";
import { nsKey, readJSON, removeKey } from "@/app/utils/persistence";
import {
  hypotheticalR,
  MISSED_CLASSES,
  MISSED_OUTCOMES,
  MISSED_REASONS,
  suggestedClass,
  type MissedClass,
} from "@/domain/missedSetup";
import { priceOrNull } from "@/domain/executionPlan";

export const REASON_KEYS: Record<(typeof MISSED_REASONS)[number], TKey> = {
  hesitation: "missed.reason.hesitation",
  fear: "missed.reason.fear",
  not_recognized: "missed.reason.notRecognized",
  no_confirmation: "missed.reason.noConfirmation",
  outside_window: "missed.reason.outsideWindow",
  risk_constraint: "missed.reason.riskConstraint",
  daily_limit: "missed.reason.dailyLimit",
  deliberate: "missed.reason.deliberate",
};
export const CLASS_KEYS: Record<MissedClass, TKey> = {
  valid: "missed.class.valid",
  hesitation: "missed.class.hesitation",
  skipped: "missed.class.skipped",
  invalid: "missed.class.invalid",
};
export const OUTCOME_KEYS: Record<(typeof MISSED_OUTCOMES)[number], TKey> = {
  target: "missed.outcome.target",
  stop: "missed.outcome.stop",
  unknown: "missed.outcome.unknown",
};

export function ScreenshotsView({
  paths,
  onRemove,
  onReorder,
  size = "sm",
}: {
  paths: string[];
  onRemove?: (p: string) => void;
  /** Fourni = les captures deviennent réordonnables (glisser-déposer + flèches). */
  onReorder?: (from: number, to: number) => void;
  size?: "sm" | "lg";
}) {
  const { t } = useT();
  // Batched + cached signed-URL resolution shared with the trade modals.
  const urls = useScreenshotUrls(paths);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const dragIndex = useRef<number | null>(null);

  return (
    <>
      <div
        className={cn(
          "grid gap-2",
          size === "lg" ? "grid-cols-2 sm:grid-cols-3 gap-3" : "grid-cols-3",
        )}
      >
        {paths.map((p, i) => (
          <div
            key={p}
            draggable={!!onReorder}
            onDragStart={() => {
              dragIndex.current = i;
            }}
            onDragOver={(e) => {
              if (onReorder) e.preventDefault();
            }}
            onDrop={(e) => {
              if (!onReorder) return;
              e.preventDefault();
              if (dragIndex.current !== null) onReorder(dragIndex.current, i);
              dragIndex.current = null;
            }}
            onDragEnd={() => {
              dragIndex.current = null;
            }}
            className={cn(
              "relative group aspect-video overflow-hidden bg-white/[0.04] border border-white/[0.08] hover:border-cyan-500/30 transition",
              onReorder && "cursor-grab active:cursor-grabbing",
              size === "lg" ? "rounded-2xl shadow-lg shadow-black/20" : "rounded-xl",
            )}
          >
            <button
              type="button"
              onClick={() => setLightboxIndex(i)}
              className="block w-full h-full"
            >
              <ScreenshotImage
                path={p}
                url={urls[p] ?? ""}
                alt=""
                boxClassName="w-full h-full"
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                <span
                  className={cn(
                    "opacity-0 group-hover:opacity-100 transition-opacity text-white font-semibold bg-black/60 rounded-md",
                    size === "lg" ? "text-xs px-2.5 py-1" : "text-[10px] px-1.5 py-0.5",
                  )}
                >
                  {t("common.view")}
                </span>
              </div>
              {size === "lg" && (
                <span className="tv-num absolute bottom-1.5 right-1.5 text-[10px] font-bold text-white/80 bg-black/60 px-1.5 py-0.5 rounded-md">
                  {i + 1}/{paths.length}
                </span>
              )}
            </button>
            {onReorder && paths.length > 1 && (
              <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                <button
                  type="button"
                  disabled={i === 0}
                  onClick={() => onReorder(i, i - 1)}
                  aria-label={t("trade.moveScreenshotLeft")}
                  className="flex-1 py-1 grid place-items-center text-white disabled:opacity-25"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={i === paths.length - 1}
                  onClick={() => onReorder(i, i + 1)}
                  aria-label={t("trade.moveScreenshotRight")}
                  className="flex-1 py-1 grid place-items-center text-white disabled:opacity-25"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(p)}
                className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/70 hover:bg-red-500/80 text-white flex items-center justify-center backdrop-blur"
                aria-label={t("common.remove")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
      {lightboxIndex !== null && (
        <Lightbox
          paths={paths}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onIndexChange={setLightboxIndex}
        />
      )}
    </>
  );
}

export function MissedEditor({
  value,
  onClose,
  onSave,
}: {
  value: MissedOpportunity;
  onClose: () => void;
  onSave: (m: MissedOpportunity) => void | Promise<boolean | void>;
}) {
  const { user } = useAuth();
  const { t, lang } = useT();
  const { toast } = useToast();
  // Même filet que la popup de trade : ce qui est écrit ici survit à un clic
  // à côté, à une coupure ou à un onglet fermé.
  const draftKey = nsKey(user?.id, `draft.missed.${value.id}`);
  const [m, setM] = useState<MissedOpportunity>(() => {
    const pending = readJSON<Partial<MissedOpportunity> | null>(draftKey, null);
    return pending ? { ...value, ...pending, screenshots: value.screenshots ?? [] } : value;
  });
  const savedRef = useRef(false);
  const initial = useRef<string | null>(null);
  const body = useMemo(() => {
    const { screenshots: _omit, ...rest } = m;
    void _omit;
    return JSON.stringify(rest);
  }, [m]);
  if (initial.current === null) initial.current = body;
  const dirty = body !== initial.current;

  useDraftAutosave(draftKey, m, {
    dirty,
    omit: ["screenshots"],
    guard: () => !savedRef.current,
  });

  const reorderShots = useCallback((from: number, to: number) => {
    setM((prev) => {
      const shots = [...(prev.screenshots ?? [])];
      if (to < 0 || to >= shots.length || from === to) return prev;
      const [moved] = shots.splice(from, 1);
      shots.splice(to, 0, moved);
      return { ...prev, screenshots: shots };
    });
  }, []);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof MissedOpportunity>(k: K, v: MissedOpportunity[K]) =>
    setM((p) => ({ ...p, [k]: v }));

  const handleFiles = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || !user) return;
      const current = m.screenshots ?? [];
      const slots = 3 - current.length;
      if (slots <= 0) {
        toast(t("missed.maxImages"), "info");
        return;
      }
      const picks = Array.from(files)
        .filter((f) => f.type.startsWith("image/"))
        .slice(0, slots);
      if (picks.length === 0) return;
      setUploading(true);
      try {
        const uploaded: string[] = [];
        for (const f of picks) {
          // Compress client-side first: high-DPI PNGs routinely exceed the 8 MB
          // storage limit and would fail. JPEG output stays well under it.
          const compressed = await compressImageToFile(f);
          const path = await uploadMissedScreenshot(user.id, compressed);
          uploaded.push(path);
        }
        setM((prev) => ({ ...prev, screenshots: [...(prev.screenshots ?? []), ...uploaded] }));
      } catch (e) {
        console.error(e);
        toast(t("missed.uploadFailed"), "error");
      } finally {
        setUploading(false);
        if (fileRef.current) fileRef.current.value = "";
      }
    },
    [user, m.screenshots, t, toast],
  );

  const removeShot = useCallback((path: string) => {
    setM((prev) => ({ ...prev, screenshots: (prev.screenshots ?? []).filter((p) => p !== path) }));
    deleteScreenshot(path).catch(() => {});
  }, []);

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
      handleFiles(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [handleFiles]);

  /* Les mêmes repères que la saisie d'un trade : sections numérotées qui se
     cochent, pastilles de couleur reprises de la fiche (rouge « pourquoi »,
     ambre « ce qui s'est passé », menthe « leçon », vert « la prochaine
     fois »), chiffres dans la police du calendrier. */
  // Le R se CALCULE dès que les niveaux et l'issue sont connus ; sinon le
  // trader peut le déclarer. Ce qui part en base est le R qui compte.
  const levels = {
    direction: m.direction ?? null,
    entry: m.entryPrice ?? null,
    stop: m.stopPrice ?? null,
    target: m.targetPrice ?? null,
  };
  const computedR = hypotheticalR(levels, m.outcome ?? null);
  const counts = m.classification !== "skipped" && m.classification !== "invalid";
  const r = counts ? (computedR ?? (Number(m.estimatedR) || 0)) : 0;
  const tone = r > 0 ? "up" : r < 0 ? "down" : "flat";
  const setupDone = m.symbol.trim() !== "" && !!m.date;
  const storyDone = !!m.reasonCode || m.reasonNotTaken.trim() !== "";
  // La classe suit la raison tant que le trader ne l'a pas choisie lui-même.
  const [classTouched, setClassTouched] = useState(() => !!value.classification);
  const priceInput = (key: "entryPrice" | "stopPrice" | "targetPrice", label: TKey) => (
    <label className="block min-w-0">
      <FormLabel>{t(label)}</FormLabel>
      <Input
        type="number"
        step="any"
        min="0"
        inputMode="decimal"
        value={m[key] ?? ""}
        onChange={(e) => set(key, priceOrNull(e.target.value))}
        placeholder="—"
        className="tv-figure"
      />
    </label>
  );
  const lessonDone = m.lessonLearned.trim() !== "" && m.nextTimePlan.trim() !== "";
  const shots = m.screenshots ?? [];

  return (
    <Modal
      open
      onClose={onClose}
      // Une saisie en cours ne se referme pas sur un clic à côté.
      closeOnBackdrop={!dirty}
      className="tv-trade-modal tv-compact-form relative flex max-h-[min(92dvh,760px)] flex-col overflow-hidden md:max-w-2xl"
      labelledBy="missed-editor-title"
    >
      <div className="tv-trade-stripe" data-tone={tone} aria-hidden />
      <header className="flex shrink-0 items-center gap-2.5 border-b border-[var(--tv-border)] px-4 py-2.5 sm:px-5">
        <span className="tv-trade-pill tv-missed-pill">
          <Target className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="missed-editor-title" className="tv-title leading-tight">
            {t("missed.modalTitle")}
          </h2>
          <p className="tv-row-label truncate">
            {m.symbol ? `${m.symbol} · ` : ""}
            {t("missed.editorHint")}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="tv-trade-form min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3 sm:px-5">
        {/* 1 — LE SETUP */}
        <FormSection n={1} title={t("missed.secSetup")} done={setupDone}>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div className="col-span-2 min-w-0 sm:col-span-1">
              <FormLabel ok={!!m.date}>{t("missed.field.date")}</FormLabel>
              <DateField
                value={m.date}
                onChange={(v) => set("date", v)}
                locale={intlLocale(lang)}
                todayLabel={t("common.today")}
                aria-label={t("missed.field.date")}
              />
            </div>
            <label className="block min-w-0">
              <FormLabel ok={m.symbol.trim() !== ""}>{t("missed.field.symbol")}</FormLabel>
              <Input
                value={m.symbol}
                onChange={(e) => set("symbol", e.target.value.toUpperCase())}
                placeholder="ES"
                className="tv-figure"
              />
            </label>
            <div className="min-w-0">
              <FormLabel>{t("missed.field.direction")}</FormLabel>
              <ChoiceGroup<"long" | "short">
                label={t("missed.field.direction")}
                value={m.direction ?? null}
                options={[
                  { value: "long", label: t("common.long") },
                  { value: "short", label: t("common.short") },
                ]}
                onChange={(v) => set("direction", m.direction === v ? null : v)}
              />
            </div>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-2.5">
            {priceInput("entryPrice", "missed.field.entry")}
            {priceInput("stopPrice", "missed.field.stop")}
            {priceInput("targetPrice", "missed.field.target")}
          </div>
        </FormSection>

        {/* POURQUOI PAS PRIS — en un geste, puis ce que ça vaut */}
        <FormSection n={2} title={t("missed.secWhy")} done={storyDone}>
          <div className={CHIP_ROW}>
            {MISSED_REASONS.map((reason) => (
              <Chip
                key={reason}
                selected={m.reasonCode === reason}
                onClick={() =>
                  setM((p) => {
                    const next = p.reasonCode === reason ? null : reason;
                    return {
                      ...p,
                      reasonCode: next,
                      classification:
                        classTouched || !next ? p.classification : suggestedClass(next),
                    };
                  })
                }
              >
                {t(REASON_KEYS[reason])}
              </Chip>
            ))}
          </div>
          <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
            <div className="min-w-0">
              <FormLabel>{t("missed.field.class")}</FormLabel>
              <ChoiceGroup<MissedClass>
                label={t("missed.field.class")}
                value={m.classification ?? null}
                options={MISSED_CLASSES.map((c) => ({ value: c, label: t(CLASS_KEYS[c]) }))}
                onChange={(c) => {
                  setClassTouched(true);
                  set("classification", c);
                }}
              />
            </div>
            <div className="min-w-0">
              <FormLabel>{t("missed.field.outcome")}</FormLabel>
              <ChoiceGroup<(typeof MISSED_OUTCOMES)[number]>
                label={t("missed.field.outcome")}
                value={m.outcome ?? null}
                options={MISSED_OUTCOMES.map((o) => ({ value: o, label: t(OUTCOME_KEYS[o]) }))}
                onChange={(o) => set("outcome", o)}
              />
            </div>
          </div>
          <div className="tv-trade-strip mt-2.5 flex-wrap gap-x-3 text-[12px] text-slate-400">
            {!counts ? (
              <span>{t("missed.notCounted")}</span>
            ) : computedR !== null ? (
              <span>
                {t("missed.computedR")}{" "}
                <span className="tv-figure text-slate-100">
                  {computedR > 0 ? "+" : ""}
                  {computedR.toFixed(2)}R
                </span>
              </span>
            ) : (
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <span className="shrink-0">{t("missed.field.estR")}</span>
                <Input
                  type="number"
                  step="0.1"
                  inputMode="decimal"
                  value={String(m.estimatedR)}
                  onChange={(e) => set("estimatedR", Number(e.target.value) || 0)}
                  className="tv-figure tv-trade-pnl-input max-w-[8rem]"
                  data-tone={tone}
                />
              </label>
            )}
          </div>
        </FormSection>

        {/* 3 — CE QUI S'EST PASSÉ */}
        <FormSection
          n={3}
          title={t("missed.secStory")}
          done={m.reasonNotTaken.trim() !== "" || m.whatHappened.trim() !== ""}
        >
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block min-w-0">
              <FormLabel dot="var(--tv-chart-red)">{t("missed.field.why")}</FormLabel>
              <Textarea
                value={m.reasonNotTaken}
                onChange={(e) => set("reasonNotTaken", e.target.value)}
                placeholder={t("missed.field.whyPh")}
                rows={2}
              />
            </label>
            <label className="block min-w-0">
              <FormLabel dot="var(--tv-warning)">{t("missed.field.what")}</FormLabel>
              <Textarea
                value={m.whatHappened}
                onChange={(e) => set("whatHappened", e.target.value)}
                placeholder={t("missed.field.whatPh")}
                rows={2}
              />
            </label>
          </div>
        </FormSection>

        {/* 4 — LA LEÇON */}
        <FormSection n={4} title={t("missed.secLesson")} done={lessonDone}>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block min-w-0">
              <FormLabel dot="var(--tv-highlight)">{t("missed.field.lesson")}</FormLabel>
              <Textarea
                value={m.lessonLearned}
                onChange={(e) => set("lessonLearned", e.target.value)}
                placeholder={t("missed.field.lessonPh")}
                rows={2}
              />
            </label>
            <label className="block min-w-0">
              <FormLabel dot="var(--tv-chart-green)">{t("missed.field.next")}</FormLabel>
              <Textarea
                value={m.nextTimePlan}
                onChange={(e) => set("nextTimePlan", e.target.value)}
                placeholder={t("missed.field.nextPh")}
                rows={2}
              />
            </label>
          </div>
        </FormSection>

        {/* 5 — CAPTURES */}
        <FormSection n={5} title={t("missed.field.screenshots")} done={shots.length > 0}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="tv-figure text-[11px] text-slate-500">{shots.length}/3</span>
            <span className="text-[11px] text-slate-500">
              {t("missed.field.screenshotsHint")}
              <span className="hidden sm:inline"> · {t("common.pasteHint")}</span>
            </span>
          </div>
          {shots.length > 0 && (
            <ScreenshotsView paths={shots} onRemove={removeShot} onReorder={reorderShots} />
          )}
          {shots.length < 3 && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="tv-trade-drop h-11 w-full flex-row gap-2 text-[12px] disabled:opacity-50"
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> {t("missed.uploading")}
                  </>
                ) : (
                  <>
                    <ImagePlus className="h-4 w-4" /> {t("missed.addImage")}
                  </>
                )}
              </button>
            </>
          )}
        </FormSection>
      </div>
      <footer className="flex shrink-0 items-center gap-2 border-t border-[var(--tv-border)] bg-[var(--tv-plate-1)] px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-[12px] text-slate-500">
          {m.symbol ? (
            <>
              <span className="tv-figure shrink-0 text-white">{m.symbol}</span>
              <span
                className="tv-figure tv-trade-recap-pnl shrink-0 text-[0.875rem]"
                data-tone={tone}
              >
                {r > 0 ? "+" : ""}
                {r.toFixed(1)}R
              </span>
            </>
          ) : (
            <span className="truncate">{t("missed.fillRequired")}</span>
          )}
        </div>
        <Button variant="ghost" onClick={onClose} className="shrink-0">
          {t("common.cancel")}
        </Button>
        <Button
          variant="entry"
          onClick={() => {
            // Enregistré : le brouillon a fait son office.
            savedRef.current = true;
            removeKey(draftKey);
            // Ce qui part en base est le R qui COMPTE : 0 pour un setup écarté
            // ou invalide, le R calculé quand les niveaux et l'issue le permettent.
            const saved = { ...m, estimatedR: r };
            void Promise.resolve(onSave(saved));
          }}
          disabled={uploading || !setupDone}
          className="shrink-0"
        >
          <Save className="h-4 w-4" /> {t("common.save")}
        </Button>
      </footer>
    </Modal>
  );
}
