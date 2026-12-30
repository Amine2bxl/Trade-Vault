import { memo, useId, useMemo } from "react";
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import {
  AXIS_TICK,
  EQUITY_CURVE_TYPE,
  EQUITY_FLOOR,
  EQUITY_GRID,
  EQUITY_LINE,
  CHART_GREEN,
  CHART_RED,
  formatAxisDate,
  formatAxisMoney,
  niceEquityScale,
  EQUITY_X_PADDING,
} from "./chartTheme";
import { formatShortDate } from "@/domain/tradeCalcs";
import { useIsNarrow } from "../hooks/useIsNarrow";
import { useT } from "../i18n/LanguageContext";
import { formatMoney, useMoneyDisplay } from "@/shared/currency";

type EquityPoint = { date: string; equity: number };

/**
 * La courbe d'equity — calquée sur les tableaux de bord de prop firm.
 *
 * Ce qui fait le style, et qui n'est pas décoratif :
 *
 *   • UNE COURBE RONDE qui ne dépasse jamais ses points (`monotone`). On lit
 *     une trajectoire, pas une suite de segments.
 *   • UNE MASSE SOUS LA COURBE. Le dégradé descend de 30 % à zéro : assez
 *     dense pour que la zone sous le trait pèse et que la montée se lise de
 *     loin, assez transparent pour ne pas devenir un bloc.
 *   • UN TRAIT D'ARGENT (D-042). Le trait est l'objet poli de l'écran ; la
 *     couleur ne dit qu'une chose, le signe : l'aire est verte au-dessus du
 *     zéro, rouge en dessous. La position par rapport au zéro dit la même
 *     chose sans la teinte.
 *   • UN REPÈRE EN TIRETS ROUGES, AU ZÉRO. C'est lui qui dit qui gagne :
 *     au-dessus on est en profit, en dessous en perte. Le pointillé dit
 *     « repère », pas « mesure ».
 *   • AUCUN POINT SUR LE TRACÉ. Les pastilles posées sur le meilleur et le
 *     pire point cassaient la ligne en trois morceaux et donnaient à lire des
 *     évènements là où il n'y a qu'une trajectoire. Le point n'apparaît qu'au
 *     survol, là où il sert.
 *   • DES MONTANTS ENTIERS EN ORDONNÉE. « $58,000 », pas « $58.0k » : c'est ce
 *     qu'affiche la référence, et un montant se lit en entier.
 */
/* `legend={false}` : l'appelant pose la légende ailleurs (en-tête de carte du
   tableau de bord) pour rendre toute la hauteur au tracé. */
