-- DROITS, PROPRIÉTÉ DES COMPTES ET COÛT DES POLITIQUES.
--
-- Rien n'est retiré à l'utilisateur : chacun lit et écrit ses lignes comme
-- avant. Cette migration pose des garde-fous sous la RLS et réduit son coût.
-- Rejouable. Aucune donnée modifiée.
--
-- Retour arrière : les politiques `*_account_owned` et
-- `push_subscriptions_update_own` se suppriment par `drop policy`, les index
-- par `drop index`, les droits se redonnent par `grant`.

set search_path = public;

-- ── 1. `auth.uid()` évalué une fois par requête, pas une fois par ligne ─────
-- Même condition, enveloppée dans une sous-requête : Postgres en fait une
-- constante de la requête. Voir la documentation Supabase, « RLS performance ».
do $$
declare
  p record;
  v_qual  text;
  v_check text;
  v_bare  constant text := '(?<!SELECT )auth\.uid\(\)';
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (qual ~ v_bare or with_check ~ v_bare)
  loop
    v_qual  := regexp_replace(p.qual, v_bare, '(select auth.uid())', 'g');
    v_check := regexp_replace(p.with_check, v_bare, '(select auth.uid())', 'g');
    execute format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
      || case when v_qual  is null then '' else ' using (' || v_qual || ')' end
      || case when v_check is null then '' else ' with check (' || v_check || ')' end;
  end loop;
end $$;

-- ── 2. Une ligne ne se rattache qu'à un compte de son propriétaire ──────────
-- Politiques RESTRICTIVES : elles s'ajoutent à celles qui vérifient déjà
-- `user_id`, sans les remplacer. `owns_account(null)` rend vrai.
do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('trades', 'account_id'),
      ('missed_opportunities', 'account_id'),
      ('trading_sessions', 'account_id'),
      ('goal_plans', 'account_id'),
      ('replay_sessions', 'account_id'),
      ('simulation_scenarios', 'account_id'),
      ('import_batches', 'account_id'),
      ('research_notes', 'account_id'),
      ('progress_experiments', 'account_id'),
      ('broker_accounts', 'account_id'),
      ('broker_connections', 'default_account_id'),
      ('profiles', 'active_account_id')
    ) as v(tbl, col)
  loop
    continue when not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t.tbl and column_name = t.col
    );
    execute format('drop policy if exists %I on public.%I', t.tbl || '_insert_account_owned', t.tbl);
    execute format('drop policy if exists %I on public.%I', t.tbl || '_update_account_owned', t.tbl);
    execute format(
      'create policy %I on public.%I as restrictive for insert to authenticated with check (public.owns_account(%I))',
      t.tbl || '_insert_account_owned', t.tbl, t.col);
    execute format(
      'create policy %I on public.%I as restrictive for update to authenticated using (true) with check (public.owns_account(%I))',
      t.tbl || '_update_account_owned', t.tbl, t.col);
  end loop;
end $$;

-- ── 3. Réactiver les notifications sur un appareil déjà connu ───────────────
-- L'application enregistre l'appareil par « insérer ou mettre à jour » : sans
-- politique de mise à jour, le second enregistrement était refusé.
do $$
begin
  if to_regclass('public.push_subscriptions') is not null then
    drop policy if exists push_subscriptions_update_own on public.push_subscriptions;
    create policy push_subscriptions_update_own on public.push_subscriptions
      for update to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;
end $$;

-- ── 4. Les droits que personne n'utilise ────────────────────────────────────
-- La RLS ne couvre pas TRUNCATE ; REFERENCES et TRIGGER n'ont pas d'usage côté
-- client. Un visiteur non connecté n'écrit nulle part.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
revoke insert, update, delete on all tables in schema public from anon;
alter default privileges in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;
alter default privileges in schema public
  revoke insert, update, delete on tables from anon;

-- Tables tenues par le serveur seul : déjà sans politique, donc sans ligne
-- visible. Le droit de table suit.
do $$
declare
  t text;
begin
  foreach t in array array[
    '_migration_history_backup_20260806', 'ai_rate_limits', 'comp_grants',
    'economic_calendar_backfill', 'email_log', 'processed_webhook_events',
    'promo_codes', 'promo_redemptions'
  ] loop
    if to_regclass('public.' || quote_ident(t)) is not null then
      execute format('revoke all on public.%I from anon, authenticated', t);
    end if;
  end loop;
end $$;

-- Le recalibrage d'un compte demande d'être connecté.
do $$
declare
  f regprocedure;
begin
  for f in
    select oid::regprocedure from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname in ('recalibrate_account', 'recalibrate_account_trades')
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- ── 5. Le compteur de quota n'accepte que ses propres portées ───────────────
create or replace function public.consume_ai_quota_scoped(
  p_scope text, p_limit integer, p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_window timestamptz;
  v_count  int;
begin
  if p_scope is null or p_scope not in ('hourly', 'daily', 'tts') then
    raise exception 'unknown quota scope' using errcode = 'invalid_parameter_value';
  end if;
  if p_window_seconds is null or p_window_seconds not in (3600, 86400) then
    raise exception 'unknown quota window' using errcode = 'invalid_parameter_value';
  end if;
  if auth.uid() is null then
    return true;
  end if;
  v_window := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds
  );
  insert into public.ai_rate_limits (user_id, scope, window_start, count)
  values (auth.uid(), p_scope, v_window, 1)
  on conflict (user_id, scope, window_start)
  do update set count = public.ai_rate_limits.count + 1
  returning count into v_count;
  return v_count <= p_limit;
end;
$function$;
revoke execute on function public.consume_ai_quota_scoped(text, integer, integer) from public, anon;
grant execute on function public.consume_ai_quota_scoped(text, integer, integer) to authenticated, service_role;

-- ── 6. Les clés étrangères sans index ───────────────────────────────────────
-- Sans eux, supprimer un compte ou un utilisateur relit ces tables en entier.
do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('agent_proposals', 'pattern_id'),
      ('broker_accounts', 'account_id'),
      ('broker_connections', 'default_account_id'),
      ('capture_items', 'account_id'),
      ('capture_items', 'missed_id'),
      ('detected_patterns', 'cluster_id'),
      ('goal_plans', 'account_id'),
      ('import_batches', 'account_id'),
      ('mistake_taxonomy', 'cluster_id'),
      ('platform_connections', 'account_id'),
      ('platform_positions', 'account_id'),
      ('platform_positions', 'trade_id'),
      ('profiles', 'active_account_id'),
      ('progress_experiments', 'account_id'),
      ('progress_experiments', 'supersedes'),
      ('promo_redemptions', 'user_id'),
      ('raw_ingest_events', 'account_id'),
      ('replay_sessions', 'account_id'),
      ('research_note_results', 'user_id'),
      ('research_notes', 'account_id'),
      ('simulation_scenarios', 'account_id'),
      ('trading_sessions', 'account_id')
    ) as v(tbl, col)
  loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t.tbl and column_name = t.col
    ) then
      execute format('create index if not exists %I on public.%I (%I)',
        t.tbl || '_' || t.col || '_fk_idx', t.tbl, t.col);
    end if;
  end loop;
end $$;

reset search_path;
