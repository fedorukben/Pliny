-- Pliny v4: cost and abuse guard, the postmaster's desk (reports + admin), and sharing a problem with a friend.
-- Apply after pliny_v3_album.sql. Safe to re-run.

-- ---------- settings (service-only table from v2) ----------
insert into public.pliny_config(key, value) values
  ('letters_per_day', '6'),          -- letters one person may send in a day (Toronto time)
  ('new_members_per_day', '40'),     -- new desks that can be opened in a day
  ('monthly_budget_usd', '25'),      -- the postman pauses when this month's estimated spend reaches it
  ('price_in_per_mtok', '3'),        -- model price per million input tokens (USD); check against current pricing
  ('price_out_per_mtok', '15'),      -- model price per million output tokens (USD)
  ('admin_email', 'fedorukben@gmail.com')
on conflict (key) do nothing;

create or replace function public.pliny_setting(k text, dflt text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select value from pliny_config where key = k), dflt);
$$;
revoke all on function public.pliny_setting(text, text) from public, anon, authenticated;

-- ---------- usage log (written by the postman) ----------
create table if not exists public.pliny_usage (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  thread_id uuid references public.pliny_threads(id) on delete set null,
  kind text not null,
  model text,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd numeric(10,5) not null default 0
);
alter table public.pliny_usage enable row level security;
revoke all on public.pliny_usage from anon, authenticated;

create or replace function public.pliny_month_spend()
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_usd), 0) from pliny_usage
  where created_at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto';
$$;
revoke all on function public.pliny_month_spend() from public, anon, authenticated;
grant execute on function public.pliny_month_spend() to service_role;

-- ---------- caps ----------
-- Letters per person per day: checked inside pliny_send.
create or replace function public.pliny_letters_today(uid uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from pliny_letters
  where user_id = uid and author = 'student'
    and created_at >= date_trunc('day', now() at time zone 'America/Toronto') at time zone 'America/Toronto';
$$;
revoke all on function public.pliny_letters_today(uuid) from public, anon, authenticated;

create or replace function public.pliny_daily_cap()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.author = 'student' and pliny_letters_today(new.user_id) >= pliny_setting('letters_per_day', '6')::int then
    raise exception 'You''ve written % letters today, which is as many as Pliny can read in a day. Your desk will be ready again tomorrow.', pliny_setting('letters_per_day', '6');
  end if;
  return new;
end $$;
drop trigger if exists pliny_daily_cap on public.pliny_letters;
create trigger pliny_daily_cap before insert on public.pliny_letters for each row execute function public.pliny_daily_cap();

create or replace function public.pliny_member_cap()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from pliny_members
      where created_at >= date_trunc('day', now() at time zone 'America/Toronto') at time zone 'America/Toronto')
     >= pliny_setting('new_members_per_day', '40')::int then
    raise exception 'Pliny''s post office has opened as many new desks as it can today. Please come back tomorrow.';
  end if;
  return new;
end $$;
drop trigger if exists pliny_member_cap on public.pliny_members;
create trigger pliny_member_cap before insert on public.pliny_members for each row execute function public.pliny_member_cap();

-- ---------- admins ----------
create table if not exists public.pliny_admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.pliny_admins enable row level security;
revoke all on public.pliny_admins from anon, authenticated;
insert into public.pliny_admins(user_id) select id from auth.users where email = 'fedorukben@gmail.com' on conflict do nothing;

create or replace function public.pliny_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from pliny_admins where user_id = auth.uid());
$$;
revoke all on function public.pliny_is_admin() from public, anon;
grant execute on function public.pliny_is_admin() to authenticated;

-- ---------- reports ----------
create table if not exists public.pliny_reports (
  id bigint generated always as identity primary key,
  letter_id uuid not null references public.pliny_letters(id) on delete cascade,
  thread_id uuid not null references public.pliny_threads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('answer','wrong','tone','other')),
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open','resolved')),
  resolution text,
  resolved_at timestamptz,
  notified_at timestamptz,
  unique (letter_id, user_id)
);
alter table public.pliny_reports enable row level security;
drop policy if exists "own reports" on public.pliny_reports;
create policy "own reports" on public.pliny_reports for select using (user_id = auth.uid());
revoke insert, update, delete on public.pliny_reports from anon, authenticated;
grant select on public.pliny_reports to authenticated;

