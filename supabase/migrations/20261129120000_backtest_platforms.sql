-- ============================================================================
-- Plateformes de backtest (Alltra Optimizer) — migration ADDITIVE, rejouable.
--
-- 1. `trades` : provenance `backtest`, risque `platform_stop`, colonne
--    `platform`, niveaux stop / objectif initiaux et courants. Aucune ligne
--    existante n'est réécrite : les nouvelles colonnes sont NULL (inconnues).
-- 2. `platform_connections` : un appairage extension ↔ compte TradeVault.
--    Le jeton de l'extension n'est stocké qu'en EMPREINTE SHA-256.
-- 3. `platform_positions` : le miroir des positions de la plateforme, OUVERTES
--    comprises. Une position ouverte ne va JAMAIS dans `trades` : aucune
--    statistique, aucun moteur, aucun cron ne peut donc la compter comme un
--    break-even. La ligne de journal naît à la clôture, une seule fois.
-- 4. `platform_ingest_position` / `platform_attach_screenshot` : seules voies
--    d'écriture, appelées par le service d'ingestion (service_role), dans une
--    transaction par position, idempotentes par révision.
-- ============================================================================

-- ── 1. trades ───────────────────────────────────────────────────────────────
alter table public.trades add column if not exists platform            text;
alter table public.trades add column if not exists initial_stop_loss   numeric;
alter table public.trades add column if not exists current_stop_loss   numeric;
alter table public.trades add column if not exists initial_take_profit numeric;
alter table public.trades add column if not exists current_take_profit numeric;

-- Élargir une liste de valeurs permises ne touche à aucune ligne : les
-- contraintes sont recréées avec les valeurs d'avant PLUS les nouvelles.
alter table public.trades drop constraint if exists trades_source_known;
alter table public.trades add constraint trades_source_known
  check (source is null or source in ('manual', 'csv', 'broker', 'copy', 'backtest'));
alter table public.trades drop constraint if exists trades_risk_source_known;
alter table public.trades add constraint trades_risk_source_known
  check (risk_source is null or risk_source in ('user', 'csv', 'broker_stop', 'broker_default', 'platform_stop'));

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'trades_platform_known') then
    alter table public.trades add constraint trades_platform_known
      check (platform is null or platform in ('alltra_optimizer'));
  end if;
  -- Un trade de plateforme est un BACKTEST, jamais un trade réel.
  if not exists (select 1 from pg_constraint where conname = 'trades_platform_is_backtest') then
    alter table public.trades add constraint trades_platform_is_backtest
      check (platform is null or source = 'backtest');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trades_levels_positive') then
    alter table public.trades add constraint trades_levels_positive check (
      (initial_stop_loss is null or initial_stop_loss > 0)
      and (current_stop_loss is null or current_stop_loss > 0)
      and (initial_take_profit is null or initial_take_profit > 0)
      and (current_take_profit is null or current_take_profit > 0)
    );
  end if;
end $$;

create index if not exists trades_platform_idx
  on public.trades (user_id, platform) where platform is not null;

-- Les faits bruts reçus d'une plateforme rejoignent ceux des CSV et brokers.
alter table public.raw_ingest_events drop constraint if exists raw_ingest_events_source_kind_check;
alter table public.raw_ingest_events drop constraint if exists raw_ingest_events_source_kind_known;
alter table public.raw_ingest_events add constraint raw_ingest_events_source_kind_known
  check (source_kind in ('csv', 'broker', 'platform'));

