-- Pliny v2: numbered problems, pick your post, express stamps, recall window, postcards, letters in transit.
-- Apply after pliny.sql. Safe to re-run.

-- ---------- numbered problems (no subject labels) ----------
alter table public.pliny_topics add column if not exists number int;
alter table public.pliny_topics alter column subject set default '';
create unique index if not exists pliny_topics_number on public.pliny_topics(number);

-- Private notes must never reach the browser: only these columns are readable.
revoke select on public.pliny_topics from anon, authenticated;
grant select (slug, number, title, blurb, sort, active) on public.pliny_topics to anon, authenticated;

-- ---------- pick your post ----------
alter table public.pliny_members add column if not exists post_speed text not null default 'regular';
alter table public.pliny_members drop constraint if exists pliny_members_post_speed_check;
alter table public.pliny_members add constraint pliny_members_post_speed_check check (post_speed in ('leisurely','regular','brisk'));

-- ---------- stamps and the letter in transit ----------
alter table public.pliny_threads add column if not exists stamps_left int not null default 3;
alter table public.pliny_threads add column if not exists reply_due_at timestamptz;      -- when Pliny's next letter arrives
alter table public.pliny_threads add column if not exists reply_sealed_at timestamptz;   -- when Pliny wrote it
alter table public.pliny_threads add column if not exists reply_express boolean not null default false;
alter table public.pliny_threads add column if not exists postcard_due_at timestamptz;   -- set when the student says they're stuck
alter table public.pliny_threads add column if not exists postcard_written boolean not null default false;

alter table public.pliny_letters add column if not exists kind text not null default 'letter';
alter table public.pliny_letters drop constraint if exists pliny_letters_kind_check;
alter table public.pliny_letters add constraint pliny_letters_kind_check check (kind in ('letter','postcard'));
alter table public.pliny_letters add column if not exists stuck boolean not null default false;
alter table public.pliny_letters add column if not exists recall_until timestamptz;

-- Service-only settings. Set ('test_minutes', '5') to make the post fast while testing; delete the row for real timing.
create table if not exists public.pliny_config (key text primary key, value text not null);
alter table public.pliny_config enable row level security;
revoke all on public.pliny_config from anon, authenticated;

-- Morning (about 8 a.m. Toronto) on the Toronto date `days` after `t`.
create or replace function public.pliny_morning(t timestamptz, days int)
returns timestamptz language sql volatile set search_path = public as $$
  select ((((t at time zone 'America/Toronto')::date + days)::timestamp + time '08:00'
           + make_interval(mins => floor(random() * 40)::int)) at time zone 'America/Toronto');
$$;

-- When the next letter arrives. Never sooner than about a day after the student's letter.
create or replace function public.pliny_due(p_sent timestamptz, p_speed text, p_express boolean)
returns timestamptz language plpgsql volatile set search_path = public as $$
declare test int := (select value::int from pliny_config where key = 'test_minutes');
begin
  if test is not null then return p_sent + make_interval(mins => case when p_express then greatest(test / 2, 1) else test end); end if;
  if p_express or p_speed = 'brisk' then return date_trunc('hour', p_sent) + interval '25 hours'; end if;
  if p_speed = 'leisurely' then return pliny_morning(p_sent, 5); end if;
  return pliny_morning(p_sent, 3);
end $$;

create or replace function public.pliny_recall_window()
returns interval language sql stable set search_path = public as $$
  select case when exists (select 1 from pliny_config where key = 'test_minutes') then interval '2 minutes' else interval '3 hours' end;
$$;

