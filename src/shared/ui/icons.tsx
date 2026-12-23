/* eslint-disable react-refresh/only-export-components -- Catalogue de pictogrammes partagé. */
import { forwardRef } from "react";
import * as P from "@phosphor-icons/react";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import type { PhosphorWeightKept } from "./phosphorWeights";
import {
  TvAnalytics,
  TvCalculator,
  TvCandles,
  TvChecklist,
  TvDashboard,
  TvJarvis,
  TvJournal,
  TvMonteCarlo,
  TvNews,
  TvPlaybook,
  TvSeasonality,
  type IconProps,
} from "./tradeGlyphs";

/**
 * LE POINT D'ENTRÉE UNIQUE DES ICÔNES.
 *
 * Lucide, l'icône par défaut de toutes les interfaces générées, faisait
 * « gabarit » (décision du propriétaire, 2026-12-12). Les écrans métier ont
 * désormais leur dessin (`tradeGlyphs.tsx`) ; le reste vient de Phosphor, en
 * graisse « regular » (trait 1,5 sur 24, plus fin que Lucide).
 *
 * Les NOMS d'export restent ceux qu'utilisent les ~100 fichiers de l'app : on
 * change le dessin sans toucher un point d'appel. Un nom est une fonction
 * (« Trash2 » = supprimer), pas une marque.
 *
 * Contrat repris de Lucide : 24 px par défaut, `aria-hidden` sauf si l'icône
 * porte un nom accessible. Une classe `fill-*` (étoile pleine, favori) bascule
 * sur la variante pleine de Phosphor : ses contours sont des formes pleines,
 * une couleur de remplissage seule ne les remplirait pas.
 */

export type IconComponent = ReturnType<typeof adapt>;
export * from "./tradeGlyphs";

const FILLED = /(^|\s)fill-(?!none\b)/;

function adapt(Icon: PhosphorIcon, name: string) {
  const Adapted = forwardRef<SVGSVGElement, IconProps>(function Adapted(
    { size = 24, strokeWidth: _stroke, absoluteStrokeWidth: _absolute, className, ...rest },
    ref,
  ) {
    const labelled = rest["aria-label"] != null || rest["aria-labelledby"] != null;
    // Seules ces graisses sont embarquées au build (`phosphorWeights.ts`).
    const weight: PhosphorWeightKept = className && FILLED.test(className) ? "fill" : "regular";
    return (
      <Icon
        ref={ref}
        size={size}
        weight={weight}
        aria-hidden={labelled ? undefined : true}
        className={className}
        {...(rest as Omit<IconProps, "size">)}
      />
    );
  });
  Adapted.displayName = name;
  return Adapted;
}

// ── Navigation et actions ────────────────────────────────────────────────
export const X = adapt(P.X, "X");
export const Check = adapt(P.Check, "Check");
export const CheckCheck = adapt(P.Checks, "CheckCheck");
export const Plus = adapt(P.Plus, "Plus");
export const Minus = adapt(P.Minus, "Minus");
export const ChevronDown = adapt(P.CaretDown, "ChevronDown");
export const ChevronUp = adapt(P.CaretUp, "ChevronUp");
export const ChevronLeft = adapt(P.CaretLeft, "ChevronLeft");
export const ChevronRight = adapt(P.CaretRight, "ChevronRight");
export const ArrowRight = adapt(P.ArrowRight, "ArrowRight");
export const MoveRight = ArrowRight;
export const ArrowLeft = adapt(P.ArrowLeft, "ArrowLeft");
export const ArrowUp = adapt(P.ArrowUp, "ArrowUp");
export const ArrowDown = adapt(P.ArrowDown, "ArrowDown");
export const ArrowUpRight = adapt(P.ArrowUpRight, "ArrowUpRight");
export const ArrowDownRight = adapt(P.ArrowDownRight, "ArrowDownRight");
export const ArrowUpDown = adapt(P.ArrowsDownUp, "ArrowUpDown");
export const ArrowLeftRight = adapt(P.ArrowsLeftRight, "ArrowLeftRight");
export const ExternalLink = adapt(P.ArrowSquareOut, "ExternalLink");
export const MoreHorizontal = adapt(P.DotsThree, "MoreHorizontal");
export const Search = adapt(P.MagnifyingGlass, "Search");
export const LayoutGrid = adapt(P.SquaresFour, "LayoutGrid");
export const SlidersHorizontal = adapt(P.SlidersHorizontal, "SlidersHorizontal");
export const Settings = adapt(P.GearSix, "Settings");
export const Settings2 = adapt(P.GearFine, "Settings2");
export const PanelLeft = adapt(P.SidebarSimple, "PanelLeft");
export const PanelLeftClose = PanelLeft;
export const PanelLeftOpen = PanelLeft;
export const LogOut = adapt(P.SignOut, "LogOut");
export const Power = adapt(P.Power, "Power");
export const Home = adapt(P.House, "Home");
export const Loader2 = adapt(P.CircleNotch, "Loader2");

