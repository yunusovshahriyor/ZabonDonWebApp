import { useSyncExternalStore } from 'react';
import { ErrorKind, bool, changedSince, countDocuments, errorKindOf, listDocuments, num, str, type Doc } from './firestore';

// ---------- Намудҳо (мувофиқи Android: CategoriesRepository / WordsRepository) ----------
export type Category = {
  id: string;
  titleTg: string;
  titleRu: string;
  order: number;
  imageUrl?: string;
  isPremium: boolean;
  /** Сатҳи душворӣ 1–5 (0 — муайян нашудааст). */
  level: number;
};

export type Word = {
  id: string;
  categoryId: string;
  ru: string;
  tj: string;
  exRu: string;
  exTj: string;
  /** URL-и акси калима (Firebase Storage); агар набошад — ҳарфи аввал нишон дода мешавад. */
  image?: string;
  order: number;
};

export type ContentStatus = 'loading' | 'ready' | 'error';
type State = { status: ContentStatus; errorKind?: ErrorKind; categories: Category[]; words: Word[] };

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// ---------- Мағоза ----------
let state: State = { status: 'loading', categories: [], words: [] };
let version = 0;
let started = false;
let refreshing = false;
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  version += 1;
  listeners.forEach((l) => l());
}

/** Баъди ҳар тағйири мундариҷа (барои ҳисоби оморе, ки аз шумораи калимаҳо вобаста аст). */
export function onContentChange(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useContent(): State {
  useSyncExternalStore(onContentChange, () => version);
  return state;
}

export const getAllWords = () => state.words;
export const getCategories = () => state.categories;
export const getCategory = (id: string) => state.categories.find((c) => c.id === id);
export const getWordsByCategory = (id: string) => state.words.filter((w) => w.categoryId === id);

// ---------- Кэши дискӣ ва қоидаҳои навсозӣ ----------
// Мақсад: камтарин "хондан"-и Firestore (квотаи ройгон 50 000/рӯз; боргирии пурра ≈ 1 170 хондан).
//  • Боргирии пурра — танҳо бори аввал (ё агар кэш набошад / аз 30 рӯз гузашта бошад / шумора мувофиқ наояд).
//  • Баъд: на бештар аз як санҷиш дар CHECK_TTL; дар ин вақт 0 хондан.
//  • Санҷиш: танҳо ҳуҷҷатҳои бо updatedAt нав (ҳадди ақал 1 хондан барои ҳар коллексия) + шумора (1–2 хондан).
//  • Агар шумораи ҳуҷҷатҳо бо кэш мувофиқ набошад (калима нест шудааст) — як навсозии пурра.
//  • Хато (аз ҷумла квота): кэш нигоҳ дошта мешавад ва то ERROR_BACKOFF дубора кӯшиш намешавад.
const CACHE_KEY = 'zabondon_content_v2';
const CHECK_TTL_MS = 30 * 60 * 1000;
const FORCE_MIN_MS = 60 * 1000;
const ERROR_BACKOFF_MS = 5 * 60 * 1000;
const FULL_TTL_MS = 30 * 24 * 60 * 60 * 1000;

type Cache = {
  categories: Category[];
  words: Word[];
  /** Ҳамаи id-ҳои ҳуҷҷатҳои коллексия (аз ҷумла рад кардашуда), барои муқоисаи шумора. */
  catIds: string[];
  wordIds: string[];
  /** Бузургтарин updatedAt, ки дида шуд (барои навсозии афзоишӣ). */
  maxCat: number;
  maxWord: number;
  syncedAt: number;
  fullAt: number;
  errorAt?: number;
};

const CAT_FIELDS = ['id', 'title_tg', 'title', 'title_ru', 'order', 'imageUrl', 'iconUrl', 'isPremium', 'premium', 'isActive', 'level', 'updatedAt'];
const WORD_FIELDS = [
  'categoryId', 'category', 'catId', 'russian', 'ru', 'RU', 'tajik', 'tg', 'TJ',
  'exampleRu', 'example_ru', 'sampleRu', 'exampleTg', 'example_tg', 'sampleTg',
  'imageUrl', 'image', 'photoUrl', 'iconUrl', 'order', 'updatedAt',
];

function parseCategory(d: Doc): Category | null {
  if (!bool(d, ['isActive'], true)) return null;
  const c: Category = {
    id: str(d, 'id') || d.id,
    titleTg: str(d, 'title_tg', 'title'),
    titleRu: str(d, 'title_ru'),
    order: num(d, 'order'),
    imageUrl: str(d, 'imageUrl', 'iconUrl') || undefined,
    isPremium: bool(d, ['isPremium', 'premium'], false),
    level: Math.max(0, Math.min(5, num(d, 'level'))),
  };
  return c.id && (c.titleTg || c.titleRu) ? c : null;
}

function parseWord(d: Doc): Word | null {
  const w: Word = {
    id: d.id,
    categoryId: str(d, 'categoryId', 'category', 'catId'),
    ru: cap(str(d, 'russian', 'ru', 'RU')),
    tj: cap(str(d, 'tajik', 'tg', 'TJ')),
    exRu: cap(str(d, 'exampleRu', 'example_ru', 'sampleRu')),
    exTj: cap(str(d, 'exampleTg', 'example_tg', 'sampleTg')),
    image: str(d, 'imageUrl', 'image', 'photoUrl', 'iconUrl') || undefined,
    order: num(d, 'order'),
  };
  return w.categoryId && w.ru && w.tj ? w : null;
}

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;
const maxUpdated = (docs: Doc[], from: number) => docs.reduce((m, d) => Math.max(m, num(d, 'updatedAt')), from);

function readCache(): Cache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Cache;
    return Array.isArray(c.words) && Array.isArray(c.categories) && Array.isArray(c.wordIds) && Array.isArray(c.catIds) ? c : null;
  } catch {
    return null;
  }
}

