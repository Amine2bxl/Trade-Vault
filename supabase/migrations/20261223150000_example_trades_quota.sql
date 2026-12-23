-- LES TRADES D'EXEMPLE NE COMPTENT PLUS DANS LE QUOTA GRATUIT.
--
-- L'accueil peut insérer trois trades fictifs : ils prenaient trois des dix
-- trades mensuels d'un compte gratuit. Trois au plus sont ignorés par mois : un
-- client qui marquerait tous ses trades « exemple » reste limité. Même règle
-- côté application (`FREE_EXAMPLE_TRADES`, `src/app/utils/planLimits.ts`).
--
-- Additif : la fonction garde sa signature, son garde-fou et ses droits.
-- Retour arrière : rejouer `count_trades_in_month` depuis
-- `20261030220000_restrict_cross_tenant_functions.sql`.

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
