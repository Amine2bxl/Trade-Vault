-- Trace des tâches planifiées — `20261222120000_cron_runs.sql`.
-- Le rôle de service écrit ; ni un visiteur ni un compte connecté ne lit.
set role service_role;
insert into public.cron_runs (task, mode, status, duration_ms, result)
values ('lifecycle-emails', 'dry', 'ok', 12, '{"wouldSend": 0}');
reset role;

do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    begin
      execute format('set local role %I', r);
      perform 1 from public.cron_runs;
      raise exception 'cron_runs lisible par %', r;
    exception when insufficient_privilege then
      null;
    end;
    reset role;
  end loop;

  begin
    insert into public.cron_runs (task, mode, status) values ('x', 'live', 'ok');
    raise exception 'un mode inconnu est accepté';
  exception when check_violation then
    null;
  end;
end $$;
