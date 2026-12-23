-- Trades d'exemple et quota — `20261223150000_example_trades_quota.sql`.
begin;

insert into auth.users (id, email) values
  ('e0000000-0000-4000-8000-0000000000e1', 'example@test.local') on conflict do nothing;

do $$
declare
  u constant uuid := 'e0000000-0000-4000-8000-0000000000e1';
begin
  insert into public.trades (id, user_id, trade_date, is_example)
    select 'ex-' || i, u, '2026-12-02', true from generate_series(1, 3) i;
  insert into public.trades (id, user_id, trade_date)
    select 'real-' || i, u, '2026-12-03' from generate_series(1, 10) i;
  if public.count_trades_in_month(u, '2026-12') <> 10 then
    raise exception 'ASSERT: les trois exemples comptent encore';
  end if;

  -- Le onzième vrai trade est refusé…
  begin
    insert into public.trades (id, user_id, trade_date) values ('real-11', u, '2026-12-03');
    raise exception 'ASSERT: le onzième trade est passé';
  exception when check_violation then null;
  end;
  -- … et le marquer « exemple » ne contourne pas la limite.
  begin
    insert into public.trades (id, user_id, trade_date, is_example)
      values ('ex-4', u, '2026-12-03', true);
    raise exception 'ASSERT: un quatrième exemple contourne le quota';
  exception when check_violation then null;
  end;
end $$;

rollback;