function writeCache(c: Cache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch {
    /* кэш дастнорас аст (ҷой нест / ҳолати хусусӣ) */
  }
}

/** Боргирии пурраи ҳарду коллексия (≈ 1 170 хондан). */
async function fullFetch(): Promise<Cache> {
  const [catDocs, wordDocs] = await Promise.all([listDocuments('categories', CAT_FIELDS), listDocuments('words', WORD_FIELDS)]);
  const now = Date.now();
  return {
    categories: catDocs.map(parseCategory).filter((x): x is Category => !!x).sort(byOrder),
    words: wordDocs.map(parseWord).filter((x): x is Word => !!x).sort(byOrder),
    catIds: catDocs.map((d) => d.id),
    wordIds: wordDocs.map((d) => d.id),
    maxCat: maxUpdated(catDocs, 0),
    maxWord: maxUpdated(wordDocs, 0),
    syncedAt: now,
    fullAt: now,
  };
}

/** Тағйирот ба рӯйхат: ҳуҷҷати нав/тағйирёфта иваз мешавад; агар акнун рад мешавад (масалан ғайрифаъол шуд) — бардошта мешавад. */
function applyChanges<T extends { id: string; order: number }>(list: T[], docs: Doc[], parse: (d: Doc) => T | null): T[] {
  if (docs.length === 0) return list;
  const map = new Map(list.map((x) => [x.id, x]));
  for (const d of docs) {
    map.delete(d.id);
    const fieldId = str(d, 'id'); // категория: id-и дохилӣ метавонад аз id-и ҳуҷҷат фарқ кунад
    if (fieldId) map.delete(fieldId);
    const item = parse(d);
    if (item) map.set(item.id, item);
  }
  return [...map.values()].sort(byOrder);
}

/**
 * Навсозии афзоишӣ: танҳо тағйирот + санҷиши шумора. Агар шумора мувофиқ набошад, null (навсозии пурра лозим).
 * Хондан: ≈ 1 + 1 (тағйирот, агар холӣ) + 1 + 2 (шумора) ≈ 5.
 */
