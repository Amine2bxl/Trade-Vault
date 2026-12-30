import { memo, useId, useMemo } from "react";
import {
  AreaChart,
  Area,
  Line,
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

/* La courbe d'avant la refonte (D-044) : le repère du zéro reste en tirets
   rouges et les montants de l'axe gardent leur graisse d'origine. Ces deux
   valeurs vivaient dans `chartTheme` avant D-042 ; les voici figées pour ce
   seul dessin, sans toucher aux autres graphes de l'application. */
const LEGACY_EQUITY_FLOOR = {
  stroke: "var(--tv-chart-red)",
  strokeWidth: 1.25,
  strokeDasharray: "2 3.5",
} as const;
const LEGACY_AXIS_TICK = { ...AXIS_TICK, fontWeight: 800 } as const;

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
 *   • ELLE EST VERTE, toujours. Le vert est l'identité du graphe, pas un
 *     verdict sur la semaine.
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
function EquityChart({ data, legend = true }: { data: EquityPoint[]; legend?: boolean }) {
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

  // LA COURBE EST VERTE. Toujours.
  //
  // Elle virait au rouge dès que le cumul passait sous zéro. Deux raisons de
  // ne plus le faire :
  //   • la couleur portait alors la MÊME information que la position de la
  //     courbe par rapport au zéro — qui est déjà tracé, en rouge, juste
  //     dessous. Une redondance qui coûte l'identité du graphe ;
  //   • un tableau de bord dont la pièce maîtresse change de couleur selon la
  //     semaine n'a pas d'identité. La référence garde son vert quoi qu'il
  //     arrive, et laisse le zéro dire qui gagne.
  const accent = CHART_GREEN;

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
  const dotsId = `eqDots-${uid}`;
  const fadeId = `eqFade-${uid}`;
  const fadeMaskId = `eqFadeMask-${uid}`;
  const strokeId = `eqStroke-${uid}`;
  const lastEquity = data.length > 0 ? data[data.length - 1].equity : null;

  // Points d'intérêt : premier, dernier et CHAQUE sommet/creux local. Le trader
  // lit les retournements — des points plus nombreux, donc petits et fins.
  const keyDots = useMemo(() => {
    const flags: Record<number, boolean> = {};
    if (data.length >= 2) {
      flags[0] = true;
      flags[data.length - 1] = true;
    }
    for (let i = 1; i < data.length - 1; i++) {
      const prev = data[i - 1].equity;
      const cur = data[i].equity;
      const next = data[i + 1].equity;
      if ((cur > prev && cur >= next) || (cur < prev && cur <= next)) flags[i] = true;
    }
    return flags;
  }, [data]);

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
              style={{ background: LEGACY_EQUITY_FLOOR.stroke }}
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
                <stop offset="0%" stopColor={accent} stopOpacity={0.32} />
                <stop offset="60%" stopColor={accent} stopOpacity={0.18} />
                {/* Saturé « sur le bas » : la zone reste teintée jusqu'en
                    bas, au lieu de s'effacer à 0 %. */}
                <stop offset="100%" stopColor={accent} stopOpacity={0.08} />
              </linearGradient>
              {/* LE MASQUE DE TRACÉ. Un rectangle plein largeur, écrasé à zéro,
                  qui se déploie de gauche à droite. Le trait et sa masse
                  apparaissent donc DANS L'ORDRE DE LA COURBE, en suivant
                  réellement son tracé — un stylo qui avance, pas une forme qui
                  se transforme. C'est un `scaleX` : le compositeur le prend en
                  charge, rien n'est recalculé à chaque frame. */}
              {/* LA TEXTURE (Liquid) — une trame de points fins dans l'aire, qui
                  s'éteint vers le bas comme le dégradé. Elle donne de la
                  matière à la surface sans ajouter d'information : la courbe et
                  ses valeurs restent la seule donnée. */}
              <linearGradient id={strokeId} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor={accent} stopOpacity={0.55} />
                <stop offset="55%" stopColor={accent} stopOpacity={0.95} />
                <stop offset="100%" stopColor="var(--tv-highlight)" stopOpacity={0.95} />
              </linearGradient>
              <pattern id={dotsId} width="6" height="6" patternUnits="userSpaceOnUse">
                <circle cx="1.5" cy="1.5" r="0.85" fill={accent} fillOpacity={0.55} />
              </pattern>
              <linearGradient id={fadeId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fff" stopOpacity={0.9} />
                <stop offset="100%" stopColor="#fff" stopOpacity={0.05} />
              </linearGradient>
              <mask id={fadeMaskId} maskContentUnits="objectBoundingBox">
                <rect x="0" y="0" width="1" height="1" fill={`url(#${fadeId})`} />
              </mask>
              <clipPath id={clipId}>
                <rect key={drawKey} className="eq-draw" x="0" y="0" width="100%" height="100%" />
              </clipPath>
            </defs>
            <CartesianGrid {...EQUITY_GRID} />
            <XAxis
              dataKey="date"
              padding={EQUITY_X_PADDING}
              tick={LEGACY_AXIS_TICK}
              minTickGap={40}
              tickFormatter={(v) => formatAxisDate(v as string, lang)}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              orientation="right"
              domain={domain}
              ticks={ticks}
              tick={LEGACY_AXIS_TICK}
              tickFormatter={(v) => fmtTick(v as number)}
              axisLine={false}
              tickLine={false}
              width={axisWidth}
            />
            <ReferenceLine y={breakEven} {...LEGACY_EQUITY_FLOOR} />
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
                return (
                  <div className="glass-strong rounded-2xl px-3 py-2 shadow-[var(--tv-elev-3)]">
                    <p className="tv-num tv-label text-slate-500">
                      {formatShortDate(label as string, lang)}
                    </p>
                    <p className="tv-figure mt-0.5 flex items-center gap-1.5 text-sm text-white">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ background: accent }}
                        aria-hidden="true"
                      />
                      {formatMoney(Number(val), { signed: true })}
                    </p>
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
              dot={false}
              activeDot={{
                r: 4,
                strokeWidth: 1.5,
                stroke: "var(--tv-plate-1)",
                fill: accent,
              }}
            />
            <Area
              type={EQUITY_CURVE_TYPE}
              dataKey="equity"
              stroke="none"
              fill={`url(#${dotsId})`}
              mask={`url(#${fadeMaskId})`}
              clipPath={`url(#${clipId})`}
              isAnimationActive={false}
              activeDot={false}
              tooltipType="none"
            />
            {/* Points de retournement — REDONDANTS AVEC LES VALEURS, jamais
                porteurs d'information à eux seuls. Petits et fins : les creux
                (sous zéro) en rouge, les sommets dans la couleur de la
                courbe. */}
            <Line
              type={EQUITY_CURVE_TYPE}
              dataKey="equity"
              stroke="transparent"
              dot={(props: { cx: number; cy: number; index: number }) => {
                if (!keyDots[props.index]) return <g key={`eqd-${props.index}`} />;
                const below = data[props.index].equity < breakEven;
                const isLast = props.index === data.length - 1;
                return (
                  <g key={`eqd-${props.index}`}>
                    {isLast && (
                      <circle
                        cx={props.cx}
                        cy={props.cy}
                        r={9}
                        fill="none"
                        stroke={accent}
                        strokeOpacity={0.35}
                        strokeWidth={1.2}
                        className="eq-end-ring"
                      />
                    )}
                    <circle
                      cx={props.cx}
                      cy={props.cy}
                      r={isLast ? 4.5 : 3.5}
                      fill={below ? CHART_RED : accent}
                      stroke="var(--tv-plate-1)"
                      strokeWidth={isLast ? 1.6 : 1}
                    />
                  </g>
                );
              }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default memo(EquityChart);
