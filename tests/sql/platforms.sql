-- Plateformes de backtest — `20261129120000_backtest_platforms.sql`.
--
-- Vérifié contre un vrai Postgres :
--   • RLS A/B sur `platform_connections` et `platform_positions` ; l'interface
--     ne choisit ni le jeton ni l'horodatage d'un appairage ;
--   • les fonctions d'écriture ne sont pas appelables depuis le client ;
--   • une position OUVERTE n'écrit aucune ligne de journal ;
--   • la clôture écrit UNE ligne, rejouer la même révision ou une plus
--     ancienne ne change rien (doublon, deux onglets, file rejouée) ;
--   • une correction après clôture réécrit l'exécution, jamais le jugement ;
--   • un risque ressaisi par le trader est conservé, son R recalculé ;
--   • le stop INITIAL ne bouge plus une fois connu ;
--   • un trade supprimé par le trader n'est jamais ressuscité ;
--   • une suppression à la source ne supprime pas le trade du journal ;
--   • la limite mensuelle du plan n'annule pas le miroir de la position ;
--   • les captures se rattachent sans doublon, dans le dossier du trader.
--
-- Chaque bloc lève une exception à la première divergence.

-- Colonnes de `trades` que le socle minimal n'a pas et que l'écriture nomme.
alter table public.trades add column if not exists strategy      text not null default 'Other';
alter table public.trades add column if not exists notes         text not null default '';
alter table public.trades add column if not exists mistakes      text[] not null default '{}';
alter table public.trades add column if not exists screenshots   text[] not null default '{}';
alter table public.trades add column if not exists entry_time    text not null default '';
alter table public.trades add column if not exists exit_time     text not null default '';

grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
grant select on public.accounts to authenticated;
-- Droits que Supabase accorde d'office au rôle de service.
grant all on public.trades, public.raw_ingest_events, public.accounts to service_role;

insert into auth.users (id, email) values
  ('e0000000-0000-4000-8000-0000000000a1', 'platform-a@test.local'),
  ('e0000000-0000-4000-8000-0000000000b1', 'platform-b@test.local'),
  ('e0000000-0000-4000-8000-0000000000f1', 'platform-free@test.local');
insert into public.subscriptions (user_id, plan, status, source) values
  ('e0000000-0000-4000-8000-0000000000a1', 'pro_monthly', 'active', 'stripe'),
  ('e0000000-0000-4000-8000-0000000000b1', 'pro_monthly', 'active', 'stripe');
insert into public.accounts (id, user_id, type) values
  ('e0000000-0000-4000-8000-00000000aa01', 'e0000000-0000-4000-8000-0000000000a1', 'backtest'),
  ('e0000000-0000-4000-8000-00000000bb01', 'e0000000-0000-4000-8000-0000000000b1', 'backtest'),
  ('e0000000-0000-4000-8000-00000000ff01', 'e0000000-0000-4000-8000-0000000000f1', 'backtest');

\set h1 '''1111111111111111111111111111111111111111111111111111111111111111'''
\set h2 '''2222222222222222222222222222222222222222222222222222222222222222'''
\set h3 '''3333333333333333333333333333333333333333333333333333333333333333'''

-- Fabrique de relevés : position longue NQ, révision et état au choix.
create or replace function pg_temp.pos(p_rev int, p_status text, p_ext text default 't-1')
returns jsonb language sql as $$
  select jsonb_build_object(
    'external_id', p_ext, 'session_id', 's-1', 'revision', p_rev, 'status', p_status,
    'symbol', 'NQ', 'contract', 'NQH3', 'direction', 'long', 'timeframe', '1m',
    'source_timezone', 'America/New_York',
    'opened_at', '2023-03-14T13:31:00Z',
    'closed_at', case when p_status = 'closed' then '2023-03-14T13:45:00Z' end,
    'open_quantity', case when p_status = 'closed' then 0 else 1 end,
    'max_quantity', 1, 'avg_entry_price', 12000,
    'initial_stop_loss', 11990 + p_rev, 'current_stop_loss', 11990 + p_rev,
    'observed_at', '2026-11-29T10:00:00Z',
    'legs', '[{"side":"buy","quantity":1,"price":12000,"at":"2023-03-14T13:31:00Z"}]'::jsonb
  );