function EquityChart({
  data,
  legend = true,
  underwater = false,
  marks,
}: {
  data: EquityPoint[];
  legend?: boolean;
  /** Ajoute, sous la courbe, la profondeur du creux depuis le dernier sommet. */
  underwater?: boolean;
  /** Journées à signaler sur le trait : un losange, et son motif au survol. */
  marks?: ReadonlyMap<string, { label: string; pnl: number }>;
}) {
  const { t, lang } = useT();
  // Abonné à devise / unité / œil : le graphe (axe, infobulles) se réécrit
  // sans remonter la page.
  const moneyDisplay = useMoneyDisplay();

  // LE ZÉRO — toujours zéro, jamais la valeur du premier jour.
  //
  // La courbe trace un CUMUL de P&L qui part de zéro. Le repère était posé sur
  // `data[0].equity`, c'est-à-dire sur le cumul du PREMIER JOUR TRADÉ : si ce
  // jour-là perdait $200, la ligne « départ » s'installait à -$200 et toute la
  // courbe se lisait par rapport à une perte déjà encaissée.
  const breakEven = 0;

  // OÙ PASSE LE ZÉRO DANS L'AIRE. Recharts ferme l'aire sur zéro : sa boîte va
  // du plus haut (ou zéro) au plus bas (ou zéro). Le dégradé bascule du vert
  // au rouge exactement à cette hauteur.
  const zeroAt = useMemo(() => {
    const values = data.map((p) => p.equity);
    const top = Math.max(0, ...values);
    const bottom = Math.min(0, ...values);
    return top === bottom ? 1 : top / (top - bottom);
  }, [data]);

  // LE CREUX : à chaque point, l'écart au dernier sommet (zéro compris). Même
  // axe des dates que la courbe : on lit la hausse au-dessus, son prix dessous.
  const depth = useMemo(() => {
    let peak = 0;
    return data.map((p) => {
      peak = Math.max(peak, p.equity);
      return { date: p.date, depth: p.equity - peak };
    });
  }, [data]);
  const deepest = useMemo(() => Math.min(0, ...depth.map((p) => p.depth)), [depth]);

  // Des paliers RONDS, et une largeur d'axe qui suit la longueur réelle du
  // plus grand montant : une largeur fixe rognait « $158,000 » et laissait un
  // trou devant « $940 ».
  //
  // Le zéro est INJECTÉ dans les valeurs : sur un compte qui n'est jamais
  // repassé sous son plus haut, l'échelle se serait fermée au-dessus de zéro
  // et le repère serait tombé hors du cadre.
  const { domain, ticks } = useMemo(
    () => niceEquityScale([0, ...data.map((p) => p.equity)]),
    [data],
  );
  // Sur téléphone, les montants passent en COMPACT — « $15k », pas « $15,000 ».
  // Un axe de 78px sur une carte de 350 mange 22 % de la largeur : la courbe,
  // qui est le sujet, se retrouve comprimée pour que l'axe respire. Sur
  // desktop les montants restent entiers, comme la référence l'exige.
  const narrow = useIsNarrow();
  const fmtTick = (v: number) => (narrow ? formatAxisMoney(v) : formatMoney(v, { whole: true }));
  const axisWidth = useMemo(() => {
    const widest = ticks.reduce((m, t) => Math.max(m, Math.abs(t)), 0);
    const longest = Math.max(...ticks.map((t) => fmtTick(t).length), 1);
    return narrow
      ? 12 + longest * 7
      : 22 + `${Math.round(widest).toLocaleString("en-US")}`.length * 8;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticks, narrow, moneyDisplay]);

  // Deux identifiants SVG par INSTANCE. Ils étaient constants (`eqGrad`), et
  // deux `<defs>` portant le même id dans un document, c'est le second qui est
  // ignoré : la seconde courbe de la page reprenait le dégradé — et désormais
  // le masque — de la première.
  const uid = useId().replace(/:/g, "");
  const gradId = `eqGrad-${uid}`;
  const clipId = `eqDraw-${uid}`;
  const beadId = `eqBead-${uid}`;
  const strokeId = `eqStroke-${uid}`;
  const hatchId = `eqHatch-${uid}`;
  const lastEquity = data.length > 0 ? data[data.length - 1].equity : null;

  // LA SIGNATURE DES DONNÉES relance le tracé.
  //
  // Une animation CSS ne rejoue pas parce qu'un attribut change : il faut que
  // l'élément soit REMONTÉ. En la posant en `key`, un changement de période
  // (ou de compte) détruit le masque et le recrée — le trait se redessine.
  // Sans elle, la courbe changerait de forme sous nos yeux : exactement le
  // morphing qu'on ne veut pas.
  const drawKey = useMemo(() => {
    const last = data[data.length - 1];
    // Longueur + premier jour + dernier jour + DERNIÈRE VALEUR. Les trois
    // premiers ne suffisent pas : changer de sous-compte, ou saisir un trade
    // dans la période affichée, garde la même fenêtre de dates et la même
    // longueur — la clé n'aurait pas bougé, et la nouvelle courbe serait
    // apparue d'un coup, sans être tracée.
    return `${data.length}|${data[0]?.date ?? ""}|${last?.date ?? ""}|${last?.equity ?? ""}`;
  }, [data]);

  if (data.length === 0) return null;

  return (
    <div className="flex h-full flex-col">
      {/* La légende ne nomme que le repère. La courbe est nommée par le titre
          de la carte, « P&L cumulé » : elle s'appelait « Solde » alors qu'elle
          part de zéro et n'a jamais contenu le capital. */}
      {legend && (
        <div className="mb-2 flex items-center justify-start gap-4">
          <span className="flex items-center gap-1.5">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: EQUITY_FLOOR.stroke }}
              aria-hidden="true"
            />
            <span className="text-[11px] text-slate-400">{t("chart.breakEven")}</span>
          </span>
        </div>
      )}

      <div className="min-h-0 flex-1">
        <ResponsiveContainer debounce={100} width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CHART_GREEN} stopOpacity={0.26} />
                <stop offset={zeroAt} stopColor={CHART_GREEN} stopOpacity={0.03} />
                <stop offset={zeroAt} stopColor={CHART_RED} stopOpacity={0.03} />
                <stop offset="100%" stopColor={CHART_RED} stopOpacity={zeroAt < 1 ? 0.3 : 0} />
              </linearGradient>
              {/* LE MASQUE DE TRACÉ. Un rectangle plein largeur, écrasé à zéro,
                  qui se déploie de gauche à droite. Le trait et sa masse
                  apparaissent donc DANS L'ORDRE DE LA COURBE, en suivant
                  réellement son tracé — un stylo qui avance, pas une forme qui
                  se transforme. C'est un `scaleX` : le compositeur le prend en
                  charge, rien n'est recalculé à chaque frame. */}
              <linearGradient id={strokeId} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#8b9199" />
                <stop offset="38%" stopColor="#f6f7f9" />
                <stop offset="62%" stopColor="#b4bac2" />
                <stop offset="100%" stopColor="#ffffff" />
              </linearGradient>
              {/* La bille de mercure au bout du trait. */}
              <radialGradient id={beadId} cx="0.36" cy="0.3" r="0.8">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="45%" stopColor="#c3c8cf" />
                <stop offset="78%" stopColor="#5d636b" />
                <stop offset="100%" stopColor="#d9dde2" />
              </radialGradient>
              <clipPath id={clipId}>
                <rect key={drawKey} className="eq-draw" x="0" y="0" width="100%" height="100%" />
              </clipPath>
            </defs>
            <CartesianGrid {...EQUITY_GRID} />
            <XAxis
              dataKey="date"
              padding={EQUITY_X_PADDING}
              tick={AXIS_TICK}
              minTickGap={40}
              tickFormatter={(v) => formatAxisDate(v as string, lang)}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              orientation="right"
              domain={domain}
              ticks={ticks}
              tick={AXIS_TICK}
              tickFormatter={(v) => fmtTick(v as number)}
              axisLine={false}
              tickLine={false}
              width={axisWidth}
            />
            <ReferenceLine y={breakEven} {...EQUITY_FLOOR} />
            {lastEquity !== null && lastEquity !== breakEven && (
              <ReferenceLine
                y={lastEquity}
                stroke="var(--tv-highlight)"
                strokeOpacity={0.28}
                strokeDasharray="2 4"
                strokeWidth={1}
              />
            )}
            <Tooltip
              cursor={{ stroke: "#94a3b8", strokeWidth: 1, strokeOpacity: 0.22 }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const val = payload[0].value as number;
                const mark = marks?.get(label as string);
                return (
                  <div className="glass-strong rounded-2xl px-3 py-2 shadow-[var(--tv-elev-3)]">
                    <p className="tv-num tv-label text-slate-500">
                      {formatShortDate(label as string, lang)}
                    </p>
                    <p className="tv-figure mt-0.5 flex items-center gap-1.5 text-sm text-white">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ background: Number(val) < 0 ? CHART_RED : CHART_GREEN }}
                        aria-hidden="true"
                      />
                      {formatMoney(Number(val), { signed: true })}
                    </p>
                    {mark && (
                      <p className="mt-1.5 max-w-[220px] border-t border-[var(--tv-border)] pt-1.5 text-[12px] leading-snug text-[var(--tv-text-secondary)]">
                        {mark.label}
                        <span className="tv-figure ml-1.5 text-white">
                          {formatMoney(mark.pnl, { signed: true })}
                        </span>
                      </p>
                    )}
                  </div>
                );
              }}
            />
            <Area
              type={EQUITY_CURVE_TYPE}
              dataKey="equity"
              stroke={`url(#${strokeId})`}
              {...EQUITY_LINE}
              fill={`url(#${gradId})`}
              /* Le masque porte l'animation ; recharts n'anime plus rien. Sa
                 propre animation interpole les VALEURS, donc la courbe se
                 déforme d'une forme à l'autre — le morphing. Ici la géométrie
                 finale est posée d'emblée et seule sa révélation bouge. */
              clipPath={`url(#${clipId})`}
              isAnimationActive={false}
              /* Un seul point au repos : là où on en est aujourd'hui. */
              dot={(props: { cx?: number; cy?: number; index?: number }) => {
                const day = data[props.index ?? -1]?.date;
                if (day !== undefined && marks?.has(day)) {
                  // Au-delà d'une quinzaine, les losanges rétrécissent : la
                  // courbe doit rester lisible dessous.
                  const side = marks.size > 14 ? 6 : 9;
                  return (
                    <rect
                      key={`eq-mark-${props.index}`}
                      x={(props.cx ?? 0) - side / 2}
                      y={(props.cy ?? 0) - side / 2}
                      width={side}
                      height={side}
                      transform={`rotate(45 ${props.cx ?? 0} ${props.cy ?? 0})`}
                      fill="var(--tv-plate-1)"
                      stroke={(marks.get(day)?.pnl ?? 0) < 0 ? CHART_RED : "#ffffff"}
                      strokeWidth={side > 6 ? 1.75 : 1.25}
                    />
                  );
                }
                return props.index === data.length - 1 ? (
                  <circle
                    key="eq-bead"
                    cx={props.cx}
                    cy={props.cy}
                    r={5.5}
                    fill={`url(#${beadId})`}
                    stroke="var(--tv-plate-1)"
                    strokeWidth={2}
                  />
                ) : (
                  <g key={`eqd-${props.index}`} />
                );
              }}
              activeDot={{
                r: 4,
                strokeWidth: 1.5,
                stroke: "var(--tv-plate-1)",
                fill: "#ffffff",
              }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {underwater && deepest < 0 && (
        <div className="eq-depth">
          <span className="tv-label eq-depth-label">{t("dashboard.ddShort")}</span>
          <ResponsiveContainer debounce={100} width="100%" height="100%">
            <AreaChart data={depth} margin={{ top: 1, right: 4, bottom: 2, left: 0 }}>
              <defs>
                {/* Hachuré : le creux se reconnaît sans la couleur. */}
                <pattern
                  id={hatchId}
                  width="5"
                  height="5"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width="5" height="5" fill={CHART_RED} fillOpacity={0.1} />
                  <rect width="1.4" height="5" fill={CHART_RED} fillOpacity={0.5} />
                </pattern>
              </defs>
              <XAxis dataKey="date" padding={EQUITY_X_PADDING} hide />
              <YAxis
                orientation="right"
                domain={[deepest, 0]}
                ticks={[deepest]}
                tick={AXIS_TICK}
                tickFormatter={(v) => fmtTick(v as number)}
                axisLine={false}
                tickLine={false}
                width={axisWidth}
              />
              <Area
                type={EQUITY_CURVE_TYPE}
                dataKey="depth"
                stroke={CHART_RED}
                strokeWidth={1.25}
                fill={`url(#${hatchId})`}
                isAnimationActive={false}
                dot={false}
                activeDot={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

export default memo(EquityChart);
