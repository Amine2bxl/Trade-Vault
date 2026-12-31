-- L'OFFRE GRATUITE N'A PLUS DE PLAFOND DE TRADES (saisie comme import).
--
-- Le déclencheur est retiré ; ses fonctions restent, sans effet. L'offre
-- gratuite se distingue désormais par UN compte de trading : cette limite se
-- compte donc sous verrou, sinon deux créations simultanées passaient.
--
-- Aucune ligne n'est modifiée, aucun abonnement touché.
-- Retour arrière : recréer le déclencheur
--   create trigger trades_enforce_quota before insert on public.trades
--     for each row execute function public.enforce_trade_quota();
-- et rejouer `enforce_account_quota` depuis
-- `20260829090000_billing_and_quota_hardening.sql`.

drop trigger if exists trades_enforce_quota on public.trades;

create or replace function public.enforce_account_quota()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_tier  text;
  v_limit int;
  v_used  int;
begin
  v_tier := public.effective_tier(new.user_id);
  v_limit := case v_tier when 'free' then 1 when 'pro' then 3 else null end;
  if v_limit is null then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('account_quota:' || new.user_id::text, 0));

  select count(*)::int into v_used from public.accounts where user_id = new.user_id;

  if v_used >= v_limit then
    raise exception 'PLAN_LIMIT_ACCOUNTS: account limit reached for this plan'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_account_quota() from public, anon, authenticated;
