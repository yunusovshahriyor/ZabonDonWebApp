#!/usr/bin/env node
// Воридоти data/categories.json ва data/words.json ба Supabase (Postgres) тавассути REST (PostgREST), бо upsert.
// Бо Node.js 18+ кор мекунад. Боз-такрор иҷро кардан бехатар аст (мувофиқи id навсозӣ мекунад).
//
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=... node scripts/import-supabase.mjs
//   (ё: node --env-file=.env.migration scripts/import-supabase.mjs)
//   --dry  — танҳо санҷиш, бе навишт.
//
// ДИҚҚАТ: калиди service_role ҳамаи қоидаҳои амниятро убур мекунад. Онро ҲЕҶ ГОҲ дар git, барнома ё чат нагузоред.

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const URL_ = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const DRY = process.argv.includes('--dry');
const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const BATCH = 500;

if (!URL_ || !KEY) {
  console.error('SUPABASE_URL ва SUPABASE_SERVICE_ROLE_KEY лозиманд (Supabase → Project Settings → API).');
  process.exit(1);
}

const read = async (name) => JSON.parse(await readFile(join(DATA, name), 'utf8'));

async function upsert(table, rows) {
  if (DRY) return console.log(`  [dry] ${table}: ${rows.length} сатр`);
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const res = await fetch(`${URL_}/rest/v1/${table}?on_conflict=id`, {
      method: 'POST',
      headers: {
        apikey: KEY,
        Authorization: `Bearer ${KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(chunk),
    });
    if (!res.ok) throw new Error(`${table}: HTTP ${res.status} — ${(await res.text()).slice(0, 400)}`);
    process.stdout.write(`\r  ${table}: ${Math.min(i + BATCH, rows.length)}/${rows.length}`);
  }
  process.stdout.write('\n');
}

try {
  const categories = await read('categories.json');
  const words = await read('words.json');
  console.log(`Supabase: ${URL_}${DRY ? '  (dry run)' : ''}`);
  await upsert('categories', categories); // аввал категорияҳо
  await upsert('words', words);
  console.log(`\nТайёр: ${categories.length} категория, ${words.length} калима.`);
} catch (e) {
  console.error(`\nХато: ${e instanceof Error ? e.message : e}`);
  if (/ENOENT/.test(String(e))) console.error('Аввал `npm run export:firestore`-ро иҷро кунед (файлҳои data/*.json лозиманд).');
  if (/HTTP 401|HTTP 403/.test(String(e))) console.error('Калид нодуруст аст: калиди service_role лозим (на anon).');
  if (/HTTP 404|42P01/.test(String(e))) console.error('Ҷадвалҳо нестанд: аввал supabase/schema.sql-ро дар SQL Editor иҷро кунед.');
  process.exit(1);
}