$$;

create or replace function pg_temp.trade(p_pnl numeric, p_ext text default 't-1')
returns jsonb language sql as $$
  select jsonb_build_object(
    'trade_date', '2023-03-14', 'symbol', 'NQ', 'direction', 'long',
    'entry_time', '09:31', 'exit_time', '09:45', 'pnl', p_pnl,
    'risk_amount', 200, 'r_multiple', round(p_pnl / 200, 4), 'risk_source', 'platform_stop',
    'source', 'backtest', 'platform', 'alltra_optimizer',
    'external_id', 'alltra_optimizer:s-1:' || p_ext,
    'review_pending', true, 'strategy', 'Other', 'notes', '', 'mistakes', '[]'::jsonb,
    'not_a_column', 'ignored'
  );
$$;

-- 1. L'interface crée une demande d'appairage sur SON compte, sans jeton.
begin;
set local role authenticated;
\o /dev/null
select set_config('tv.uid', 'e0000000-0000-4000-8000-0000000000a1', true);
\o
insert into public.platform_connections (platform, account_id, pairing_code_hash)
values ('alltra_optimizer', 'e0000000-0000-4000-8000-00000000aa01', :h1);
commit;

do $$
declare n int;
begin
  set local role authenticated;
  perform set_config('tv.uid', 'e0000000-0000-4000-8000-0000000000a1', true);
  -- Ni jeton, ni date choisis par le client.
  begin
    insert into public.platform_connections (platform, account_id, token_hash)
    values ('alltra_optimizer', 'e0000000-0000-4000-8000-00000000aa01',
            '2222222222222222222222222222222222222222222222222222222222222222');
    raise exception 'ASSERT: client chose a token hash';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.platform_connections (platform, account_id, pairing_code_hash, created_at)
    values ('alltra_optimizer', 'e0000000-0000-4000-8000-00000000aa01',
            '3333333333333333333333333333333333333333333333333333333333333333', now() + interval '1 year');
    raise exception 'ASSERT: client chose created_at';
  exception when insufficient_privilege then null;
  end;
  -- Ni modification directe (l'appairage est l'affaire du serveur).
  begin
    update public.platform_connections set token_hash = null;
    raise exception 'ASSERT: client updated a connection';
  exception when insufficient_privilege then null;
  end;
  -- Ni sur le compte d'autrui.
  begin
    insert into public.platform_connections (platform, account_id, pairing_code_hash)
    values ('alltra_optimizer', 'e0000000-0000-4000-8000-00000000bb01',
            '4444444444444444444444444444444444444444444444444444444444444444');
    raise exception 'ASSERT: A paired on an account of B';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.platform_connections;
  if n <> 1 then raise exception 'ASSERT: A sees % connections, expected 1', n; end if;
end $$;

-- 2. B ne voit ni ne supprime la connexion de A ; ne peut pas appeler l'ingestion.
do $$
declare n int;
begin
  set local role authenticated;
  perform set_config('tv.uid', 'e0000000-0000-4000-8000-0000000000b1', true);
  select count(*) into n from public.platform_connections;
  if n <> 0 then raise exception 'ASSERT: B sees % connections of A', n; end if;
  delete from public.platform_connections;
  begin
    perform public.platform_ingest_position(
      'e0000000-0000-4000-8000-0000000000b1', 'e0000000-0000-4000-8000-00000000bb01',
      'alltra_optimizer', pg_temp.pos(1, 'open'), null, null,
      '1111111111111111111111111111111111111111111111111111111111111111');
    raise exception 'ASSERT: authenticated called platform_ingest_position';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.platform_positions (user_id, account_id, platform, external_id, session_id,
      revision, status, symbol, direction, source_timezone, opened_at, observed_at)
    values (auth.uid(), 'e0000000-0000-4000-8000-00000000bb01', 'alltra_optimizer', 'x', 's', 1,
      'open', 'NQ', 'long', 'UTC', now(), now());
    raise exception 'ASSERT: authenticated wrote a position';
  exception when insufficient_privilege then null;
  end;
