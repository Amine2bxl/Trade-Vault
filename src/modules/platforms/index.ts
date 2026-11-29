/**
 * Plateformes de backtest — contrat partagé par l'extension Chrome et le
 * serveur d'ingestion. Voir `docs/BACKTEST_SYNC.md`.
 */
export * from "./types";
export {
  closedAtOf,
  positionFigures,
  tradeExternalId,
  validateSnapshot,
  type PositionFigures,
  type SnapshotResult,
} from "./snapshot";
export {
  CAPTURE_MAX_REPLAY_DRIFT_MS,
  capturesFor,
  diffPosition,
  isReversal,
  missingFromSession,
  sameExecution,
  type LifecycleKind,
} from "./lifecycle";
export {
  initialRiskOf,
  pointValueOf,
  positionColumns,
  positionToTradeRows,
  realizedOf,
  type TradeRowPatch,
  type TradeRowsResult,
} from "./toTrade";
