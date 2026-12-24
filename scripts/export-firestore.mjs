#!/usr/bin/env node
// Содироти категорияҳо ва калимаҳо аз Firestore (REST, бе воридшавӣ — қоидаҳо хондани оммавиро иҷозат медиҳанд)
// ба файлҳои JSON дар папкаи data/. Бо Node.js 18+ кор мекунад (fetch дохилӣ аст).
//
//   node scripts/export-firestore.mjs
//
// Натиҷа:
//   data/categories.json   — категорияҳо (сохтори ягона, барои import-supabase.mjs)
//   data/words.json        — калимаҳо
//   data/firestore-raw.json — нусхаи хоми ҳуҷҷатҳо (захира)
//
// Майдонҳои алтернативӣ (ru/russian/RU ва ғ.) ҳамон тавр хонда мешаванд, ки дар src/content.ts.

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = process.env.FIREBASE_PROJECT_ID || 'ruslearn-503f9';
const BASE = process.env.FIRESTORE_BASE_URL || `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const PAGE_SIZE = 300;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch(url);
    if (res.ok) return res.json();
    if (res.status === 429 || res.status >= 500) {
      // 429 = квотаи Firebase тамом шудааст (ё дархостҳо хеле зуд). Якчанд маротиба бо таваққуф кӯшиш мекунем.
      const wait = Math.min(30000, 1500 * 2 ** (attempt - 1));
      console.warn(`  ! HTTP ${res.status} — ${Math.round(wait / 1000)} сония интизор мешавем (кӯшиши ${attempt}/6)…`);
      await sleep(wait);
      continue;
    }
    throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  throw new Error(
    'Firestore ба дархостҳо «Quota exceeded» (429) бармегардонад. Квотаи лоиҳаро дар Firebase Console (Usage and billing) тафтиш кунед ' +
      'ё пас аз барқарор шудани квота аз нав кӯшиш кунед.',
  );
}

async function listAll(collection) {
  const docs = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({ pageSize: String(PAGE_SIZE) });
    if (pageToken) params.set('pageToken', pageToken);
    const json = await fetchJson(`${BASE}/${collection}?${params}`);
    for (const d of json.documents ?? []) docs.push({ id: d.name.split('/').pop(), fields: d.fields ?? {} });
    pageToken = json.nextPageToken ?? '';
    process.stdout.write(`\r  ${collection}: ${docs.length} ҳуҷҷат…`);
  } while (pageToken);
  process.stdout.write('\n');
  return docs;
}

// ---- Ёридиҳандаҳои майдонҳо (мисли src/firestore.ts) ----
const str = (doc, ...keys) => {
  for (const k of keys) {
    const v = doc.fields[k]?.stringValue?.trim();
    if (v) return v;
  }
  return '';
};
const num = (doc, ...keys) => {
  for (const k of keys) {
    const v = doc.fields[k];
    if (!v) continue;
    if (v.integerValue !== undefined) return Number(v.integerValue);
    if (v.doubleValue !== undefined) return v.doubleValue;
  }
  return 0;
};
const bool = (doc, keys, fallback) => {
  for (const k of keys) {
    const v = doc.fields[k]?.booleanValue;
    if (v !== undefined) return v;
  }
  return fallback;
};

console.log(`Firestore: ${BASE}`);
const [catDocs, wordDocs] = [await listAll('categories'), await listAll('words')];

const categories = catDocs
  .map((d) => ({
    id: str(d, 'id') || d.id,
    title_tg: str(d, 'title_tg', 'title'),
    title_ru: str(d, 'title_ru'),
    sort_order: Math.round(num(d, 'order')),
    image_url: str(d, 'imageUrl', 'iconUrl') || null,
    is_premium: bool(d, ['isPremium', 'premium'], false),
    is_active: bool(d, ['isActive'], true),
    level: Math.max(0, Math.min(5, Math.round(num(d, 'level')))),
  }))
  .filter((c) => c.id && (c.title_tg || c.title_ru))
  .sort((a, b) => a.sort_order - b.sort_order);

const words = wordDocs
  .map((d) => ({
    id: d.id,
    category_id: str(d, 'categoryId', 'category', 'catId'),
    ru: str(d, 'russian', 'ru', 'RU'),
    tj: str(d, 'tajik', 'tg', 'TJ'),
    example_ru: str(d, 'exampleRu', 'example_ru', 'sampleRu'),
    example_tj: str(d, 'exampleTg', 'example_tg', 'sampleTg'),
    image_url: str(d, 'imageUrl', 'image', 'photoUrl', 'iconUrl') || null,
    sort_order: Math.round(num(d, 'order')),
  }))
  .filter((w) => w.category_id && w.ru && w.tj)
  .sort((a, b) => a.sort_order - b.sort_order);

const skippedCats = catDocs.length - categories.length;
const skippedWords = wordDocs.length - words.length;

await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, 'categories.json'), JSON.stringify(categories, null, 2));
await writeFile(join(OUT, 'words.json'), JSON.stringify(words, null, 2));
await writeFile(join(OUT, 'firestore-raw.json'), JSON.stringify({ exportedAt: new Date().toISOString(), categories: catDocs, words: wordDocs }));

const orphan = words.filter((w) => !categories.some((c) => c.id === w.category_id)).length;
console.log(`\nТайёр:`);
console.log(`  категорияҳо: ${categories.length}${skippedCats ? ` (${skippedCats} гузаронида нашуд: бе ном)` : ''}`);
console.log(`  калимаҳо:    ${words.length}${skippedWords ? ` (${skippedWords} гузаронида нашуд: бе категория/русӣ/тоҷикӣ)` : ''}`);
if (orphan) console.log(`  огоҳӣ: ${orphan} калима ба категорияи номавҷуд ишора мекунад (дар Supabase мемонад, дар барнома нишон дода намешавад).`);
console.log(`  файлҳо: ${OUT}`);