async function incrementalSync(c: Cache): Promise<Cache | null> {
  const [catDocs, wordDocs] = await Promise.all([
    c.maxCat > 0 ? changedSince('categories', CAT_FIELDS, c.maxCat) : Promise.resolve([] as Doc[]),
    c.maxWord > 0 ? changedSince('words', WORD_FIELDS, c.maxWord) : Promise.resolve([] as Doc[]),
  ]);
  const catIds = new Set(c.catIds);
  const wordIds = new Set(c.wordIds);
  catDocs.forEach((d) => catIds.add(d.id));
  wordDocs.forEach((d) => wordIds.add(d.id));

  const [catN, wordN] = await Promise.all([countDocuments('categories'), countDocuments('words')]);
  if (catN !== catIds.size || wordN !== wordIds.size) return null; // ҳуҷҷат нест шудааст (ё бе updatedAt илова шудааст)

  return {
    ...c,
    categories: applyChanges(c.categories, catDocs, parseCategory),
    words: applyChanges(c.words, wordDocs, parseWord),
    catIds: [...catIds],
    wordIds: [...wordIds],
    maxCat: maxUpdated(catDocs, c.maxCat),
    maxWord: maxUpdated(wordDocs, c.maxWord),
    syncedAt: Date.now(),
    errorAt: undefined,
  };
}

async function refresh(cache: Cache | null) {
  if (refreshing) return;
  refreshing = true;
  try {
    let next: Cache;
    if (!cache || Date.now() - cache.fullAt > FULL_TTL_MS) next = await fullFetch();
    else next = (await incrementalSync(cache)) ?? (await fullFetch());
    writeCache(next);
    set({ status: 'ready', categories: next.categories, words: next.words });
  } catch (e) {
    if (cache) {
      // Кэш ҳаст — сайт кор мекунад; ҳамон лаҳза такроран кӯшиш намекунем (махсусан барои хатои квота).
      writeCache({ ...cache, errorAt: Date.now() });
    } else {
      set({ status: 'error', errorKind: errorKindOf(e), categories: [], words: [] });
    }
  } finally {
    refreshing = false;
  }
}

/**
 * Мундариҷаро барои сайт омода мекунад: кэш фавран нишон дода мешавад; Firestore танҳо вақте мехонда мешавад, ки лозим бошад
 * (кэш нест, аз CHECK_TTL гузашт ё force). `force` аз FORCE_MIN зудтар такрор намешавад.
 */
export function loadContent(force = false) {
  if (started && !force) return;
  started = true;

  const cache = readCache();
  if (cache) set({ status: 'ready', categories: cache.categories, words: cache.words });
  else set({ status: 'loading', categories: [], words: [] });

  if (cache) {
    const now = Date.now();
    const age = now - cache.syncedAt;
    if (force ? age < FORCE_MIN_MS : age < CHECK_TTL_MS) return; // кэш тоза аст — 0 хондан
    if (!force && cache.errorAt && now - cache.errorAt < ERROR_BACKOFF_MS) return;
  }
  void refresh(cache);
}

export function retryLoadContent() {
  started = false;
  loadContent(true);
}

// Танҳо дар рушд (npm run web): барои санҷиши дастӣ аз консоли браузер. Дар build-и истеҳсолӣ нест мешавад.
declare const __DEV__: boolean;
if (typeof __DEV__ !== 'undefined' && __DEV__ && typeof window !== 'undefined') {
  (window as unknown as { __content: unknown }).__content = {
    loadContent,
    retryLoadContent,
    snapshot: () => {
      const c = readCache();
      return { status: state.status, errorKind: state.errorKind, cats: state.categories.length, words: state.words.length, cache: c && { syncedAt: c.syncedAt, fullAt: c.fullAt, errorAt: c.errorAt, maxCat: c.maxCat, maxWord: c.maxWord, catIds: c.catIds.length, wordIds: c.wordIds.length } };
    },
    resetStarted: () => {
      started = false;
    },
  };
}
