-- Pliny v6: each member picks a coin face and a background colour; it becomes their personal mark (the seal on their letters).
alter table public.pliny_members add column if not exists avatar_face smallint check (avatar_face between 1 and 8);
alter table public.pliny_members add column if not exists avatar_bg text check (avatar_bg in ('pompeii','lapis','verdigris','ochre','slate','umber'));