// ── Édition ──────────────────────────────────────────────────────────────
export const Pencil = adapt(P.PencilSimple, "Pencil");
export const PenLine = adapt(P.PencilLine, "PenLine");
export const FilePenLine = adapt(P.NotePencil, "FilePenLine");
export const Trash = adapt(P.Trash, "Trash");
export const Trash2 = Trash;
export const Eraser = adapt(P.Eraser, "Eraser");
export const Copy = adapt(P.Copy, "Copy");
export const Save = adapt(P.FloppyDisk, "Save");
export const Upload = adapt(P.UploadSimple, "Upload");
export const Download = adapt(P.DownloadSimple, "Download");
export const FileUp = adapt(P.FileArrowUp, "FileUp");
export const FileText = adapt(P.FileText, "FileText");
export const FileSpreadsheet = adapt(P.FileCsv, "FileSpreadsheet");
export const Printer = adapt(P.Printer, "Printer");
export const Link2 = adapt(P.LinkSimple, "Link2");
export const Send = adapt(P.PaperPlaneTilt, "Send");
export const Mail = adapt(P.Envelope, "Mail");
export const MessageSquare = adapt(P.ChatText, "MessageSquare");
export const Quote = adapt(P.Quotes, "Quote");
export const Bold = adapt(P.TextB, "Bold");
export const Italic = adapt(P.TextItalic, "Italic");
export const Underline = adapt(P.TextUnderline, "Underline");
export const Hash = adapt(P.Hash, "Hash");
export const Tag = adapt(P.Tag, "Tag");
export const Pipette = adapt(P.Eyedropper, "Pipette");
export const Palette = adapt(P.Palette, "Palette");
export const Diff = adapt(P.PlusMinus, "Diff");
export const Percent = adapt(P.Percent, "Percent");

// ── Images, médias, voix ─────────────────────────────────────────────────
export const Image = adapt(P.Image, "Image");
export const Images = adapt(P.Images, "Images");
export const ImagePlus = adapt(P.ImageSquare, "ImagePlus");
export const ImageOff = adapt(P.ImageBroken, "ImageOff");
export const Camera = adapt(P.Camera, "Camera");
export const ScanLine = adapt(P.Scan, "ScanLine");
export const Play = adapt(P.Play, "Play");
export const PlayCircle = adapt(P.PlayCircle, "PlayCircle");
export const Pause = adapt(P.Pause, "Pause");
export const PauseCircle = adapt(P.PauseCircle, "PauseCircle");
export const Square = adapt(P.Square, "Square");
export const Volume2 = adapt(P.SpeakerHigh, "Volume2");
export const VolumeX = adapt(P.SpeakerSlash, "VolumeX");
export const Mic = adapt(P.Microphone, "Mic");
export const MicOff = adapt(P.MicrophoneSlash, "MicOff");
export const TerminalSquare = adapt(P.TerminalWindow, "TerminalSquare");
export const AudioLines = adapt(P.Waveform, "AudioLines");

// ── États et signaux ─────────────────────────────────────────────────────
export const Info = adapt(P.Info, "Info");
export const AlertTriangle = adapt(P.Warning, "AlertTriangle");
export const TriangleAlert = AlertTriangle;
export const AlertCircle = adapt(P.WarningCircle, "AlertCircle");
export const CircleAlert = AlertCircle;
export const CheckCircle2 = adapt(P.CheckCircle, "CheckCircle2");
export const XCircle = adapt(P.XCircle, "XCircle");
export const OctagonX = adapt(P.Octagon, "OctagonX");
export const Ban = adapt(P.Prohibit, "Ban");
export const ShieldCheck = adapt(P.ShieldCheck, "ShieldCheck");
export const ShieldAlert = adapt(P.ShieldWarning, "ShieldAlert");
export const Shield = adapt(P.Shield, "Shield");
export const Lock = adapt(P.LockSimple, "Lock");
export const LockOpen = adapt(P.LockSimpleOpen, "LockOpen");
export const Eye = adapt(P.Eye, "Eye");
export const EyeOff = adapt(P.EyeSlash, "EyeOff");
export const Bell = adapt(P.Bell, "Bell");
export const BellRing = adapt(P.BellRinging, "BellRing");
export const BellOff = adapt(P.BellSlash, "BellOff");
export const Pin = adapt(P.PushPin, "Pin");
export const PinOff = adapt(P.PushPinSlash, "PinOff");
export const Bookmark = adapt(P.BookmarkSimple, "Bookmark");
export const Flag = adapt(P.Flag, "Flag");
export const Star = adapt(P.Star, "Star");
export const Sparkles = adapt(P.Sparkle, "Sparkles");
export const Zap = adapt(P.Lightning, "Zap");
export const Flame = adapt(P.Fire, "Flame");
export const Lightbulb = adapt(P.Lightbulb, "Lightbulb");
export const BadgeCheck = adapt(P.SealCheck, "BadgeCheck");
export const Award = adapt(P.Medal, "Award");
export const Trophy = adapt(P.Trophy, "Trophy");
export const Crown = adapt(P.Crown, "Crown");
export const Gift = adapt(P.Gift, "Gift");
// Alias d'export : une constante nommée `Infinity` masquerait le global.
const InfinityIcon = adapt(P.Infinity, "Infinity");
export { InfinityIcon as Infinity };

