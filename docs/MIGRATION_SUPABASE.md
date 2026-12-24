# Гузариш аз Firestore ба Supabase (Postgres)

Сабаб: квотаи ройгони Firestore зуд тамом мешавад (хатои `429 Quota exceeded`). Мӯҳтаво (категорияҳо ва калимаҳо) ба Supabase (Postgres) мегузарад, барнома онро аз REST API-и Supabase мехонад.

Ин гузариш **ба барномаи Android ва панели админ таъсир намерасонад**: Firestore ҳамчун сарчашма мемонад, то онҳоро низ гузаронем.

## Нақша

```
Firestore ──(npm run export:firestore)──▶ data/*.json ──(npm run import:supabase)──▶ Supabase Postgres ◀── сайт (калиди anon, танҳо хондан)
```

## Қадамҳо (дар компютери шумо, Node.js 18+)

### 1. Лоиҳаи Supabase
1. [supabase.com](https://supabase.com) → **New project** (ном, парол, минтақа, масалан Frankfurt).
2. **SQL Editor → New query**: мундариҷаи `supabase/schema.sql`-ро часпонед → **Run**. Ҷадвалҳои `categories` ва `words` ва қоидаҳои амният (RLS) сохта мешаванд. Боз-такрор иҷро кардан бехатар аст.
3. **Project Settings → API**: инҳоро нусха кунед:
   - **Project URL** (`https://xxxx.supabase.co`)
   - **anon public** — калиди хондан (махфӣ нест, ба барнома меравад)
   - **service_role** — калиди пурра. **Махфӣ!** Танҳо барои воридот; онро ба git, чат ё барнома нагузоред.

### 2. Содирот аз Firestore
```bash
git pull origin main
npm install
npm run export:firestore
```
Скрипт ҳамаи категорияҳо ва калимаҳоро мехонад ва `data/categories.json`, `data/words.json` ва нусхаи хоми `data/firestore-raw.json`-ро менависад (чанд дархости саҳифабандишуда, ҳазорон хондан нест).
Агар «Quota exceeded (429)» бошад, скрипт якчанд маротиба интизор мешавад. Агар ҳал нашавад, квотаро дар Firebase Console (Usage and billing) барқарор кунед ва аз нав иҷро кунед.

### 3. Воридот ба Supabase
Файли `.env.migration` созед (он дар `.gitignore` аст):
```
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=калиди_service_role
```
Аввал санҷиш бе навишт, баъд воқеӣ:
```bash
node --env-file=.env.migration scripts/import-supabase.mjs --dry
node --env-file=.env.migration scripts/import-supabase.mjs
```
Скрипт `upsert` мекунад (мувофиқи `id`), яъне боз-такрор иҷро кардан нусхаи такрорӣ намесозад. Дар Supabase → **Table Editor** шумораи сатрҳоро санҷед.

### 4. Пайваст кардани сайт
**Локалӣ:** дар `.env`-и лоиҳа:
```
EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=калиди_anon
```
Баъд `npm run web` (ё `npm run build`) — барнома акнун аз Supabase мехонад. Бе ин тағйирёбандаҳо ба Firestore бармегардад.

**Сайти зинда (GitHub Pages):** GitHub → репозиторий → Settings → Secrets and variables → Actions → **Variables** → илова кунед:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

Баъд Actions → «Deploy to GitHub Pages» → **Run workflow**.

## Чӣ гузаронида мешавад, чӣ не
| | Ҳолат |
|---|---|
| Категорияҳо (`title_tg`, `title_ru`, тартиб, акс, премиум, сатҳ, фаъол) | ✅ ҷадвали `categories` |
| Калимаҳо (русӣ, тоҷикӣ, мисолҳо, акс, тартиб, категория) | ✅ ҷадвали `words` |
| **Аксҳо** | ⚠️ `image_url` ҳамон URL-ҳои Firebase Storage мемонад. Агар Storage низ маҳдуд шавад, аксҳоро алоҳида нусха кардан лозим (Supabase Storage). |
| Воридшавии корбарон (Firebase Auth) | ❌ ҳоло тағйир наёфт. Минбаъд метавон ба Supabase Auth гузаронид. |
| Барномаи Android, панели админ | ❌ ҳоло ба Firestore мепайвандад |

## Хато ва ҳалли онҳо
- `HTTP 401/403` ҳангоми воридот — калиди нодуруст: калиди **service_role** лозим, на anon.
- `HTTP 404` / `relation "…" does not exist` — `supabase/schema.sql` иҷро нашудааст.
- Сайт холӣ аст — санҷед, ки `SUPABASE_URL`/`SUPABASE_ANON_KEY` ҳангоми **сохтан** гузошта шудаанд (тағйирёбандаҳои `EXPO_PUBLIC_*` ба код ҳангоми build ворид мешаванд; пас аз тағйир `npm run build`/deploy аз нав).
- Нав кардани мӯҳтаво баъд аз тағйир дар Firestore: аз нав `npm run export:firestore` ва `import:supabase`. Дар оянда худи панели админро ба Supabase гузаронед, то содирот лозим нашавад.