-- The latest real letter (postcards don't take a turn).
create or replace function public.pliny_last_letter(p_thread uuid)
returns public.pliny_letters language sql stable set search_path = public as $$
  select * from pliny_letters where thread_id = p_thread and kind = 'letter' order by created_at desc, (author = 'student') desc limit 1;
$$;

drop function if exists public.pliny_start(text);
create or replace function public.pliny_start(p_number int)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); m record; t record; tid uuid;
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  select * into m from pliny_members where user_id = uid;
  if m is null or not m.adult_confirmed then raise exception 'Please finish setting up your desk first.'; end if;
  select * into t from pliny_topics where number = p_number and active;
  if t is null then raise exception 'There is no problem N° % yet.', p_number; end if;
  if exists (select 1 from pliny_threads where user_id = uid and topic_slug = t.slug and status = 'open') then
    raise exception 'You already have N° % open.', p_number;
  end if;
  if (select count(*) from pliny_threads where user_id = uid and status = 'open') >= 3 then
    raise exception 'You can keep up to three correspondences open at once. Close one to begin another.';
  end if;
  insert into pliny_threads(user_id, topic_slug) values (uid, t.slug) returning id into tid;
  insert into pliny_letters(thread_id, user_id, author, body, deliver_at, notified_at)
    values (tid, uid, 'pliny', replace(t.opening_letter, '{name}', m.name), now(), now());
  return tid;
end $$;

drop function if exists public.pliny_send(uuid, text, text[]);
create or replace function public.pliny_send(p_thread uuid, p_body text, p_photos text[] default '{}', p_stuck boolean default false, p_express boolean default false)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); th record; m record; last record; ph text; due timestamptz; pc timestamptz;
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  select * into th from pliny_threads where id = p_thread and user_id = uid for update;
  if th is null then raise exception 'Correspondence not found.'; end if;
  if th.status <> 'open' then raise exception 'This correspondence is closed.'; end if;
  if coalesce(btrim(p_body), '') = '' and coalesce(array_length(p_photos, 1), 0) = 0 then raise exception 'Your letter is empty.'; end if;
  if char_length(coalesce(p_body, '')) > 12000 then raise exception 'Your letter is too long. Keep it under 12,000 characters.'; end if;
  if coalesce(array_length(p_photos, 1), 0) > 3 then raise exception 'You can enclose up to three photos.'; end if;
  foreach ph in array coalesce(p_photos, '{}') loop
    if split_part(ph, '/', 1) <> uid::text then raise exception 'Photo not found.'; end if;
  end loop;
  select * into last from pliny_last_letter(p_thread);
  if last.author = 'student' then raise exception 'Your last letter is still with the post. Pliny will reply first.'; end if;
  if last.deliver_at > now() then raise exception 'A letter from Pliny is on its way to you.'; end if;
  if p_express and th.stamps_left <= 0 then raise exception 'This correspondence has no express stamps left.'; end if;
  select * into m from pliny_members where user_id = uid;

  due := pliny_due(now(), m.post_speed, p_express);
  -- A postcard comes the next morning, but only if the full letter is further off than that.
  if p_stuck then
    pc := greatest(pliny_morning(now(), 1), now() + interval '12 hours');
    if exists (select 1 from pliny_config where key = 'test_minutes') then pc := now() + interval '3 minutes'; end if;
    if pc >= due - interval '6 hours' then pc := null; end if;
  end if;

  insert into pliny_letters(thread_id, user_id, author, body, photos, stuck, recall_until)
    values (p_thread, uid, 'student', coalesce(nullif(btrim(p_body), ''), '(A photo of my work is enclosed.)'), coalesce(p_photos, '{}'),
            coalesce(p_stuck, false), now() + pliny_recall_window());
  update pliny_threads set nudged_at = null, compose_attempts = 0, reply_due_at = due, reply_sealed_at = null,
    reply_express = coalesce(p_express, false), stamps_left = stamps_left - (case when p_express then 1 else 0 end),
    postcard_due_at = pc, postcard_written = false
  where id = p_thread;
  return due;
end $$;

-- Take a letter back while it is still in the outbox. Returns what was in it so it can be revised.
create or replace function public.pliny_recall(p_thread uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); th record; last record;
begin
  select * into th from pliny_threads where id = p_thread and user_id = uid for update;
  if th is null then raise exception 'Correspondence not found.'; end if;
  select * into last from pliny_last_letter(p_thread);
  if last.author <> 'student' or last.recall_until is null or last.recall_until <= now() or th.reply_sealed_at is not null then
    raise exception 'That letter has already left for Pliny''s desk.';
  end if;
  delete from pliny_letters where id = last.id;
  update pliny_threads set reply_due_at = null, reply_express = false, postcard_due_at = null, postcard_written = false,
    stamps_left = stamps_left + (case when th.reply_express then 1 else 0 end)
  where id = p_thread;
  return jsonb_build_object('body', last.body, 'photos', to_jsonb(last.photos), 'stuck', last.stuck, 'express', th.reply_express);
