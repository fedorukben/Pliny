-- Pliny v5: Cicero plans (starter, pro, ultra) shape Pliny. The plan lives in auth.users.raw_app_meta_data.plan,
-- written by Cicero's Stripe billing. Pliny's teaching is identical on every plan.
--   open correspondences: starter 1, pro 3, ultra 4
--   express stamps per correspondence: 2, 3, 4
--   brisk post: pro and ultra
--   stamp dealing: ultra gets better odds of scarce, rare and very rare stamps
-- Apply after pliny_v4_guard_postmaster_share.sql. Safe to re-run.

create or replace function public.pliny_plan(uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when p in ('pro','ultra') then p else 'starter' end
  from (select coalesce((select raw_app_meta_data ->> 'plan' from auth.users where id = uid), 'starter') p) x;
$$;
revoke all on function public.pliny_plan(uuid) from public, anon, authenticated;

create or replace function public.pliny_plan_limits(plan text)
returns jsonb language sql immutable as $$
  select case plan
    when 'ultra' then '{"plan":"ultra","open":4,"stamps":4,"brisk":true}'
    when 'pro'   then '{"plan":"pro","open":3,"stamps":3,"brisk":true}'
    else              '{"plan":"starter","open":1,"stamps":2,"brisk":false}' end::jsonb;
$$;

create or replace function public.pliny_my_plan()
returns jsonb language sql stable security definer set search_path = public as $$
  select pliny_plan_limits(pliny_plan(auth.uid()));
$$;
revoke all on function public.pliny_my_plan() from public, anon;
grant execute on function public.pliny_my_plan() to authenticated;

-- Dealing, with Ultra's better odds.
create or replace function public.pliny_rarity_weight(r text, plan text default 'starter')
returns numeric language sql immutable as $$
  select case when plan = 'ultra'
    then case r when 'common' then 8 when 'scarce' then 5 when 'rare' then 3 else 1.5 end
    else case r when 'common' then 8 when 'scarce' then 4 when 'rare' then 2 else 1 end end::numeric;
$$;
drop function if exists public.pliny_deal();
create or replace function public.pliny_deal(plan text default 'starter', out nos int[], out inv boolean[])
language plpgsql volatile set search_path = public as $$
begin
  select array_agg(no order by k), array_agg(random() < 0.02 order by k) into nos, inv
  from (select no, -ln(1 - random()) / pliny_rarity_weight(rarity, plan) as k from pliny_stamps order by 2 limit 3) d;
end $$;
revoke all on function public.pliny_deal(text) from public, anon, authenticated;

-- A new correspondence: stamps dealt for the person's plan, and that plan's number of express stamps.
create or replace function public.pliny_thread_stamps()
returns trigger language plpgsql set search_path = public as $$
declare d record; plan text := pliny_plan(new.user_id);
begin
  if new.stamp_nos is null then
    select * into d from pliny_deal(plan);
    new.stamp_nos := d.nos; new.stamp_inverted := d.inv;
  end if;
  new.stamps_left := (pliny_plan_limits(plan) ->> 'stamps')::int;
  return new;
end $$;

-- Open-correspondence limit by plan.
create or replace function public.pliny_start(p_number int)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); m record; t record; tid uuid; lim jsonb := pliny_plan_limits(pliny_plan(auth.uid()));
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  select * into m from pliny_members where user_id = uid;
  if m is null or not m.adult_confirmed then raise exception 'Please finish setting up your desk first.'; end if;
  select * into t from pliny_topics where number = p_number and active;
  if t is null then raise exception 'There is no problem N° % yet.', p_number; end if;
  if exists (select 1 from pliny_threads where user_id = uid and topic_slug = t.slug and status = 'open') then
    raise exception 'You already have N° % open.', p_number;
  end if;
  if (select count(*) from pliny_threads where user_id = uid and status = 'open') >= (lim ->> 'open')::int then
    raise exception '%', case lim ->> 'plan'
      when 'starter' then 'Starter keeps one correspondence open at a time. Close it to begin another, or move to Pro (3) or Ultra (4) on Cicero.'
      when 'pro' then 'Pro keeps up to three correspondences open at once. Close one to begin another, or move to Ultra for four.'
      else 'You have four correspondences open, the most at once. Close one to begin another.' end;
  end if;
  insert into pliny_threads(user_id, topic_slug) values (uid, t.slug) returning id into tid;
  insert into pliny_letters(thread_id, user_id, author, body, deliver_at, notified_at)
    values (tid, uid, 'pliny', replace(t.opening_letter, '{name}', m.name), now(), now());
  return tid;
end $$;

-- Brisk post is for Pro and Ultra: a Starter's brisk choice travels as regular post.
create or replace function public.pliny_speed_for(uid uuid, speed text)
returns text language sql stable security definer set search_path = public as $$
  select case when speed = 'brisk' and not (pliny_plan_limits(pliny_plan(uid)) ->> 'brisk')::boolean then 'regular' else coalesce(speed, 'regular') end;
$$;
revoke all on function public.pliny_speed_for(uuid, text) from public, anon, authenticated;

create or replace function public.pliny_send(p_thread uuid, p_body text, p_photos text[] default '{}', p_stuck boolean default false, p_express boolean default false)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); th record; m record; last record; ph text; due timestamptz; pc timestamptz; speed text;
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
  speed := pliny_speed_for(uid, m.post_speed);

  due := pliny_due(now(), speed, p_express);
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
  due := greatest(pliny_due(last.created_at, pliny_speed_for(uid, m.post_speed), true), now() + interval '1 hour');
  if due >= th.reply_due_at then raise exception 'Your letter is already travelling as fast as the post allows.'; end if;
  update pliny_threads set reply_due_at = due, reply_express = true, stamps_left = stamps_left - 1,
    postcard_due_at = case when postcard_due_at is not null and postcard_due_at >= due - interval '6 hours' then null else postcard_due_at end
  where id = p_thread;
  update pliny_letters set deliver_at = due where thread_id = p_thread and author = 'pliny' and kind = 'letter' and notified_at is null and deliver_at > now();
  return due;
end $$;

revoke all on function public.pliny_start(int), public.pliny_send(uuid, text, text[], boolean, boolean), public.pliny_express(uuid) from public, anon;
grant execute on function public.pliny_start(int), public.pliny_send(uuid, text, text[], boolean, boolean), public.pliny_express(uuid) to authenticated;
