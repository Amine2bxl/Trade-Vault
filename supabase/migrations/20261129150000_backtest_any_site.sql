-- ============================================================================
-- Backtest sur N'IMPORTE QUEL site — migration ADDITIVE, rejouable.
--
-- L'extension TradeVault lit désormais les trades sur tout site de backtest
-- que le trader active (détecteur générique). La plateforme d'un trade est
-- alors le NOM D'HÔTE du site (« app.example.com »), et une connexion
-- d'extension générique porte la plateforme `web`.
--
-- Les listes de valeurs permises sont ÉLARGIES (aucune ligne réécrite). Même
-- règle que `isPlatformId` (`src/modules/platforms/types.ts`).
-- ============================================================================

do $$
declare
  host constant text :=
    '^(localhost|[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+)$';
begin
  alter table public.trades drop constraint if exists trades_platform_known;
  execute format(
    'alter table public.trades add constraint trades_platform_known check (
       platform is null or platform = %L or (length(platform) <= 64 and platform ~ %L))',
    'alltra_optimizer', host);

  alter table public.platform_positions drop constraint if exists platform_positions_platform_check;
  alter table public.platform_positions drop constraint if exists platform_positions_platform_known;
  execute format(
    'alter table public.platform_positions add constraint platform_positions_platform_known check (
       platform = %L or (length(platform) <= 64 and platform ~ %L))',
    'alltra_optimizer', host);

  alter table public.platform_connections drop constraint if exists platform_connections_platform_check;
  alter table public.platform_connections drop constraint if exists platform_connections_platform_known;
  alter table public.platform_connections add constraint platform_connections_platform_known
    check (platform in ('alltra_optimizer', 'web'));
end $$;
