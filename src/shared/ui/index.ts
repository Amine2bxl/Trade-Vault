/**
 * `shared/ui` — the centralized TradeVault design system.
 *
 * One home for the visual primitives: Typography, Button, form controls, Card,
 * Table, Modal and Badge. Every primitive wraps the styles/tokens the product
 * already uses, so adopting them is drop-in and regression-free.
 *
 * PAS de graphiques ici. `Chart.tsx` réexportait recharts depuis ce baril :
 * comme presque tous les écrans importent `@/shared/ui`, recharts (370 Ko)
 * entrait par un import STATIQUE dans le chunk principal — y compris pour un
 * utilisateur qui n'ouvre jamais une page de graphiques. Les pages qui en ont
 * besoin importent recharts directement, dans leur propre chunk différé.
 *
 * Rule: `shared/ui` never imports from `app/` — these are leaf primitives, so
 * the dependency direction (app → shared) is preserved. Import them as:
 *
 *   import { Button, Card, Modal } from "@/shared/ui";
 */

export { cn } from "./cn";
export { TraceRing } from "./TraceRing";

// Design tokens — the centralized landing theme (typography, color, surface,
// motion). The single reference every primitive and future screen builds on.
export {
  tokens,
  font,
  color,
  accentVar,
  surface,
  radius,
  motion,
  density,
  type,
  // Semantic layer — the seven levels of depth, plus the text/border/elevation,
  // duration, z-index and interaction contracts derived from them.
  level,
  text,
  border,
  elevation,
  duration,
  zIndex,
  behavior,
} from "./tokens";

export { Display, Heading, Text, Label } from "./Typography";

export { Button } from "./Button";
export type { ButtonProps, ButtonVariant, ButtonSize } from "./Button";
export { LiquidCta } from "./LiquidCta";
export type { LiquidCtaProps } from "./LiquidCta";
export { ActionButton } from "./ActionButton";
export type { ActionButtonProps } from "./ActionButton";

export { Input, Textarea, Select, Field, FIELD_BASE } from "./Input";
export type { TextareaProps } from "./Input";
export { SignedNumberInput } from "./SignedNumberInput";

export { Card, CardHeader, CardTitle, CardBody } from "./Card";
export type { CardVariant, CardPad } from "./Card";

export { PageContainer } from "./PageContainer";

export { Table, THead, TBody, TR, TH, TD, TableScroll } from "./Table";

export { Modal } from "./Modal";
export type { ModalSize } from "./Modal";

export { Badge } from "./Badge";
export type { BadgeVariant } from "./Badge";

export { Chip, RemovableChip, CHIP_BASE, CHIP_ROW } from "./Chip";
export type { ChipTone } from "./Chip";

export { PageHeader, SectionHeader } from "./PageHeader";
export { Kpi, KpiGrid } from "./Kpi";
export type { KpiProps, KpiTone } from "./Kpi";
export { SubNav, PageToolbar } from "./SubNav";
export type { SubNavItem } from "./SubNav";
export { Sheet } from "./Sheet";
export { InfoTip } from "./InfoTip";
export { EmptyState } from "./EmptyState";
export { Metric } from "./Metric";
export { RollingFigure } from "./RollingFigure";
export type { MetricProps } from "./Metric";
export { StreakCard } from "./StreakCard";
export type { StreakCardProps } from "./StreakCard";
export { StreakCalendar } from "./StreakCalendar";
export type { StreakPeriod } from "./StreakCalendar";
export { BrandWord } from "./Brand";
export { JarvisMark } from "./JarvisMark";
export { JarvisOrb } from "./JarvisOrb";
export { CursorOrb } from "./CursorOrb";
export { CursorLayer, Cursor3D, CursorGlow } from "./CursorLayer";
export {
  CURSOR_STYLES,
  DEFAULT_CURSOR_STYLE,
  readCursorStyle,
  writeCursorStyle,
  type CursorStyle,
} from "./cursorPref";
export type { JarvisOrbState } from "./JarvisOrb";
export { DateField } from "./DateField";
export type { DateFieldProps } from "./DateField";
export { TimeField } from "./TimeField";
export type { TimeFieldProps } from "./TimeField";
export { usePopPlacement } from "./usePopPlacement";
export { SelectPicker, MultiPicker, RangePicker, summarizeSelection, rangeBounds } from "./Picker";
export { ColorPicker } from "./ColorPicker";
export type { ColorFamily, ColorPickerLabels } from "./ColorPicker";
export type {
  PickerOption,
  SelectPickerProps,
  MultiPickerProps,
  RangePickerProps,
  RangeValue,
} from "./Picker";
export { SelectionPanel } from "./SelectionPanel";
export { ChoiceGroup, Disclosure } from "./FormControls";
export { FormSection, FormLabel, FORM_LABEL } from "./FormSection";
export {
  SettingsGroup,
  SettingsRow,
  SettingsAction,
  SettingsHero,
  SettingsFact,
  Toggle,
} from "./SettingsList";
export { selection } from "./selection";

export { PageControls } from "./PageControls";
export { ScrollArea } from "./ScrollArea";
export { FilterControls, FilterSection } from "./FilterControls";
export { RichTextarea, RichTextView } from "./RichText";
export type { RichTextareaProps, RichTextLabels } from "./RichText";
