-- Droits, propriété des comptes, quota — `20261223090000_access_hardening.sql`.
begin;

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-0000000000a1', 'hard-a@test.local'),
  ('b0000000-0000-4000-8000-0000000000b1', 'hard-b@test.local')
on conflict do nothing;
insert into public.accounts (id, user_id, name) values
  ('a0000000-0000-4000-8000-0000000000a2', 'a0000000-0000-4000-8000-0000000000a1', 'A'),
  ('b0000000-0000-4000-8000-0000000000b2', 'b0000000-0000-4000-8000-0000000000b1', 'B');

-- Le socle ne pose pas la RLS de `trades` : on la pose comme en production.
alter table public.trades enable row level security;
drop policy if exists harness_trades_own on public.trades;
create policy harness_trades_own on public.trades
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.trades to authenticated;

set local role authenticated;
set local tv.uid = 'a0000000-0000-4000-8000-0000000000a1';

do $$
declare
  n int;
begin
  -- Son compte, ou aucun compte : accepté.
  insert into public.trades (id, user_id, account_id, trade_date) values
    ('hard-1', 'a0000000-0000-4000-8000-0000000000a1', 'a0000000-0000-4000-8000-0000000000a2', '2026-12-01'),
    ('hard-2', 'a0000000-0000-4000-8000-0000000000a1', null, '2026-12-01');

  -- Le compte d'un autre : refusé à l'écriture et au déplacement.
  begin
    insert into public.trades (id, user_id, account_id, trade_date) values
      ('hard-3', 'a0000000-0000-4000-8000-0000000000a1', 'b0000000-0000-4000-8000-0000000000b2', '2026-12-01');
    raise exception 'trade rattaché au compte d''un autre';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.trades set account_id = 'b0000000-0000-4000-8000-0000000000b2' where id = 'hard-1';
    raise exception 'trade déplacé vers le compte d''un autre';
  exception when insufficient_privilege then null;
  end;

  update public.trades set pnl = 12 where id = 'hard-1';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'la mise à jour de son propre trade est bloquée'; end if;

  -- Quota : portées et fenêtres connues seulement.
  if not public.consume_ai_quota_scoped('tts', 5, 3600) then
    raise exception 'premier jeton refusé';
  end if;
  begin
    perform public.consume_ai_quota_scoped('autre', 5, 3600);
    raise exception 'portée inconnue acceptée';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.consume_ai_quota_scoped('tts', 5, 0);
    raise exception 'fenêtre nulle acceptée';
  exception when invalid_parameter_value then null;
  end;
end $$;

reset role;

do $$
declare
  r record;
begin
  for r in
    select c.relname, g.role, p.privilege
    from pg_class c
    cross join (values ('anon'), ('authenticated')) g(role)
    cross join (values ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(privilege)
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and has_table_privilege(g.role, c.oid, p.privilege)
  loop
    raise exception '% garde % sur %', r.role, r.privilege, r.relname;
  end loop;

  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and has_table_privilege('anon', c.oid, 'INSERT, UPDATE, DELETE')
  loop
    raise exception 'un visiteur peut écrire dans %', r.relname;
  end loop;

  if has_table_privilege('authenticated', 'public.ai_rate_limits', 'SELECT') then
    raise exception 'ai_rate_limits reste ouverte aux clients';
  end if;

  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and (qual ~ '(?<!SELECT )auth\.uid\(\)' or with_check ~ '(?<!SELECT )auth\.uid\(\)')
  loop
    raise exception 'auth.uid() évalué par ligne : %.%', r.tablename, r.policyname;
  end loop;
end $$;

rollback;
