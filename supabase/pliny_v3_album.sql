-- Pliny v3: the stamp album. Stamps are dealt by the server (weighted by rarity), and people collect them into an album.
-- Apply after pliny_v2.sql. Safe to re-run.

create table if not exists public.pliny_stamps (
  no int primary key,
  name text not null,
  rarity text not null check (rarity in ('common','scarce','rare','very rare'))
);
alter table public.pliny_stamps enable row level security;
drop policy if exists "stamps readable" on public.pliny_stamps;
create policy "stamps readable" on public.pliny_stamps for select using (true);
grant select on public.pliny_stamps to anon, authenticated;

insert into public.pliny_stamps(no, name, rarity) values
 (1,'Euclid','scarce'),(2,'Pythagoras','common'),(3,'Archimedes','rare'),(4,'Hypatia','rare'),(5,'Fibonacci','common'),
 (6,'Fermat','scarce'),(7,'Pascal','common'),(8,'Newton','common'),(9,'Leibniz','common'),(10,'Euler','rare'),
 (11,'Gauss','rare'),(12,'Germain','common'),(13,'Lovelace','scarce'),(14,'Galois','scarce'),(15,'Riemann','scarce'),
 (16,'Cantor','scarce'),(17,'Kovalevskaya','scarce'),(18,'Noether','very rare'),(19,'Ramanujan','very rare'),(20,'Turing','rare'),
 (21,'Thales','common'),(22,'Eratosthenes','common'),(23,'Al-Khwarizmi','common'),(24,'Khayyam','common'),(25,'Brahmagupta','common'),
 (26,'Descartes','common'),(27,'Napier','common'),(28,'Bernoulli','common'),(29,'Lagrange','common'),(30,'Fourier','common'),
 (31,'Möbius','common'),(32,'Boole','common'),(33,'Dedekind','common'),(34,'Poincaré','scarce'),(35,'Hilbert','scarce'),
 (36,'Klein','common'),(37,'Gödel','rare'),(38,'Sierpiński','common'),(39,'Mirzakhani','scarce'),(40,'Johnson','common')
on conflict (no) do update set name = excluded.name, rarity = excluded.rarity;

-- Each correspondence holds three dealt stamps; any one may be a misprint (printed upside down).
alter table public.pliny_threads add column if not exists stamp_nos int[];
alter table public.pliny_threads add column if not exists stamp_inverted boolean[];

create or replace function public.pliny_rarity_weight(r text)
returns numeric language sql immutable as $$
  select case r when 'common' then 8 when 'scarce' then 4 when 'rare' then 2 else 1 end::numeric;
$$;

-- Three different stamps, weighted by rarity (Efraimidis–Spirakis sampling); each has a 1 in 50 chance of being inverted.
create or replace function public.pliny_deal(out nos int[], out inv boolean[])
language plpgsql volatile set search_path = public as $$
begin
  select array_agg(no order by k), array_agg(random() < 0.02 order by k) into nos, inv
  from (select no, -ln(1 - random()) / pliny_rarity_weight(rarity) as k from pliny_stamps order by 2 limit 3) d;
end $$;
revoke all on function public.pliny_deal() from public, anon, authenticated;

do $$ declare t record; d record; begin
  for t in select id from public.pliny_threads where stamp_nos is null loop
    select * into d from public.pliny_deal();
    update public.pliny_threads set stamp_nos = d.nos, stamp_inverted = d.inv where id = t.id;
  end loop;
end $$;

create or replace function public.pliny_thread_stamps()
returns trigger language plpgsql set search_path = public as $$
declare d record;
begin
  if new.stamp_nos is null then
    select * into d from pliny_deal();
    new.stamp_nos := d.nos; new.stamp_inverted := d.inv;
  end if;
  return new;
end $$;
drop trigger if exists pliny_thread_stamps on public.pliny_threads;
create trigger pliny_thread_stamps before insert on public.pliny_threads for each row execute function public.pliny_thread_stamps();

-- The album: one row per stamp collected (a stamp from a given correspondence can be collected once).
create table if not exists public.pliny_album (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  thread_id uuid not null references public.pliny_threads(id) on delete cascade,
  slot int not null check (slot between 1 and 3),
  stamp_no int not null references public.pliny_stamps(no),
  inverted boolean not null default false,
  collected_at timestamptz not null default now(),
  unique (thread_id, slot)
);
create index if not exists pliny_album_user on public.pliny_album(user_id);
alter table public.pliny_album enable row level security;
drop policy if exists "own album" on public.pliny_album;
create policy "own album" on public.pliny_album for select using (user_id = auth.uid());
revoke insert, update, delete on public.pliny_album from anon, authenticated;
grant select on public.pliny_album to authenticated;

create or replace function public.pliny_collect(p_thread uuid, p_slot int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); th record; n int; v boolean;
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  select * into th from pliny_threads where id = p_thread and user_id = uid;
  if th is null then raise exception 'Correspondence not found.'; end if;
  if p_slot not between 1 and 3 or th.stamp_nos is null then raise exception 'That stamp is not on this correspondence.'; end if;
  n := th.stamp_nos[p_slot]; v := coalesce(th.stamp_inverted[p_slot], false);
  insert into pliny_album(user_id, thread_id, slot, stamp_no, inverted) values (uid, p_thread, p_slot, n, v)
    on conflict (thread_id, slot) do nothing;
  return jsonb_build_object('stamp_no', n, 'inverted', v,
    'count', (select count(distinct stamp_no) from pliny_album where user_id = uid));
end $$;
revoke all on function public.pliny_collect(uuid, int) from public, anon;
grant execute on function public.pliny_collect(uuid, int) to authenticated;