end $$;

-- Affix an express stamp to a letter already in transit.
create or replace function public.pliny_express(p_thread uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); th record; last record; m record; due timestamptz;
begin
  select * into th from pliny_threads where id = p_thread and user_id = uid for update;
  if th is null then raise exception 'Correspondence not found.'; end if;
  select * into last from pliny_last_letter(p_thread);
  if last.author <> 'student' or th.reply_due_at is null then raise exception 'There is no letter in transit to speed up.'; end if;
  if th.reply_express then raise exception 'This letter already has an express stamp.'; end if;
  if th.stamps_left <= 0 then raise exception 'This correspondence has no express stamps left.'; end if;
  select * into m from pliny_members where user_id = uid;
  due := greatest(pliny_due(last.created_at, m.post_speed, true), now() + interval '1 hour');
  if due >= th.reply_due_at then raise exception 'Your letter is already travelling as fast as the post allows.'; end if;
  update pliny_threads set reply_due_at = due, reply_express = true, stamps_left = stamps_left - 1,
    postcard_due_at = case when postcard_due_at is not null and postcard_due_at >= due - interval '6 hours' then null else postcard_due_at end
  where id = p_thread;
  update pliny_letters set deliver_at = due where thread_id = p_thread and author = 'pliny' and kind = 'letter' and notified_at is null and deliver_at > now();
  return due;
end $$;

revoke all on function public.pliny_start(int), public.pliny_send(uuid, text, text[], boolean, boolean), public.pliny_recall(uuid), public.pliny_express(uuid) from public, anon;
grant execute on function public.pliny_start(int), public.pliny_send(uuid, text, text[], boolean, boolean), public.pliny_recall(uuid), public.pliny_express(uuid) to authenticated;
revoke all on function public.pliny_due(timestamptz, text, boolean), public.pliny_morning(timestamptz, int), public.pliny_recall_window(), public.pliny_last_letter(uuid) from public, anon, authenticated;

-- ---------- postman queues (service role) ----------
create or replace function public.pliny_waiting_threads()
returns table(thread_id uuid) language sql security definer set search_path = public as $$
  select t.id from pliny_threads t
  join lateral (select author, created_at, recall_until from pliny_letters l where l.thread_id = t.id and l.kind = 'letter' order by created_at desc limit 1) last on true
  where t.status = 'open' and last.author = 'student' and coalesce(last.recall_until, last.created_at) < now() and t.compose_attempts < 5
  order by last.created_at;
$$;
create or replace function public.pliny_postcard_threads()
returns table(thread_id uuid) language sql security definer set search_path = public as $$
  select t.id from pliny_threads t
  join lateral (select author, recall_until from pliny_letters l where l.thread_id = t.id and l.kind = 'letter' order by created_at desc limit 1) last on true
  where t.status = 'open' and last.author = 'student' and last.recall_until < now()
    and t.postcard_due_at is not null and not t.postcard_written;
$$;
create or replace function public.pliny_quiet_threads()
returns table(thread_id uuid, user_id uuid) language sql security definer set search_path = public as $$
  select t.id, t.user_id from pliny_threads t
  join lateral (select author, deliver_at from pliny_letters l where l.thread_id = t.id and l.kind = 'letter' order by created_at desc limit 1) last on true
  where t.status = 'open' and last.author = 'pliny' and last.deliver_at < now() - interval '9 days'
    and (t.nudged_at is null or t.nudged_at < last.deliver_at);
$$;
revoke all on function public.pliny_waiting_threads(), public.pliny_postcard_threads(), public.pliny_quiet_threads() from public, anon, authenticated;
grant execute on function public.pliny_waiting_threads(), public.pliny_postcard_threads(), public.pliny_quiet_threads() to service_role;
