-- ZabonDon: схемаи Postgres барои Supabase (категорияҳо ва калимаҳо).
-- Иҷро кунед: Supabase → SQL Editor → New query → ин файлро часпонед → Run.
-- Боз-такрор иҷро кардан бехатар аст (create ... if not exists, policy аз нав сохта мешавад).

create table if not exists public.categories (
  id          text primary key,
  title_tg    text        not null default '',
  title_ru    text        not null default '',
  sort_order  integer     not null default 0,
  image_url   text,
  is_premium  boolean     not null default false,
  is_active   boolean     not null default true,
  level       smallint    not null default 0 check (level between 0 and 5),
  updated_at  timestamptz not null default now()
);

create table if not exists public.words (
  id          text primary key,
  category_id text        not null,
  ru          text        not null,
  tj          text        not null,
  example_ru  text        not null default '',
  example_tj  text        not null default '',
  image_url   text,
  sort_order  integer     not null default 0,
  updated_at  timestamptz not null default now()
);

-- Индексҳо: калимаҳои як категория ва тартиби умумӣ
create index if not exists words_category_idx on public.words (category_id);
create index if not exists words_sort_idx     on public.words (sort_order);
create index if not exists categories_sort_idx on public.categories (sort_order);

-- Амният (RLS): ҳама метавонанд ХОНАНД (калиди anon), НАВИШТАН танҳо бо калиди service_role (аз скрипт/админ).
alter table public.categories enable row level security;
alter table public.words      enable row level security;

drop policy if exists "categories: public read" on public.categories;
create policy "categories: public read" on public.categories for select to anon, authenticated using (true);

drop policy if exists "words: public read" on public.words;
create policy "words: public read" on public.words for select to anon, authenticated using (true);

-- Ҳуқуқҳо барои роли anon/authenticated: танҳо SELECT
revoke all on public.categories from anon, authenticated;
revoke all on public.words      from anon, authenticated;
grant select on public.categories to anon, authenticated;
grant select on public.words      to anon, authenticated;
-- service_role (калиди скриптҳо/админ) ҳамеша ҳуқуқи пурра дорад ва RLS-ро убур мекунад
grant all on public.categories to service_role;
grant all on public.words      to service_role;
