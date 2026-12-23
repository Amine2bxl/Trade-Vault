import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { HouseIcon } from "@phosphor-icons/react/dist/csr/House";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { FileTextIcon } from "@phosphor-icons/react/dist/csr/FileText";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { InfinityIcon } from "@phosphor-icons/react/dist/csr/Infinity";
import { adapt } from "./iconAdapter";

/**
 * Les pictogrammes des pages PUBLIQUES et des écrans d'erreur.
 *
 * `icons.tsx` les réexporte : l'application ne voit aucune différence. Ils
 * vivent à part parce qu'un module est livré en entier : la vitrine
 * téléchargeait les 200 icônes de l'application pour en dessiner huit. Chaque
 * dessin vient de SON fichier, pour la même raison : passer par l'index de
 * Phosphor ramenait les 200 dans le chunk d'entrée.
 */
export const ArrowRight = adapt(ArrowRightIcon, "ArrowRight");
export const Check = adapt(CheckIcon, "Check");
export const Home = adapt(HouseIcon, "Home");
export const RotateCw = adapt(ArrowClockwiseIcon, "RotateCw");
export const Clock = adapt(ClockIcon, "Clock");
export const FileText = adapt(FileTextIcon, "FileText");
export const AlertTriangle = adapt(WarningIcon, "AlertTriangle");
export const TriangleAlert = AlertTriangle;
// Alias d'export : une constante nommée `Infinity` masquerait le global.
const InfinityGlyph = adapt(InfinityIcon, "Infinity");
export { InfinityGlyph as Infinity };
