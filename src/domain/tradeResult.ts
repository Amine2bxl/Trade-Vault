const cents = (v: number) => Math.round(v * 100) / 100;

/**
 * LE RÉSULTAT D'UN TRADE SAISI À LA MAIN, par l'un ou l'autre bout : le R
 * (« j'ai pris 2 R ») ou le montant (« j'ai fait +120 $ »). Le montant tapé
 * fait foi au centime ; le R en est déduit, jamais l'inverse.
 */
export function resolveTradeResult(
  risk: number,
  rText: string,
  pnlText: string,
): { pnl: number; r: number } {
  const typed = pnlText.trim() === "" ? NaN : parseFloat(pnlText);
  if (Number.isFinite(typed)) {
    const pnl = cents(typed);
    return { pnl, r: risk > 0 ? Math.round((pnl / risk) * 10_000) / 10_000 : 0 };
  }
  const r = parseFloat(rText) || 0;
  return { pnl: cents(risk * r), r };
}

/**
 * Le montant à garder tel quel quand on rouvre un trade : vide si risque × R le
 * redonne au centime, sinon le montant enregistré. Sans lui, rouvrir puis
 * enregistrer un trade à +100 $ pour 170 $ de risque le passait à 99,99 $.
 */
export function pnlToKeep(trade: { pnl: number; riskAmount: number; rMultiple: number }): string {
  return cents(trade.riskAmount * trade.rMultiple) === cents(trade.pnl) ? "" : String(trade.pnl);
}