create or replace function public.pliny_report(p_letter uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); l record;
begin
  select * into l from pliny_letters where id = p_letter and user_id = uid and author = 'pliny' and deliver_at <= now();
  if l is null then raise exception 'Letter not found.'; end if;
  if (select count(*) from pliny_reports where user_id = uid and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Thank you. We have your earlier reports and will look at them soon.';
  end if;
  insert into pliny_reports(letter_id, thread_id, user_id, reason, note)
    values (p_letter, l.thread_id, uid, p_reason, nullif(btrim(left(coalesce(p_note, ''), 1000)), ''))
    on conflict (letter_id, user_id) do update set reason = excluded.reason, note = excluded.note, status = 'open', created_at = now(), notified_at = null;
end $$;
revoke all on function public.pliny_report(uuid, text, text) from public, anon;
grant execute on function public.pliny_report(uuid, text, text) to authenticated;

-- A withdrawn letter is hidden from its reader (the postmaster pulled it).
alter table public.pliny_letters add column if not exists withdrawn boolean not null default false;
do $$ declare pol record; begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'pliny_letters' and cmd = 'SELECT' loop
    execute format('drop policy %I on public.pliny_letters', pol.policyname);
  end loop;
end $$;
create policy "read own letters" on public.pliny_letters for select to authenticated
  using (user_id = (select auth.uid()) and not withdrawn and (author = 'student' or deliver_at <= now()));

-- ---------- the postmaster's desk (admin only) ----------
create or replace function public.pliny_admin_overview()
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not pliny_is_admin() then raise exception 'Not allowed.'; end if;
  select jsonb_build_object(
    'members', (select count(*) from pliny_members),
    'members_today', (select count(*) from pliny_members where created_at >= date_trunc('day', now() at time zone 'America/Toronto') at time zone 'America/Toronto'),
    'open_threads', (select count(*) from pliny_threads where status = 'open'),
    'letters_today', (select count(*) from pliny_letters where author = 'student' and created_at >= date_trunc('day', now() at time zone 'America/Toronto') at time zone 'America/Toronto'),
    'waiting', (select count(*) from pliny_waiting_threads()),
    'month_spend', pliny_month_spend(),
    'month_letters', (select count(*) from pliny_usage where created_at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto'),
    'settings', (select jsonb_object_agg(key, value) from pliny_config where key in ('letters_per_day','new_members_per_day','monthly_budget_usd','price_in_per_mtok','price_out_per_mtok','admin_email','paused','test_minutes')),
    'failed', coalesce((select jsonb_agg(jsonb_build_object('thread_id', t.id, 'number', tp.number, 'title', tp.title, 'name', m.name, 'attempts', t.compose_attempts) order by t.created_at desc)
                 from pliny_threads t join pliny_topics tp on tp.slug = t.topic_slug join pliny_members m on m.user_id = t.user_id
                 where t.status = 'open' and t.compose_attempts >= 5), '[]'),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'thread_id', r.thread_id, 'letter_id', r.letter_id, 'reason', r.reason, 'note', r.note,
                 'created_at', r.created_at, 'status', r.status, 'resolution', r.resolution, 'number', tp.number, 'title', tp.title, 'name', m.name) order by r.status, r.created_at desc)
                 from (select * from pliny_reports order by created_at desc limit 60) r join pliny_threads t on t.id = r.thread_id
                 join pliny_topics tp on tp.slug = t.topic_slug join pliny_members m on m.user_id = r.user_id), '[]')
  ) into r;
  return r;
end $$;

