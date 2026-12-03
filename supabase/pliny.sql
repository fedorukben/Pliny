-- Pliny: slow-mail mathematics, inside the Cicero Supabase project.
-- Everything is prefixed pliny_ so it never touches Cicero's tables. Accounts are Cicero accounts (auth.users).

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Threads people can start
create table if not exists public.pliny_topics (
  slug text primary key,
  title text not null,
  subject text not null,
  blurb text not null,
  opening_letter text not null,          -- {name} is replaced with what the person asked to be called
  notes text not null default '',        -- private guidance for the correspondent; never shown
  sort int not null default 0,
  active boolean not null default true
);

-- One row per Cicero account that has used Pliny
create table if not exists public.pliny_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  adult_confirmed boolean not null default false,
  email_notices boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.pliny_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_slug text not null references public.pliny_topics(slug),
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now(),
  nudged_at timestamptz,
  compose_attempts int not null default 0
);
create index if not exists pliny_threads_user on public.pliny_threads(user_id);

create table if not exists public.pliny_letters (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.pliny_threads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  author text not null check (author in ('pliny','student')),
  body text not null check (char_length(body) between 1 and 12000),
  photos text[] not null default '{}',
  created_at timestamptz not null default now(),
  deliver_at timestamptz not null default now(),
  notified_at timestamptz
);
create index if not exists pliny_letters_thread on public.pliny_letters(thread_id, created_at);
create index if not exists pliny_letters_pending on public.pliny_letters(deliver_at) where notified_at is null;

alter table public.pliny_topics enable row level security;
alter table public.pliny_members enable row level security;
alter table public.pliny_threads enable row level security;
alter table public.pliny_letters enable row level security;

drop policy if exists "topics readable" on public.pliny_topics;
create policy "topics readable" on public.pliny_topics for select to anon, authenticated using (active);

drop policy if exists "own member row" on public.pliny_members;
create policy "own member row" on public.pliny_members for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "insert own member row" on public.pliny_members;
create policy "insert own member row" on public.pliny_members for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "update own member row" on public.pliny_members;
create policy "update own member row" on public.pliny_members for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own threads" on public.pliny_threads;
create policy "own threads" on public.pliny_threads for select to authenticated using (user_id = (select auth.uid()));

-- People see their own letters, and Pliny's only once delivered.
drop policy if exists "own delivered letters" on public.pliny_letters;
create policy "own delivered letters" on public.pliny_letters for select to authenticated
  using (user_id = (select auth.uid()) and (author = 'student' or deliver_at <= now()));

-- Student letters go in through pliny_send(), which enforces one letter at a time.
revoke insert, update, delete on public.pliny_letters from anon, authenticated;
revoke insert, update, delete on public.pliny_threads from anon, authenticated;

-- Start a correspondence: creates the thread and delivers the opening letter at once.
create or replace function public.pliny_start(p_topic text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); m record; t record; tid uuid;
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  select * into m from pliny_members where user_id = uid;
  if m is null or not m.adult_confirmed then raise exception 'Please finish setting up your desk first.'; end if;
  select * into t from pliny_topics where slug = p_topic and active;
  if t is null then raise exception 'That correspondence is not available.'; end if;
  if exists (select 1 from pliny_threads where user_id = uid and topic_slug = p_topic and status = 'open') then
    raise exception 'You already have this correspondence open.';
  end if;
  if (select count(*) from pliny_threads where user_id = uid and status = 'open') >= 3 then
    raise exception 'You can keep up to three correspondences open at once. Close one to begin another.';
  end if;
  insert into pliny_threads(user_id, topic_slug) values (uid, p_topic) returning id into tid;
  insert into pliny_letters(thread_id, user_id, author, body, deliver_at, notified_at)
    values (tid, uid, 'pliny', replace(t.opening_letter, '{name}', m.name), now(), now());
  return tid;
end $$;