end $$;
do $$
declare n int;
begin
  select count(*) into n from public.platform_connections;
  if n <> 1 then raise exception 'ASSERT: B deleted the connection of A'; end if;
end $$;

-- 3. Le service d'ingestion : ouverture, doublons, clôture, correction.
set role service_role;
do $$
declare
  r jsonb;
  n int;
  v_trade text;
  v_pos record;
  a constant uuid := 'e0000000-0000-4000-8000-0000000000a1';
  acc constant uuid := 'e0000000-0000-4000-8000-00000000aa01';
begin
  -- Compte d'autrui refusé.
  begin
    perform public.platform_ingest_position(a, 'e0000000-0000-4000-8000-00000000bb01',
      'alltra_optimizer', pg_temp.pos(1, 'open'), null, null, repeat('a', 64));
    raise exception 'ASSERT: ingested on an account of another user';
  exception when check_violation then null;
  end;

  -- Ouverture : miroir écrit, AUCUN trade.
  r := public.platform_ingest_position(a, acc, 'alltra_optimizer', pg_temp.pos(1, 'open'), null, null, repeat('a', 64));
  if r->>'status' <> 'synced' then raise exception 'ASSERT: open status %', r; end if;
  select count(*) into n from public.trades where user_id = a;
  if n <> 0 then raise exception 'ASSERT: an open position wrote % trades', n; end if;

  -- Même révision rejouée : périmée, rien ne change ; le fait brut n'est pas dupliqué.
  r := public.platform_ingest_position(a, acc, 'alltra_optimizer', pg_temp.pos(1, 'open'), null, null, repeat('a', 64));
  if r->>'status' <> 'stale' then raise exception 'ASSERT: replay status %', r; end if;
  select count(*) into n from public.raw_ingest_events where user_id = a;
  if n <> 1 then raise exception 'ASSERT: % raw events after replay, expected 1', n; end if;

  -- Stop déplacé : le courant suit, l'initial reste celui de l'ouverture.
  r := public.platform_ingest_position(a, acc, 'alltra_optimizer', pg_temp.pos(2, 'open'), null, null, repeat('b', 64));
  select * into v_pos from public.platform_positions where user_id = a and external_id = 't-1';
  if v_pos.initial_stop_loss <> 11991 or v_pos.current_stop_loss <> 11992 then
    raise exception 'ASSERT: initial stop moved (% / %)', v_pos.initial_stop_loss, v_pos.current_stop_loss;
  end if;

  -- Capture d'entrée avant la clôture : rattachée à la position.
  r := public.platform_attach_screenshot(a, 'alltra_optimizer', 's-1', 't-1', a::text || '/platforms/t-1-entry.jpg');
  if r->>'status' <> 'synced' then raise exception 'ASSERT: attach status %', r; end if;
  begin
    perform public.platform_attach_screenshot(a, 'alltra_optimizer', 's-1', 't-1', 'e0000000-0000-4000-8000-0000000000b1/x.jpg');
    raise exception 'ASSERT: attached a file outside the user folder';
  exception when check_violation then null;
  end;
  r := public.platform_attach_screenshot(a, 'alltra_optimizer', 's-1', 'nope', a::text || '/x.jpg');
  if r->>'status' <> 'unknown_position' then raise exception 'ASSERT: unknown position %', r; end if;

  -- Clôture : UNE ligne, rattachée, captures d'entrée reprises, colonnes inconnues ignorées.
  r := public.platform_ingest_position(a, acc, 'alltra_optimizer', pg_temp.pos(3, 'closed'),
    pg_temp.trade(400), pg_temp.trade(400) - 'source' - 'platform' - 'external_id' - 'review_pending' - 'strategy' - 'notes' - 'mistakes',
    repeat('c', 64));
  v_trade := r->>'trade_id';
  if r->>'status' <> 'synced' or v_trade is null then raise exception 'ASSERT: close status %', r; end if;
  select count(*) into n from public.trades where user_id = a;
  if n <> 1 then raise exception 'ASSERT: % trades after close, expected 1', n; end if;
  perform 1 from public.trades
   where id = v_trade and account_id = acc and source = 'backtest' and platform = 'alltra_optimizer'
     and pnl = 400 and review_pending and screenshots = array[a::text || '/platforms/t-1-entry.jpg'];
  if not found then raise exception 'ASSERT: closed trade row is wrong'; end if;

  -- Capture de sortie : sur la position ET sur le trade, sans doublon.
  perform public.platform_attach_screenshot(a, 'alltra_optimizer', 's-1', 't-1', a::text || '/platforms/t-1-exit.jpg');
  perform public.platform_attach_screenshot(a, 'alltra_optimizer', 's-1', 't-1', a::text || '/platforms/t-1-exit.jpg');
  select coalesce(array_length(screenshots, 1), 0) into n from public.trades where id = v_trade;
  if n <> 2 then raise exception 'ASSERT: trade has % screenshots, expected 2', n; end if;

  -- Rejeu de la clôture (file rejouée après coupure) : toujours un seul trade.
  r := public.platform_ingest_position(a, acc, 'alltra_optimizer', pg_temp.pos(3, 'closed'),
    pg_temp.trade(400), pg_temp.trade(400), repeat('c', 64));
  if r->>'status' <> 'stale' or r->>'trade_id' <> v_trade then raise exception 'ASSERT: close replay %', r; end if;

  -- Le trader relit et écrit son jugement ; il ressaisit aussi le risque.
  update public.trades set strategy = 'ORB', notes = 'patient entry', review_pending = false,
    risk_amount = 100, risk_source = 'user', r_multiple = 4 where id = v_trade;

  -- Correction sur la plateforme : l'exécution change, le jugement et le risque du trader restent.
  r := public.platform_ingest_position(a, acc, 'alltra_optimizer', pg_temp.pos(4, 'closed'),
    pg_temp.trade(350), (pg_temp.trade(350) - 'source' - 'platform' - 'external_id' - 'review_pending' - 'strategy' - 'notes' - 'mistakes'),
    repeat('d', 64));
  perform 1 from public.trades
   where id = v_trade and pnl = 350 and strategy = 'ORB' and notes = 'patient entry'
     and not review_pending and risk_amount = 100 and risk_source = 'user' and r_multiple = 3.5;
  if not found then raise exception 'ASSERT: edit after close overwrote the trader (or R not recomputed)'; end if;

  -- Suppression à la source : le miroir le dit, le journal garde le trade.
  r := public.platform_ingest_position(a, acc, 'alltra_optimizer', pg_temp.pos(5, 'deleted'), null, null, repeat('e', 64));
  select count(*) into n from public.trades where id = v_trade;
  if n <> 1 then raise exception 'ASSERT: source deletion removed the journal trade'; end if;
  select status into v_pos from public.platform_positions where user_id = a and external_id = 't-1';
  if v_pos.status <> 'deleted' then raise exception 'ASSERT: position not marked deleted'; end if;

  -- Une seconde position : le trader supprime son trade, une correction ne le ressuscite pas.
  perform public.platform_ingest_position(a, acc, 'alltra_optimizer', pg_temp.pos(1, 'closed', 't-2'),
    pg_temp.trade(-200, 't-2'), pg_temp.trade(-200, 't-2'), repeat('f', 64));
  delete from public.trades where external_id = 'alltra_optimizer:s-1:t-2';
  r := public.platform_ingest_position(a, acc, 'alltra_optimizer', pg_temp.pos(2, 'closed', 't-2'),
    pg_temp.trade(-210, 't-2'), pg_temp.trade(-210, 't-2'), repeat('0', 64));
  if r->>'status' <> 'trade_dismissed' then raise exception 'ASSERT: dismissed trade status %', r; end if;
  select count(*) into n from public.trades where external_id = 'alltra_optimizer:s-1:t-2';
  if n <> 0 then raise exception 'ASSERT: a trade deleted by the trader came back'; end if;

  -- Contrainte : une plateforme implique un backtest.
  begin
    insert into public.trades (user_id, trade_date, symbol, source, platform)
    values (a, '2023-03-14', 'NQ', 'broker', 'alltra_optimizer');
    raise exception 'ASSERT: a platform trade labelled as broker was accepted';
  exception when check_violation then null;
  end;
