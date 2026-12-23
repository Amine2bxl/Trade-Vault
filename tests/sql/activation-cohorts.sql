-- Mesure d'activation — `20261223180000_activation_cohorts.sql`.
begin;

delete from public.trades;
delete from public.subscriptions;
delete from public.profiles;

insert into auth.users (id, email)
  select ('ac000000-0000-4000-8000-00000000000' || i)::uuid, 'activation' || i || '@test.local'
  from generate_series(1, 4) i;
insert into public.profiles (id) select id from auth.users where email like 'activation%'
  on conflict (id) do nothing;
-- Quatre inscrits il y a dix jours, dont deux ont fini l'accueil.
update public.profiles set created_at = now() - interval '10 days', onboarded_at = null;
update public.profiles set onboarded_at = now()
  where id::text ~ '[12]$';

-- 1 : cinq vrais trades, le dernier aujourd'hui, et un abonnement payé.
insert into public.trades (id, user_id, trade_date, created_at)
  select 'ac1-' || i, 'ac000000-0000-4000-8000-000000000001', current_date,
         now() - make_interval(days => 5 - i)
  from generate_series(1, 5) i;
insert into public.subscriptions (user_id, plan, status, source)
  values ('ac000000-0000-4000-8000-000000000001', 'pro_monthly', 'active', 'stripe')
  on conflict (user_id) do update set plan = 'pro_monthly', status = 'active', source = 'stripe';
-- 2 : un seul vrai trade, le premier jour. Un accès offert n'est pas un paiement.
insert into public.trades (id, user_id, trade_date, created_at)
  values ('ac2-1', 'ac000000-0000-4000-8000-000000000002', current_date, now() - interval '10 days');
insert into public.subscriptions (user_id, plan, status, source)
  values ('ac000000-0000-4000-8000-000000000002', 'elite_yearly', 'active', 'comp')
  on conflict (user_id) do update set plan = 'elite_yearly', status = 'active', source = 'comp';
-- 3 : des exemples seulement. 4 : rien.
insert into public.trades (id, user_id, trade_date, is_example)
  values ('ac3-1', 'ac000000-0000-4000-8000-000000000003', current_date, true);

do $$
declare
  c record;
  r text;
begin
  select * into strict c from public.activation_cohorts(12);
  if (c.signups, c.onboarded, c.first_trade, c.five_trades, c.still_active, c.paying)
     is distinct from (4, 2, 2, 1, 1, 1) then
    raise exception 'ASSERT: cohorte inattendue %', c;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'public.activation_cohorts(integer)', 'execute') then
      raise exception 'ASSERT: activation_cohorts exécutable par %', r;
    end if;
  end loop;
end $$;

rollback;
