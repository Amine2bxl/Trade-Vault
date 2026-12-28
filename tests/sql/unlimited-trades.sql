-- Offre gratuite sans plafond de trades — `20261228120000_unlimited_free_trades.sql`.
begin;

insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-0000000000f1', 'unlimited@test.local') on conflict do nothing;

do $$
declare
  u constant uuid := 'f0000000-0000-4000-8000-0000000000f1';
  refused boolean := false;
begin
  if public.effective_tier(u) <> 'free' then
    raise exception 'ASSERT: le compte de test doit être gratuit';
  end if;

  -- Un historique complet entre d'un coup, tout dans le même mois.
  insert into public.trades (id, user_id, trade_date)
    select 'free-' || i, u, '2026-12-03' from generate_series(1, 500) i;
  if (select count(*) from public.trades where user_id = u) <> 500 then
    raise exception 'ASSERT: un compte gratuit reste plafonné';
  end if;

  -- La limite de comptes, elle, tient toujours.
  insert into public.accounts (user_id, name) values (u, 'Principal');
  begin
    insert into public.accounts (user_id, name) values (u, 'Second');
  exception when check_violation then
    refused := sqlerrm like 'PLAN_LIMIT_ACCOUNTS%';
  end;
  if not refused then
    raise exception 'ASSERT: un compte gratuit crée un second compte de trading';
  end if;
end $$;

rollback;