-- Send a letter. Only when the last letter in the thread is Pliny's and has been delivered.
create or replace function public.pliny_send(p_thread uuid, p_body text, p_photos text[] default '{}')
returns timestamptz language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); th record; last record; ph text;
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  select * into th from pliny_threads where id = p_thread and user_id = uid;
  if th is null then raise exception 'Correspondence not found.'; end if;
  if th.status <> 'open' then raise exception 'This correspondence is closed.'; end if;
  if coalesce(btrim(p_body), '') = '' and coalesce(array_length(p_photos, 1), 0) = 0 then raise exception 'Your letter is empty.'; end if;
  if char_length(coalesce(p_body, '')) > 12000 then raise exception 'Your letter is too long. Keep it under 12,000 characters.'; end if;
  if coalesce(array_length(p_photos, 1), 0) > 3 then raise exception 'You can enclose up to three photos.'; end if;
  foreach ph in array coalesce(p_photos, '{}') loop
    if split_part(ph, '/', 1) <> uid::text then raise exception 'Photo not found.'; end if;
  end loop;
  select * into last from pliny_letters where thread_id = p_thread order by created_at desc limit 1;
  if last.author = 'student' then raise exception 'Your last letter is still with the post. Pliny will reply first.'; end if;
  if last.deliver_at > now() then raise exception 'A letter from Pliny is on its way to you.'; end if;
  insert into pliny_letters(thread_id, user_id, author, body, photos)
    values (p_thread, uid, 'student', coalesce(nullif(btrim(p_body), ''), '(A photo of my work is enclosed.)'), coalesce(p_photos, '{}'));
  update pliny_threads set nudged_at = null, compose_attempts = 0 where id = p_thread;
  return now();
end $$;

create or replace function public.pliny_close(p_thread uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update pliny_threads set status = 'closed' where id = p_thread and user_id = auth.uid();
end $$;

revoke all on function public.pliny_start(text), public.pliny_send(uuid, text, text[]), public.pliny_close(uuid) from public, anon;
grant execute on function public.pliny_start(text), public.pliny_send(uuid, text, text[]), public.pliny_close(uuid) to authenticated;

-- Private bucket for photos of handwritten work: <user id>/<file>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pliny-photos', 'pliny-photos', false, 8388608, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do nothing;

drop policy if exists "pliny photos upload own" on storage.objects;
create policy "pliny photos upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'pliny-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "pliny photos read own" on storage.objects;
create policy "pliny photos read own" on storage.objects for select to authenticated
  using (bucket_id = 'pliny-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Used by the postman (service role only).
create or replace function public.pliny_waiting_threads()
returns table(thread_id uuid) language sql security definer set search_path = public as $$
  select t.id from pliny_threads t
  join lateral (select author, created_at from pliny_letters l where l.thread_id = t.id order by created_at desc limit 1) last on true
  where t.status = 'open' and last.author = 'student' and last.created_at < now() - interval '2 minutes' and t.compose_attempts < 5
  order by last.created_at;
$$;
create or replace function public.pliny_quiet_threads()
returns table(thread_id uuid, user_id uuid) language sql security definer set search_path = public as $$
  select t.id, t.user_id from pliny_threads t
  join lateral (select author, deliver_at from pliny_letters l where l.thread_id = t.id order by created_at desc limit 1) last on true
  where t.status = 'open' and last.author = 'pliny' and last.deliver_at < now() - interval '9 days'
    and (t.nudged_at is null or t.nudged_at < last.deliver_at);
$$;
revoke all on function public.pliny_waiting_threads(), public.pliny_quiet_threads() from public, anon, authenticated;
grant execute on function public.pliny_waiting_threads(), public.pliny_quiet_threads() to service_role;

-- Every 15 minutes, call the postman. The shared secret lives in Vault as 'pliny_cron_secret'
-- (create it once with: select vault.create_secret('<random string>', 'pliny_cron_secret');)
-- and the same value goes in the Edge Function secret PLINY_CRON_SECRET.
select cron.unschedule('pliny-postman') where exists (select 1 from cron.job where jobname = 'pliny-postman');
select cron.schedule('pliny-postman', '*/15 * * * *', $cron$
  select net.http_post(
    url := 'https://tywbitvgepnvpedmzmut.supabase.co/functions/v1/pliny-postman',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-pliny-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'pliny_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 120000);
$cron$);