-- Read a correspondence: only one that has a report or a failure, so the postmaster never browses at random.
create or replace function public.pliny_admin_thread(p_thread uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t record;
begin
  if not pliny_is_admin() then raise exception 'Not allowed.'; end if;
  select * into t from pliny_threads where id = p_thread;
  if t is null then raise exception 'Not found.'; end if;
  if not exists (select 1 from pliny_reports where thread_id = p_thread) and t.compose_attempts < 5 then
    raise exception 'Only reported or failed correspondences can be opened here.';
  end if;
  return jsonb_build_object(
    'thread', jsonb_build_object('id', t.id, 'status', t.status, 'attempts', t.compose_attempts, 'reply_due_at', t.reply_due_at),
    'topic', (select jsonb_build_object('number', number, 'title', title, 'notes', notes) from pliny_topics where slug = t.topic_slug),
    'name', (select name from pliny_members where user_id = t.user_id),
    'letters', (select jsonb_agg(jsonb_build_object('id', id, 'author', author, 'kind', kind, 'body', body, 'photos', coalesce(array_length(photos, 1), 0),
                 'created_at', created_at, 'deliver_at', deliver_at, 'withdrawn', withdrawn) order by created_at) from pliny_letters where thread_id = p_thread));
end $$;

-- Actions: retry a failed thread; withdraw a letter; have Pliny rewrite its latest letter; resolve a report; change a setting.
create or replace function public.pliny_admin_act(p_action text, p_id text, p_value text default null)
returns void language plpgsql security definer set search_path = public as $$
declare l record; last record;
begin
  if not pliny_is_admin() then raise exception 'Not allowed.'; end if;
  if p_action = 'retry' then
    update pliny_threads set compose_attempts = 0 where id = p_id::uuid;
  elsif p_action = 'withdraw' then
    update pliny_letters set withdrawn = true where id = p_id::uuid and author = 'pliny';
  elsif p_action = 'rewrite' then
    select * into l from pliny_letters where id = p_id::uuid and author = 'pliny' and kind = 'letter';
    if l is null then raise exception 'Only Pliny''s letters can be rewritten.'; end if;
    select * into last from pliny_last_letter(l.thread_id);
    if last.id <> l.id then raise exception 'Only the latest letter in a correspondence can be rewritten.'; end if;
    delete from pliny_letters where id = l.id;
    update pliny_threads set reply_sealed_at = null, compose_attempts = 0,
      reply_due_at = greatest(coalesce(reply_due_at, now()), now() + interval '15 minutes') where id = l.thread_id;
  elsif p_action = 'resolve' then
    update pliny_reports set status = 'resolved', resolution = nullif(btrim(coalesce(p_value, '')), ''), resolved_at = now() where id = p_id::bigint;
  elsif p_action = 'setting' then
    if p_id not in ('letters_per_day','new_members_per_day','monthly_budget_usd','price_in_per_mtok','price_out_per_mtok','admin_email','paused') then
      raise exception 'Unknown setting.';
    end if;
    if p_value is null or btrim(p_value) = '' then delete from pliny_config where key = p_id;
    else insert into pliny_config(key, value) values (p_id, btrim(p_value)) on conflict (key) do update set value = excluded.value; end if;
  else
    raise exception 'Unknown action.';
  end if;
end $$;
revoke all on function public.pliny_admin_overview(), public.pliny_admin_thread(uuid), public.pliny_admin_act(text, text, text) from public, anon;
grant execute on function public.pliny_admin_overview(), public.pliny_admin_thread(uuid), public.pliny_admin_act(text, text, text) to authenticated;

-- Postman helpers (service role): settings it needs, and reports not yet emailed.
create or replace function public.pliny_postman_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('budget', pliny_setting('monthly_budget_usd', '25')::numeric, 'spend', pliny_month_spend(),
    'paused', pliny_setting('paused', ''), 'price_in', pliny_setting('price_in_per_mtok', '3')::numeric,
    'price_out', pliny_setting('price_out_per_mtok', '15')::numeric, 'admin_email', pliny_setting('admin_email', ''),
    'budget_alert', pliny_setting('budget_alert_month', ''));
$$;
revoke all on function public.pliny_postman_settings() from public, anon, authenticated;
grant execute on function public.pliny_postman_settings() to service_role;

-- ---------- sharing a problem ----------
create table if not exists public.pliny_invites (
  code text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  number int not null,
  created_at timestamptz not null default now(),
  opened int not null default 0,
  begun int not null default 0
);
alter table public.pliny_invites enable row level security;
revoke all on public.pliny_invites from anon, authenticated;

create or replace function public.pliny_invite(p_number int)
returns text language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c text;
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  if not exists (select 1 from pliny_topics where number = p_number and active) then raise exception 'There is no problem N° %.', p_number; end if;
  select code into c from pliny_invites where user_id = uid and number = p_number;
  if c is not null then return c; end if;
  if (select count(*) from pliny_invites where user_id = uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'That''s plenty of invitations for one day.';
  end if;
  c := translate(encode(extensions.gen_random_bytes(6), 'base64'), '+/=', 'xyz');
  insert into pliny_invites(code, user_id, number) values (c, uid, p_number);
  return c;
end $$;
revoke all on function public.pliny_invite(int) from public, anon;
grant execute on function public.pliny_invite(int) to authenticated;

-- What a friend sees: the problem and the first name of whoever sent it. Counts the visit.
create or replace function public.pliny_invite_info(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i record;
begin
  update pliny_invites set opened = opened + 1 where code = p_code returning * into i;
  if i is null then return null; end if;
  return (select jsonb_build_object('number', tp.number, 'title', tp.title, 'blurb', tp.blurb, 'from', m.name)
          from pliny_topics tp left join pliny_members m on m.user_id = i.user_id where tp.number = i.number);
end $$;
revoke all on function public.pliny_invite_info(text) from public;
grant execute on function public.pliny_invite_info(text) to anon, authenticated;

-- Count a friend who actually begins the shared problem.
create or replace function public.pliny_invite_begun(p_code text)
returns void language sql security definer set search_path = public as $$
  update pliny_invites set begun = begun + 1 where code = p_code and user_id <> auth.uid();
$$;
revoke all on function public.pliny_invite_begun(text) from public, anon;
grant execute on function public.pliny_invite_begun(text) to authenticated;
