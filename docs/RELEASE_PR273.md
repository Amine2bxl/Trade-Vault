# Mise en production de la PR 273

Préparée le 2026-12-29. **Rien n'est appliqué.** Chaque étape marquée « accord » attend un oui explicite du propriétaire.

- Code : PR 273, sur `main` à `e5467b62` (PR 274). Depuis le 2026-12-29, elle contient aussi la refonte
  visuelle et le travail de `feat/tradevault-global` (choix du propriétaire). Aucune migration ajoutée.
- La tête de la PR bouge encore : la relever, et vérifier sa CI, juste avant de fusionner.
- Base : quatre migrations, dans cet ordre.
  1. `20261223090000_access_hardening.sql`
  2. `20261223150000_example_trades_quota.sql`
  3. `20261223180000_activation_cohorts.sql`
  4. `20261228120000_unlimited_free_trades.sql`

## Ordre

La base d'abord, le code ensuite. Le code en ligne aujourd'hui fonctionne avec la base migrée ; le nouveau code sans la quatrième migration annoncerait l'illimité alors que la base bloque encore à dix trades par mois.

### 1. Sauvegarde (propriétaire)

Le mot de passe de la base est demandé par la commande ; il ne se colle ni dans un fichier, ni dans une conversation. L'adresse se copie dans Supabase, bouton **Connect**, « Session pooler », sans le mot de passe.

```bash
brew install libpq
```

```bash
mkdir -p ~/Sauvegardes-TradeVault && chmod 700 ~/Sauvegardes-TradeVault
```

```bash
/opt/homebrew/opt/libpq/bin/pg_dump "ADRESSE_SESSION_POOLER" -W -Fc -n public -n auth -n storage -f ~/Sauvegardes-TradeVault/avant-pr273.dump
```

Contrôle, qui doit lister des lignes `TABLE DATA public trades` et `TABLE DATA auth users` :

```bash
/opt/homebrew/opt/libpq/bin/pg_restore --list ~/Sauvegardes-TradeVault/avant-pr273.dump | grep "TABLE DATA"
```

Le fichier contient les données des utilisateurs et les empreintes de leurs mots de passe : hors du dépôt, jamais envoyé, effacé quand il ne sert plus. Les images des captures n'y sont pas ; aucune migration n'y touche.

### 2. Migrations (accord)

Une par une, dans l'ordre, chacune précédée de `set local lock_timeout = '5s';` : si une table est occupée, la migration échoue et s'annule au lieu de bloquer l'application. On s'arrête à la première erreur.

Contrôle après les quatre :

```sql
select
  (select count(*) from pg_policies where schemaname = 'public'
     and (qual ~ '(?<!SELECT )auth\.uid\(\)' or with_check ~ '(?<!SELECT )auth\.uid\(\)')) as a_reecrire,   -- 0
  (select count(*) from pg_policies where schemaname = 'public')                              as politiques,   -- 151
  (select count(*) from pg_trigger where tgname = 'trades_enforce_quota')                     as plafond,      -- 0
  (select count(*) from pg_proc where proname = 'activation_cohorts')                         as activation,   -- 1
  (select count(*) from public.trades)                                                        as trades;       -- au moins autant qu'avant
```

### 3. Fusion (accord)

Relever la tête avec `gh pr view 273 --json headRefOid,mergeStateStatus`, vérifier que sa CI est verte et que c'est bien elle qui a été validée sur la préversion, puis fusionner avec `--match-head-commit <cette tête>`. Vercel met en ligne tout seul.

### 4. Contrôles en ligne

- `/`, `/fr`, `/pricing`, `/mistake-cost`, `/fr/cout-erreurs` répondent 200 ; `/api/platforms/trades` sans jeton répond 401.
- CI de `main` verte, aucune nouvelle erreur dans Vercel pendant 30 minutes.
- Avec un vrai compte (propriétaire) : se connecter, ajouter un trade, le modifier, importer un CSV, ouvrir Statistiques.

## Retour arrière

**Le code seul suffit dans la plupart des cas.** Dans Vercel, remettre en ligne le déploiement `dpl_A9hkyrMt5m3ZLGHnnesVmfLEnNDk` (`e5467b62`). L'ancien code fonctionne avec la base migrée.

**La base, seulement si une écriture légitime est refusée.** Ce script retire les nouvelles règles et remet le plafond de dix trades. Il ne touche à aucune ligne. Il laisse les index, les droits retirés et les politiques réécrites, qui ont le même sens qu'avant.

```sql
begin;
do $$
declare p record;
begin
  for p in select tablename, policyname from pg_policies
           where schemaname = 'public' and policyname ~ '_(insert|update)_account_owned$'
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
drop policy if exists push_subscriptions_update_own on public.push_subscriptions;

create or replace function public.count_trades_in_month(p_user_id uuid, p_month text)
returns integer language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if auth.uid() is not null and p_user_id is distinct from auth.uid() then
    raise exception 'FORBIDDEN: count_trades_in_month is limited to the calling user'
      using errcode = 'insufficient_privilege';
  end if;
  return (
    select count(*)::int from public.trades
    where user_id = p_user_id and to_char(trade_date::date, 'YYYY-MM') = p_month
  );
end;
$function$;

drop trigger if exists trades_enforce_quota on public.trades;
create trigger trades_enforce_quota before insert on public.trades
  for each row execute function public.enforce_trade_quota();
commit;
```

**La sauvegarde, en dernier recours.** La restaurer efface tout ce qui a été saisi depuis : jamais pour un simple défaut d'affichage.

## Ce qui a été vérifié

- Répétition sur un Postgres 17 jetable, construit avec les migrations du dépôt. Ses 126 politiques d'accès sont identiques à celles de la production, comparées table par table (42 tables). `discipline_days` et `replay_sessions`, absentes des migrations rejouées, y sont réduites à leurs colonnes de rattachement.
- Les quatre migrations passent, et repassent une seconde fois. Aucune ligne modifiée. Les 126 politiques gardent le même sens ; 25 s'ajoutent.
- Avant et après : chacun lit et écrit ses trades, ne voit pas ceux des autres. Après : un trade ne se rattache plus au compte d'un autre, un visiteur n'écrit plus rien, un compte gratuit dépasse dix trades.
- Le script de retour arrière passe, et le plafond revient.
- Production, en lecture seule : aucune ligne rattachée au compte d'un autre dans les douze tables concernées, donc aucune modification légitime ne sera refusée pour cette raison.
- Avant l'ajout de la refonte (`da29312e`), PR 273 fusionnée localement avec `main` : typecheck, lint (0 erreur), build, 2 569 tests. CI de la PR verte, tests SQL compris (Postgres 16).
- Avec la refonte : voir [`QA_REPORT.md`](QA_REPORT.md).

## Pas vérifié

- Les migrations sur la vraie base, la restauration de la sauvegarde.
- Un parcours connecté avec un vrai compte sur le nouveau code.

## Après la mise en ligne

- E-mails et tâches planifiées restent éteints : `CRON_SECRET`, `RESEND_API_KEY` et `EMAIL_FROM` manquent dans Vercel. Même avec `CRON_SECRET`, une tâche tourne à blanc tant que `CRON_TASKS` et `CRON_ALLOW` ne l'ouvrent pas.
- Régénérer `src/integrations/supabase/types.ts`.
- Ajouter au dépôt la définition de `discipline_days` et `replay_sessions`, créées en production sans migration rejouable.
