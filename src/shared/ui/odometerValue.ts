/**
 * Logique pure de l'Odometer : lecture d'une valeur formatée (signe, décimales,
 * séparateurs, unité) et ressorts de référence.
 *
 * Les ressorts reprennent EXACTEMENT motion-src/shared/tokens.css et
 * motion-src/odometer/odometer.js :
 *   --spring-settle   : 280 22 → roulis de chaque colonne de chiffres
 *   --count-width     : 380 22 → colonnes de tête qui s'ouvrent / se replient
 *   stagger de l'Odometer : 70 ms (P = { roll, stagger: 70, blur: 1 })
 *   flou de mouvement : 1 (P.blur)
 */
export const ODOMETER_SPRINGS = {
  roll: { stiffness: 280, damping: 22 },
  width: { stiffness: 380, damping: 22 },
  staggerMs: 70,
  blur: 1,
} as const;

export interface OdometerValueParts {
  /** false quand le texte ne contient aucun chiffre (ex. « - ») : rendu statique. */
  hasNumber: boolean;
  /** Signe ou symbole avant le nombre (« + », « − », « $ »). */
  prefix: string;
  /** Unité après le nombre (« % », « R », « € »), espaces compris. */
  suffix: string;
  integerDigits: string;
  fractionDigits: string;
  /** « . » ou « , » ; vide quand le nombre est entier. */
  decimalSeparator: string;
  /** Valeur entière mise à l'échelle des décimales (54.3 → 543). */
  scaled: number;
  /** Nombre de colonnes entières (au moins `minDigits`). */
  integerColumns: number;
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

export function parseOdometerValue(value: string, minDigits = 1): OdometerValueParts {
  let first = -1;
  let last = -1;
  for (let i = 0; i < value.length; i++) {
    if (isDigit(value[i])) {
      if (first === -1) first = i;
      last = i;
    }
  }
  if (first === -1) {
    return {
      hasNumber: false,
      prefix: value,
      suffix: "",
      integerDigits: "",
      fractionDigits: "",
      decimalSeparator: "",
      scaled: 0,
      integerColumns: 0,
    };
  }

  const prefix = value.slice(0, first);
  const suffix = value.slice(last + 1);
  const body = value.slice(first, last + 1);

  // Séparateurs à l'intérieur du nombre : distinguer milliers et décimales.
  const seps: { ch: string; index: number }[] = [];
  for (let i = 0; i < body.length; i++) {
    if (!isDigit(body[i])) seps.push({ ch: body[i], index: i });
  }

  let decimalSeparator = "";
  if (seps.length > 0) {
    const distinct = new Set(seps.map((s) => s.ch));
    if (distinct.size >= 2) {
      // « 1,234.56 » ou « 1 234,56 » : le dernier séparateur est décimal.
      decimalSeparator = seps[seps.length - 1].ch;
    } else {
      const lastSep = seps[seps.length - 1];
      const digitsAfterLast = body.length - lastSep.index - 1;
      const digitsBeforeFirst = seps[0].index;
      if (seps.length > 1) {
        // Répété : milliers (« 1,234,567 »), sauf si la fin n'a pas 3 chiffres.
        decimalSeparator = digitsAfterLast === 3 ? "" : lastSep.ch;
      } else if (
        digitsAfterLast === 3 &&
        digitsBeforeFirst >= 1 &&
        digitsBeforeFirst <= 3 &&
        !(digitsBeforeFirst === 1 && body[0] === "0")
      ) {
        // « 1,234 » / « 54 936 » : groupe de milliers.
        decimalSeparator = "";
      } else {
        decimalSeparator = seps[0].ch;
      }
    }
  }

  let intRaw = body;
  let fracRaw = "";
  if (decimalSeparator) {
    const idx = body.lastIndexOf(decimalSeparator);
    intRaw = body.slice(0, idx);
    fracRaw = body.slice(idx + 1);
  }

  let integerDigits = "";
  for (const ch of intRaw) if (isDigit(ch)) integerDigits += ch;
  let fractionDigits = "";
  for (const ch of fracRaw) if (isDigit(ch)) fractionDigits += ch;
  if (!integerDigits) integerDigits = "0";

  const numeric = Number(integerDigits + fractionDigits);
  return {
    hasNumber: true,
    prefix,
    suffix,
    integerDigits,
    fractionDigits,
    decimalSeparator,
    scaled: Number.isFinite(numeric) ? numeric : 0,
    integerColumns: Math.max(integerDigits.length, Math.max(1, Math.trunc(minDigits))),
  };
}