-- ── 2. platform_connections ─────────────────────────────────────────────────
create table if not exists public.platform_connections (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform           text not null check (platform in ('alltra_optimizer')),
  account_id         uuid not null references public.accounts(id) on delete cascade,
  -- Code d'appairage à usage unique (10 min), en empreinte.
  pairing_code_hash  text unique check (pairing_code_hash is null or pairing_code_hash ~ '^[0-9a-f]{64}$'),
  -- Jeton de l'extension, en empreinte ; NULL tant que l'appairage n'a pas eu lieu.
  token_hash         text unique check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
  token_expires_at   timestamptz,
  paired_at          timestamptz,
  last_seen_at       timestamptz,
  extension_version  text check (extension_version is null or length(extension_version) <= 32),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists platform_connections_user_idx on public.platform_connections (user_id);

alter table public.platform_connections enable row level security;
-- L'interface crée la demande d'appairage et la supprime (déconnexion) ; elle
-- ne choisit ni l'horodatage, ni le jeton : droits d'insertion par COLONNE.
revoke all on public.platform_connections from anon, authenticated;
grant select, delete on public.platform_connections to authenticated;
grant insert (platform, account_id, pairing_code_hash) on public.platform_connections to authenticated;
grant all on public.platform_connections to service_role;

drop policy if exists "platform_connections_select_own" on public.platform_connections;
create policy "platform_connections_select_own" on public.platform_connections
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists "platform_connections_insert_own" on public.platform_connections;
create policy "platform_connections_insert_own" on public.platform_connections
  for insert to authenticated with check (
    auth.uid() = user_id and account_id is not null and public.owns_account(account_id)
  );
drop policy if exists "platform_connections_delete_own" on public.platform_connections;
create policy "platform_connections_delete_own" on public.platform_connections
  for delete to authenticated using (auth.uid() = user_id);

drop trigger if exists platform_connections_updated_at on public.platform_connections;
create trigger platform_connections_updated_at
  before update on public.platform_connections
  for each row execute function public.set_updated_at();

-- ── 3. platform_positions ───────────────────────────────────────────────────
create table if not exists public.platform_positions (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users(id) on delete cascade,
  account_id          uuid not null references public.accounts(id) on delete cascade,
  platform            text not null check (platform in ('alltra_optimizer')),
  external_id         text not null check (length(external_id) between 1 and 120),
  session_id          text not null check (length(session_id) between 1 and 120),
  revision            bigint not null,
  status              text not null check (status in ('open', 'closed', 'deleted')),
  symbol              text not null check (length(symbol) between 1 and 12),
  contract            text check (contract is null or length(contract) <= 20),
  direction           text not null check (direction in ('long', 'short')),
  timeframe           text check (timeframe is null or length(timeframe) <= 8),
  source_timezone     text not null,
  opened_at           timestamptz not null,
  closed_at           timestamptz,
  open_quantity       numeric,
  max_quantity        numeric,
  avg_entry_price     numeric,
  avg_exit_price      numeric,
  realized_pnl        numeric,
  fees                numeric,
  initial_stop_loss   numeric,
  current_stop_loss   numeric,
  initial_take_profit numeric,
  current_take_profit numeric,
  mae                 numeric,
  mfe                 numeric,
  replay_at           timestamptz,
  observed_at         timestamptz not null,
  legs                jsonb not null default '[]'::jsonb
                        check (jsonb_typeof(legs) = 'array' and pg_column_size(legs) <= 16384),
  screenshots         text[] not null default '{}' check (coalesce(array_length(screenshots, 1), 0) <= 3),
  -- La ligne de journal née à la clôture. Supprimée par le trader : NULL, et
  -- `finalized_at` empêche qu'une correction de la plateforme la ressuscite.
  trade_id            text references public.trades(id) on delete set null,
  finalized_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- Un identifiant de trade n'est garanti unique que DANS sa séance.
  unique (user_id, platform, session_id, external_id)
);

create index if not exists platform_positions_open_idx
  on public.platform_positions (user_id, account_id) where status = 'open';

alter table public.platform_positions enable row level security;
revoke all on public.platform_positions from anon, authenticated;
grant select on public.platform_positions to authenticated;
grant all on public.platform_positions to service_role;

drop policy if exists "platform_positions_select_own" on public.platform_positions;
create policy "platform_positions_select_own" on public.platform_positions
  for select to authenticated using (auth.uid() = user_id);

drop trigger if exists platform_positions_updated_at on public.platform_positions;
create trigger platform_positions_updated_at
  before update on public.platform_positions
  for each row execute function public.set_updated_at();

-- ── 4. Écritures (service_role uniquement) ──────────────────────────────────

-- Les clés d'un objet JSON qui sont de vraies colonnes de `trades` : une base
-- à qui manque une colonne (migration en retard) n'échoue pas l'écriture.
create or replace function public.platform_trade_columns(p_row jsonb)
returns text
language sql
stable
set search_path = public
as $$
  select string_agg(quote_ident(k), ', ' order by k)
  from jsonb_object_keys(p_row) as k
  where exists (
    select 1 from pg_attribute a
    where a.attrelid = 'public.trades'::regclass
      and a.attname = k and a.attnum > 0 and not a.attisdropped
  );
$$;

create or replace function public.platform_ingest_position(
  p_user           uuid,
  p_account        uuid,
  p_platform       text,
  p_position       jsonb,
  p_trade_insert   jsonb,
  p_trade_update   jsonb,
  p_payload_sha256 text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ext      text := p_position->>'external_id';
  v_session  text := p_position->>'session_id';
  v_rev      bigint := (p_position->>'revision')::bigint;
  v_pos      public.platform_positions%rowtype;
  v_trade_id text;
  v_status   text := 'synced';
  v_cols     text;
  v_row      jsonb;
  v_update   jsonb;
  v_user_risk boolean;
begin
  if not exists (select 1 from public.accounts a where a.id = p_account and a.user_id = p_user) then
    raise exception 'PLATFORM_ACCOUNT: account does not belong to user' using errcode = 'check_violation';
  end if;

  insert into public.platform_positions (
    user_id, account_id, platform, external_id, session_id, revision, status,
    symbol, direction, source_timezone, opened_at, observed_at
  ) values (
    p_user, p_account, p_platform, v_ext, p_position->>'session_id', -1, 'open',
    p_position->>'symbol', p_position->>'direction', p_position->>'source_timezone',
    (p_position->>'opened_at')::timestamptz, (p_position->>'observed_at')::timestamptz
  )
  on conflict (user_id, platform, session_id, external_id) do nothing;

  -- Verrou de la position : deux onglets ou deux rejeux de file se sérialisent.
  select * into v_pos from public.platform_positions
   where user_id = p_user and platform = p_platform and session_id = v_session and external_id = v_ext
   for update;

  -- Le fait reçu, insert-only ; un rejeu identique n'ajoute rien.
  insert into public.raw_ingest_events (
    user_id, account_id, source_kind, source_key, payload, payload_sha256, status, trade_id
  ) values (
    p_user, p_account, 'platform',
    left(p_platform || ':' || v_session || ':' || v_ext || '#' || v_rev, 300),
    p_position, p_payload_sha256,
    case when v_pos.revision >= v_rev then 'duplicate' else 'accepted' end,
    v_pos.trade_id
  )
  on conflict (user_id, source_key, payload_sha256) do nothing;

  if v_pos.revision >= v_rev then
    return jsonb_build_object('status', 'stale', 'trade_id', v_pos.trade_id, 'position_id', v_pos.id);
  end if;

  update public.platform_positions p set
    revision            = v_rev,
    status              = r.status,
    symbol              = r.symbol,
    contract            = r.contract,
    direction           = r.direction,
    timeframe           = r.timeframe,
    source_timezone     = r.source_timezone,
    opened_at           = r.opened_at,
    closed_at           = r.closed_at,
    open_quantity       = r.open_quantity,
    max_quantity        = r.max_quantity,
    avg_entry_price     = r.avg_entry_price,
    avg_exit_price      = r.avg_exit_price,
    realized_pnl        = r.realized_pnl,
    fees                = r.fees,
    -- L'INITIAL ne change plus une fois connu : c'est lui qui mesure le risque.
    initial_stop_loss   = coalesce(p.initial_stop_loss, r.initial_stop_loss),
    current_stop_loss   = r.current_stop_loss,
    initial_take_profit = coalesce(p.initial_take_profit, r.initial_take_profit),
    current_take_profit = r.current_take_profit,
    mae                 = r.mae,
    mfe                 = r.mfe,
    replay_at           = r.replay_at,
    observed_at         = r.observed_at,
    legs                = coalesce(r.legs, '[]'::jsonb)
  from jsonb_populate_record(null::public.platform_positions, p_position) r
  where p.id = v_pos.id;

  -- Supprimée sur la plateforme : la ligne de journal reste (le trader y a
  -- peut-être écrit son analyse) ; seul le miroir le dit.
  if p_trade_insert is null then
    return jsonb_build_object('status', v_status, 'trade_id', v_pos.trade_id, 'position_id', v_pos.id);
  end if;

  if v_pos.trade_id is not null
     and exists (select 1 from public.trades t where t.id = v_pos.trade_id and t.user_id = p_user) then
    -- Trade déjà au journal, corrigé sur la plateforme : l'EXÉCUTION seule
    -- est réécrite. Un risque ressaisi par le trader (`user`) est le sien.
    v_trade_id := v_pos.trade_id;
    select coalesce(t.risk_source = 'user', false) into v_user_risk
      from public.trades t where t.id = v_trade_id;
    v_update := coalesce(p_trade_update, '{}'::jsonb);
    if v_user_risk then
      v_update := v_update - 'risk_amount' - 'risk_source' - 'r_multiple';
    end if;
    v_cols := public.platform_trade_columns(v_update);
    if v_cols is not null then
      execute format(
        'update public.trades set (%s) = (select %s from jsonb_populate_record(null::public.trades, $1)) where id = $2 and user_id = $3',
        v_cols, v_cols
      ) using v_update, v_trade_id, p_user;
    end if;
    if v_user_risk then
      update public.trades
         set r_multiple = case when risk_amount > 0 then round(pnl / risk_amount, 4) else r_multiple end
       where id = v_trade_id;
    end if;
  elsif v_pos.finalized_at is not null then
    -- Le trader a supprimé ce trade du journal : jamais ressuscité.
    v_status := 'trade_dismissed';
  else
    select t.id into v_trade_id from public.trades t
     where t.user_id = p_user and t.external_id = p_trade_insert->>'external_id';
    if v_trade_id is null then
      v_row := p_trade_insert || jsonb_build_object(
        'user_id', p_user,
        'account_id', p_account,
        'screenshots', to_jsonb(v_pos.screenshots)
      );
      v_cols := public.platform_trade_columns(v_row);
      begin
        execute format(
          'insert into public.trades (%s) select %s from jsonb_populate_record(null::public.trades, $1) returning id',
          v_cols, v_cols
        ) using v_row into v_trade_id;
      exception when others then
        -- La limite mensuelle du plan (déclencheur `enforce_trade_quota`) ne
        -- doit pas annuler le miroir : la position reste connue, le trade
        -- sera écrit au prochain relevé si la limite le permet.
        if sqlerrm like 'PLAN_LIMIT%' then
          v_status := 'plan_limit';
          v_trade_id := null;
        else
          raise;
        end if;
      end;
    end if;
    if v_trade_id is not null then
      update public.platform_positions
         set trade_id = v_trade_id, finalized_at = coalesce(finalized_at, now())
       where id = v_pos.id;
    end if;
  end if;

  return jsonb_build_object('status', v_status, 'trade_id', v_trade_id, 'position_id', v_pos.id);
end;
$$;

-- Une capture rattachée à sa position et, si elle existe, à sa ligne de
-- journal — sans doublon, dans la limite des trois captures du formulaire.
create or replace function public.platform_attach_screenshot(
  p_user        uuid,
  p_platform    text,
  p_session_id  text,
  p_external_id text,
  p_path        text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pos public.platform_positions%rowtype;
begin
  if p_path is null or left(p_path, length(p_user::text) + 1) <> p_user::text || '/' then
    raise exception 'PLATFORM_PATH: screenshot outside the user folder' using errcode = 'check_violation';
  end if;
  select * into v_pos from public.platform_positions
   where user_id = p_user and platform = p_platform
     and session_id = p_session_id and external_id = p_external_id
   for update;
  if not found then
    return jsonb_build_object('status', 'unknown_position');
  end if;
  if not (p_path = any (v_pos.screenshots)) and coalesce(array_length(v_pos.screenshots, 1), 0) < 3 then
    update public.platform_positions set screenshots = array_append(screenshots, p_path) where id = v_pos.id;
  end if;
  if v_pos.trade_id is not null then
    update public.trades
       set screenshots = array_append(screenshots, p_path)
     where id = v_pos.trade_id and user_id = p_user
       and not (p_path = any (screenshots))
       and coalesce(array_length(screenshots, 1), 0) < 3;
  end if;
  return jsonb_build_object('status', 'synced', 'trade_id', v_pos.trade_id);
end;
$$;

revoke all on function public.platform_trade_columns(jsonb) from public, anon, authenticated;
revoke all on function public.platform_ingest_position(uuid, uuid, text, jsonb, jsonb, jsonb, text)
  from public, anon, authenticated;
revoke all on function public.platform_attach_screenshot(uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.platform_trade_columns(jsonb) to service_role;
grant execute on function public.platform_ingest_position(uuid, uuid, text, jsonb, jsonb, jsonb, text)
  to service_role;
grant execute on function public.platform_attach_screenshot(uuid, text, text, text, text) to service_role;

-- ── 5. Synchro live ─────────────────────────────────────────────────────────
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['platform_connections', 'platform_positions']
  loop
    execute format('alter table public.%I replica identity full', t);
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
