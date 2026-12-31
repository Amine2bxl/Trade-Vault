-- TRACE DES TÂCHES PLANIFIÉES.
--
-- Une ligne par passage : tâche, mode (réel, à blanc, coupée), heure, durée,
-- compteurs, erreur. Lue par la page d'état réservée aux administrateurs, à
-- travers le serveur seulement. Aucune donnée personnelle : des nombres.
--
-- Additif : une table neuve, aucune autre modifiée. RLS active sans politique,
-- donc invisible pour les clients ; seul le rôle de service la lit et l'écrit.
-- Retour arrière : `drop table public.cron_runs;`

create table if not exists public.cron_runs (
  id          bigint generated always as identity primary key,
  task        text not null check (char_length(task) between 1 and 60),
  mode        text not null check (mode in ('on', 'dry', 'off')),
  status      text not null check (status in ('ok', 'error', 'skipped')),
  started_at  timestamptz not null default now(),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  result      jsonb not null default '{}'::jsonb check (pg_column_size(result) <= 8192),
  error       text check (error is null or char_length(error) <= 500)
);

create index if not exists cron_runs_started_idx on public.cron_runs (started_at desc);
create index if not exists cron_runs_task_idx on public.cron_runs (task, started_at desc);

alter table public.cron_runs enable row level security;
revoke all on public.cron_runs from anon, authenticated;
grant select, insert, delete on public.cron_runs to service_role;