// ── Temps et rythme ──────────────────────────────────────────────────────
export const Clock = adapt(P.Clock, "Clock");
export const Clock3 = Clock;
export const Timer = adapt(P.Timer, "Timer");
export const History = adapt(P.ClockCounterClockwise, "History");
export const Calendar = adapt(P.Calendar, "Calendar");
export const CalendarDays = adapt(P.CalendarDots, "CalendarDays");
export const RotateCcw = adapt(P.ArrowCounterClockwise, "RotateCcw");
export const RotateCw = adapt(P.ArrowClockwise, "RotateCw");
export const RefreshCw = adapt(P.ArrowsClockwise, "RefreshCw");
export const RefreshCcw = adapt(P.ArrowsCounterClockwise, "RefreshCcw");
export const Repeat2 = adapt(P.Repeat, "Repeat2");
export const Sun = adapt(P.Sun, "Sun");
export const SunMedium = Sun;
export const Sprout = adapt(P.Plant, "Sprout");

// ── Marché et performance ────────────────────────────────────────────────
export const TrendingUp = adapt(P.TrendUp, "TrendingUp");
export const TrendingDown = adapt(P.TrendDown, "TrendingDown");
export const LineChart = adapt(P.ChartLine, "LineChart");
export const Activity = adapt(P.Pulse, "Activity");
export const Gauge = adapt(P.Gauge, "Gauge");
export const Target = adapt(P.Target, "Target");
export const Goal = adapt(P.FlagPennant, "Goal");
export const Crosshair = adapt(P.Crosshair, "Crosshair");
export const Scale = adapt(P.Scales, "Scale");
export const Layers = adapt(P.Stack, "Layers");
export const Wallet = adapt(P.Wallet, "Wallet");
export const CreditCard = adapt(P.CreditCard, "CreditCard");
export const Bitcoin = adapt(P.CurrencyBtc, "Bitcoin");
export const Building2 = adapt(P.Buildings, "Building2");
export const Briefcase = adapt(P.Briefcase, "Briefcase");
export const Handshake = adapt(P.Handshake, "Handshake");
export const Globe = adapt(P.Globe, "Globe");
export const Compass = adapt(P.Compass, "Compass");
export const Route = adapt(P.Path, "Route");
export const Brain = adapt(P.Brain, "Brain");
export const FlaskConical = adapt(P.Flask, "FlaskConical");
export const Wrench = adapt(P.Wrench, "Wrench");
export const Database = adapt(P.Database, "Database");
export const Plug = adapt(P.Plug, "Plug");
export const Cable = adapt(P.Plugs, "Cable");
export const Unplug = adapt(P.LinkBreak, "Unplug");
export const Smartphone = adapt(P.DeviceMobile, "Smartphone");
export const User = adapt(P.User, "User");
export const UserX = adapt(P.UserMinus, "UserX");
export const Users = adapt(P.Users, "Users");

// ── Les écrans métier : le dessin TradeVault ─────────────────────────────
export const LayoutDashboard = TvDashboard;
export const BookOpen = TvJournal;
export const NotebookPen = TvJournal;
export const ClipboardCheck = TvChecklist;
export const BarChart3 = TvAnalytics;
export const CandlestickChart = TvCandles;
export const Bot = TvJarvis;
export const Newspaper = TvNews;
export const CalendarRange = TvSeasonality;
export const Calculator = TvCalculator;
export const Map = TvPlaybook;
export const Shuffle = TvMonteCarlo;
export const Dices = TvMonteCarlo;
