-- LES TRADES D'EXEMPLE NE COMPTENT PLUS DANS LE QUOTA GRATUIT.
--
-- L'accueil peut insérer trois trades fictifs : ils prenaient trois des dix
-- trades mensuels d'un compte gratuit. Trois au plus sont ignorés par mois : un
-- client qui marquerait tous ses trades « exemple » reste limité. Même règle
-- côté application (`FREE_EXAMPLE_TRADES`, `src/app/utils/planLimits.ts`).
--
-- Additif : la fonction garde sa signature, son garde-fou et ses droits.
-- Retour arrière : rejouer `count_trades_in_month` depuis
-- `20261030220000_restrict_cross_tenant_functions.sql` et `enforce_trade_quota`
-- depuis `20260829090000_billing_and_quota_hardening.sql`.

create or replace function public.count_trades_in_month(p_user_id uuid, p_month text)
returns int
language plpgsql
stable
security definer set search_path = public
as $$
begin
  if auth.uid() is not null and p_user_id is distinct from auth.uid() then
    raise exception 'FORBIDDEN: count_trades_in_month is limited to the calling user'
      using errcode = 'insufficient_privilege';
  end if;
  return (
    select (count(*) - least(count(*) filter (where is_example), 3))::int
    from public.trades
    where user_id = p_user_id
      and to_char(trade_date::date, 'YYYY-MM') = p_month
  );
end;
$$;

revoke all on function public.count_trades_in_month(uuid, text) from public, anon;
grant execute on function public.count_trades_in_month(uuid, text) to authenticated, service_role;

-- LE QUOTA COMPTE SOUS VERROU.
--
-- Deux insertions simultanées comptaient chacune sans voir l'autre et passaient
-- toutes les deux (un import écrit ses lignes en parallèle). Un seul verrou par
-- utilisateur, tenu jusqu'à la fin de la transaction : pas un par mois, sinon
-- deux lots touchant les mêmes mois dans un autre ordre se bloqueraient l'un
-- l'autre. Les offres payantes sortent avant et n'attendent jamais.
create or replace function public.enforce_trade_quota()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_tier  text;
  v_limit int;
  v_used  int;
begin
  -- Un UPSERT passe aussi ici quand le trade existe : modifier n'est pas créer.
  if exists (select 1 from public.trades where id = new.id) then
    return new;
  end if;

  v_tier := public.effective_tier(new.user_id);
  v_limit := case v_tier when 'free' then 10 else null end;
  if v_limit is null then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('trade_quota:' || new.user_id::text, 0));

  select public.count_trades_in_month(new.user_id, to_char(new.trade_date::date, 'YYYY-MM'))
    into v_used;

  if v_used >= v_limit then
    raise exception 'PLAN_LIMIT_TRADES: monthly trade limit reached for this plan'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_trade_quota() from public, anon, authenticated;
