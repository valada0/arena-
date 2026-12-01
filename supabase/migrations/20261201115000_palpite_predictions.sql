begin;

-- Store private predictions and expose only the aggregate Palpite leaderboard.
create table if not exists public.palpite_predictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  championship_id text not null references public.championships (id) on delete cascade,
  game_id text not null,
  prediction text not null check (prediction in ('team_a', 'draw', 'team_b')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, championship_id, game_id)
);

alter table public.palpite_predictions enable row level security;
revoke all on public.palpite_predictions from anon, authenticated, public;
grant select on public.palpite_predictions to authenticated;

drop policy if exists "Players can view their own Palpite predictions"
  on public.palpite_predictions;
create policy "Players can view their own Palpite predictions"
  on public.palpite_predictions
  for select
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.palpite_submit_prediction(
  p_championship_id text,
  p_game_id text,
  p_prediction text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  requesting_user uuid := auth.uid();
  championship_data jsonb;
  match_data jsonb;
begin
  if requesting_user is null then
    raise exception 'Entre na sua conta para enviar palpites.'
      using errcode = '28000';
  end if;

  if p_championship_id is null or p_championship_id = ''
      or p_game_id is null or p_game_id = ''
      or p_prediction is null
      or p_prediction not in ('team_a', 'draw', 'team_b') then
    raise exception 'Palpite inválido.'
      using errcode = '22023';
  end if;

  select c.data
  into championship_data
  from public.championships c
  where c.id = p_championship_id
  for share;

  if championship_data is null then
    raise exception 'Campeonato não encontrado.'
      using errcode = '22023';
  end if;

  select partidas.game
  into match_data
  from (
    select jogo.value as game
    from jsonb_array_elements(
      case when jsonb_typeof(championship_data -> 'fases') = 'array'
        then championship_data -> 'fases' else '[]'::jsonb end
    ) fase(value)
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(fase.value -> 'jogos') = 'array'
        then fase.value -> 'jogos' else '[]'::jsonb end
    ) jogo(value)

    union all

    select jogo.value as game
    from jsonb_array_elements(
      case when jsonb_typeof(championship_data -> 'fases') = 'array'
        then championship_data -> 'fases' else '[]'::jsonb end
    ) fase(value)
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(fase.value -> 'grupos') = 'array'
        then fase.value -> 'grupos' else '[]'::jsonb end
    ) grupo(value)
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(grupo.value -> 'jogos') = 'array'
        then grupo.value -> 'jogos' else '[]'::jsonb end
    ) jogo(value)
  ) partidas
  where partidas.game ->> 'id' = p_game_id
    and nullif(trim(partidas.game ->> 'equipeA'), '') is not null
    and nullif(trim(partidas.game ->> 'equipeB'), '') is not null
    and coalesce(partidas.game -> 'folga', 'false'::jsonb) <> 'true'::jsonb
  limit 1;

  if match_data is null then
    raise exception 'Partida inválida ou sem equipes definidas.'
      using errcode = '22023';
  end if;

  if coalesce(match_data -> 'placarA', 'null'::jsonb) <> 'null'::jsonb
      or coalesce(match_data -> 'placarB', 'null'::jsonb) <> 'null'::jsonb then
    raise exception 'Os palpites desta partida já foram encerrados.'
      using errcode = '22023';
  end if;

  insert into public.palpite_predictions (
    user_id, championship_id, game_id, prediction
  )
  values (requesting_user, p_championship_id, p_game_id, p_prediction)
  on conflict (user_id, championship_id, game_id)
  do update set
    prediction = excluded.prediction,
    updated_at = now();
end;
$function$;

revoke all on function public.palpite_submit_prediction(text, text, text)
  from public, anon, authenticated;
grant execute on function public.palpite_submit_prediction(text, text, text)
  to authenticated;

create or replace function public.palpite_leaderboard()
returns table (
  player_code text,
  points bigint,
  resolved_picks bigint,
  is_you boolean
)
language sql
security definer
set search_path = ''
as $function$
  with partidas as (
    select c.id as championship_id, jogo.value as game
    from public.championships c
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(c.data -> 'fases') = 'array'
        then c.data -> 'fases' else '[]'::jsonb end
    ) fase(value)
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(fase.value -> 'jogos') = 'array'
        then fase.value -> 'jogos' else '[]'::jsonb end
    ) jogo(value)

    union all

    select c.id as championship_id, jogo.value as game
    from public.championships c
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(c.data -> 'fases') = 'array'
        then c.data -> 'fases' else '[]'::jsonb end
    ) fase(value)
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(fase.value -> 'grupos') = 'array'
        then fase.value -> 'grupos' else '[]'::jsonb end
    ) grupo(value)
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(grupo.value -> 'jogos') = 'array'
        then grupo.value -> 'jogos' else '[]'::jsonb end
    ) jogo(value)
  ),
  resultados as (
    select
      championship_id,
      game ->> 'id' as game_id,
      case
        when (game ->> 'placarA')::numeric = (game ->> 'placarB')::numeric
          then 'draw'
        when (game ->> 'placarA')::numeric > (game ->> 'placarB')::numeric
          then 'team_a'
        else 'team_b'
      end as outcome
    from partidas
    where game ->> 'placarA' ~ '^[0-9]{1,18}$'
      and game ->> 'placarB' ~ '^[0-9]{1,18}$'
      and game ->> 'id' is not null
  ),
  pontuacao as (
    select
      p.user_id,
      count(*) filter (where p.prediction = r.outcome) as points,
      count(*) as resolved_picks
    from public.palpite_predictions p
    join resultados r
      on r.championship_id = p.championship_id
      and r.game_id = p.game_id
    group by p.user_id
  )
  select
    'Jogador #' || upper(substr(
      encode(extensions.digest(pontuacao.user_id::text, 'sha256'), 'hex'),
      1, 8
    )),
    pontuacao.points,
    pontuacao.resolved_picks,
    pontuacao.user_id = auth.uid()
  from pontuacao
  order by pontuacao.points desc, pontuacao.user_id
$function$;

revoke all on function public.palpite_leaderboard() from public;
grant execute on function public.palpite_leaderboard() to anon, authenticated;

commit;