end $$;

-- 4. Offre gratuite à sa limite mensuelle : le miroir reste, aucun trade.
do $$
declare
  r jsonb;
  n int;
  f constant uuid := 'e0000000-0000-4000-8000-0000000000f1';
  acc constant uuid := 'e0000000-0000-4000-8000-00000000ff01';
begin
  insert into public.trades (user_id, account_id, trade_date, symbol)
  select f, acc, '2023-03-14', 'NQ' from generate_series(1, 10);
  r := public.platform_ingest_position(f, acc, 'alltra_optimizer', pg_temp.pos(1, 'closed'),
    pg_temp.trade(100), pg_temp.trade(100), repeat('a', 64));
  if r->>'status' <> 'plan_limit' then raise exception 'ASSERT: plan limit status %', r; end if;
  select count(*) into n from public.platform_positions where user_id = f and status = 'closed';
  if n <> 1 then raise exception 'ASSERT: plan limit rolled back the position mirror'; end if;
  select count(*) into n from public.trades where user_id = f and platform is not null;
  if n <> 0 then raise exception 'ASSERT: plan limit still wrote a platform trade'; end if;
end $$;
reset role;

-- 5. Lecture : A voit ses positions, B rien.
do $$
declare n int;
begin
  set local role authenticated;
  perform set_config('tv.uid', 'e0000000-0000-4000-8000-0000000000b1', true);
  select count(*) into n from public.platform_positions;
  if n <> 0 then raise exception 'ASSERT: B sees % positions of A', n; end if;
  perform set_config('tv.uid', 'e0000000-0000-4000-8000-0000000000a1', true);
  select count(*) into n from public.platform_positions;
  if n <> 2 then raise exception 'ASSERT: A sees % positions, expected 2', n; end if;
