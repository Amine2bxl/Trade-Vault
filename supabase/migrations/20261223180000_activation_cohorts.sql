-- MESURE D'ACTIVATION, par semaine d'inscription.
--
-- Répond à une question : que deviennent les inscrits ? Des nombres seulement,
-- calculés sur les tables existantes : ni adresse, ni nom, ni identifiant ne
-- sort de la fonction, et aucun traceur n'est ajouté dans le navigateur.
--
-- Additif : une fonction neuve, aucune table modifiée. Réservée au rôle de
-- service ; la page `/dev/growth` passe par une server function qui exige une
-- adresse de `ADMIN_EMAILS`.
-- Retour arrière : `drop function public.activation_cohorts(integer);`

create or replace function public.activation_cohorts(p_weeks integer default 12)
returns table (
  week         date,
  signups      integer,
  onboarded    integer,
  first_trade  integer,
  five_trades  integer,
  still_active integer,
  paying       integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    date_trunc('week', p.created_at at time zone 'UTC')::date,
    count(*)::integer,
    count(p.onboarded_at)::integer,
    count(*) filter (where t.real_trades >= 1)::integer,
    count(*) filter (where t.real_trades >= 5)::integer,
    -- Encore là : un vrai trade saisi plus de sept jours après l'inscription.
    count(*) filter (where t.last_at >= p.created_at + interval '7 days')::integer,
    count(*) filter (
      where exists (
        select 1 from public.subscriptions s
        where s.user_id = p.id and s.plan <> 'free' and s.status = 'active'
          and s.source in ('stripe', 'crypto')
      )
    )::integer
  from public.profiles p
  left join lateral (
    select count(*) as real_trades, max(x.created_at) as last_at
    from public.trades x
    where x.user_id = p.id and not coalesce(x.is_example, false)
  ) t on true
  where p.created_at >= date_trunc('week', now() at time zone 'UTC') at time zone 'UTC'
        - make_interval(weeks => least(greatest(coalesce(p_weeks, 12), 1), 104) - 1)
  group by 1
  order by 1 desc
$$;

revoke all on function public.activation_cohorts(integer) from public, anon, authenticated;
grant execute on function public.activation_cohorts(integer) to service_role;