end $$;

-- 6. N'importe quel site : un nom d'hôte est une plateforme, une connexion
--    générique porte `web` ; un nom arbitraire ou dangereux est refusé.
set role service_role;
do $$
declare
  r jsonb;
  a constant uuid := 'e0000000-0000-4000-8000-0000000000a1';
  acc constant uuid := 'e0000000-0000-4000-8000-00000000aa01';
begin
  r := public.platform_ingest_position(a, acc, 'app.example-replay.com',
    pg_temp.pos(1, 'closed', 'site-1'),
    pg_temp.trade(50, 'site-1') || '{"platform":"app.example-replay.com","external_id":"app.example-replay.com:s-1:site-1"}',
    null, repeat('9', 64));
  if r->>'status' <> 'synced' or r->>'trade_id' is null then raise exception 'ASSERT: any-site ingest %', r; end if;
  perform 1 from public.trades where id = r->>'trade_id' and platform = 'app.example-replay.com' and source = 'backtest';
  if not found then raise exception 'ASSERT: any-site trade not written'; end if;
  begin
    insert into public.trades (user_id, trade_date, symbol, source, platform)
    values (a, '2023-03-14', 'NQ', 'backtest', 'Bad Site; drop');
    raise exception 'ASSERT: an invalid platform name was accepted';
  exception when check_violation then null;
  end;
  insert into public.platform_connections (user_id, platform, account_id) values (a, 'web', acc);
  begin
    insert into public.platform_connections (user_id, platform, account_id) values (a, 'tradovate', acc);
    raise exception 'ASSERT: unknown connection platform accepted';
  exception when check_violation then null;
  end;
end $$;
reset role;

-- 7. Publication temps réel.
do $$
begin
  if (select count(*) from pg_publication_tables
      where pubname = 'supabase_realtime' and tablename in ('platform_connections', 'platform_positions')) <> 2 then
    raise exception 'ASSERT: platform tables are not published for realtime';
  end if;
end $$;
\echo 'PLATFORMS OK — isolation, révisions, clôture unique, jugement intact, captures'
