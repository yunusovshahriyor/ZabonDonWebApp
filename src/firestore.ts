// Хонандаи сабуки Cloud Firestore тавассути REST (бе SDK, бе калид).
// Лоиҳаи Firebase: ҳамон ки барномаи Android ва AdminPanel истифода мебаранд (ruslearn-503f9).
// Хондан бе воридшавӣ кор мекунад, зеро қоидаҳои Firestore барои мӯҳтавои омӯзишӣ хондани оммавӣ медиҳанд.
//
// Қайд оид ба хароҷот: Firestore барои ҳар ҳуҷҷати баргардонидашуда 1 "хондан" ҳисоб мекунад (квотаи ройгон 50 000/рӯз).
// Барои ҳамин content.ts каталогро як маротиба мехонад ва баъд танҳо тағйиротро (changedSince) ва шумораро (countDocuments) мегирад.

export const FIREBASE_PROJECT_ID = 'ruslearn-503f9';
const BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

type FsValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
};
type FsDoc = { name: string; fields?: Record<string, FsValue> };

export type Doc = { id: string; fields: Record<string, FsValue> };

/** Намуди хато: quota — квотаи рӯзонаи Firestore тамом шудааст (HTTP 429), network — шабака нест. */
export type ErrorKind = 'quota' | 'network' | 'other';

export class FirestoreError extends Error {
  kind: ErrorKind;
  status?: number;
  constructor(message: string, kind: ErrorKind, status?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

export function errorKindOf(e: unknown): ErrorKind {
  if (e instanceof FirestoreError) return e.kind;
  // fetch() ҳангоми набудани шабака TypeError мепартояд
  if (e instanceof TypeError) return 'network';
  return 'other';
}

async function request(url: string, init?: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    throw new FirestoreError(String(e), 'network');
  }
  if (!res.ok) {
    throw new FirestoreError(`Firestore HTTP ${res.status}`, res.status === 429 ? 'quota' : 'other', res.status);
  }
  const json = await res.json();
  // runQuery/runAggregationQuery хатоҳоро гоҳо дар унсури массив мебароранд
  if (Array.isArray(json)) {
    const bad = json.find((x) => x && typeof x === 'object' && 'error' in x) as { error?: { code?: number } } | undefined;
    if (bad?.error) throw new FirestoreError('Firestore error', bad.error.code === 429 ? 'quota' : 'other', bad.error.code);
  }
  return json;
}

const toDoc = (d: FsDoc): Doc => ({ id: d.name.split('/').pop() ?? '', fields: d.fields ?? {} });

/** Ҳамаи ҳуҷҷатҳои коллексия (бо саҳифабандӣ); `fields` — маскаи майдонҳо барои сабук кардани ҷавоб. Ҳар ҳуҷҷат = 1 хондан. */
export async function listDocuments(collection: string, fields: string[], signal?: AbortSignal): Promise<Doc[]> {
  const out: Doc[] = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({ pageSize: '500' });
    for (const f of fields) params.append('mask.fieldPaths', f);
    if (pageToken) params.set('pageToken', pageToken);
    const json = (await request(`${BASE}/${collection}?${params.toString()}`, { signal })) as { documents?: FsDoc[]; nextPageToken?: string };
    for (const d of json.documents ?? []) out.push(toDoc(d));
    pageToken = json.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

/** Танҳо ҳуҷҷатҳои бо `updatedAt > after` (тағйирёфта/нав). Хондан = шумораи ҳуҷҷатҳои баргашта (ҳадди ақал 1). */
export async function changedSince(collection: string, fields: string[], after: number): Promise<Doc[]> {
  const body = {
    structuredQuery: {
      from: [{ collectionId: collection }],
      where: { fieldFilter: { field: { fieldPath: 'updatedAt' }, op: 'GREATER_THAN', value: { integerValue: String(Math.floor(after)) } } },
      orderBy: [{ field: { fieldPath: 'updatedAt' }, direction: 'ASCENDING' }],
      select: { fields: fields.map((fieldPath) => ({ fieldPath })) },
    },
  };
  const json = (await request(`${BASE}:runQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })) as { document?: FsDoc }[];
  return json.filter((r) => r.document).map((r) => toDoc(r.document as FsDoc));
}

/** Шумораи ҳуҷҷатҳои коллексия бо агрегатсия: 1 хондан барои ҳар 1 000 ҳуҷҷат (на барои ҳар ҳуҷҷат). */
export async function countDocuments(collection: string): Promise<number> {
  const body = {
    structuredAggregationQuery: {
      structuredQuery: { from: [{ collectionId: collection }] },
      aggregations: [{ alias: 'n', count: {} }],
    },
  };
  const json = (await request(`${BASE}:runAggregationQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })) as { result?: { aggregateFields?: { n?: FsValue } } }[];
  const n = json.find((r) => r.result)?.result?.aggregateFields?.n;
  return Number(n?.integerValue ?? 0);
}

/** Аввалин майдони ғайрихолии сатрӣ аз рӯйхати калидҳо (мисли LearningContentFields.str дар Android). */
export function str(doc: Doc, ...keys: string[]): string {
  for (const k of keys) {
    const v = doc.fields[k]?.stringValue?.trim();
    if (v) return v;
  }
  return '';
}

export function num(doc: Doc, ...keys: string[]): number {
  for (const k of keys) {
    const v = doc.fields[k];
    if (!v) continue;
    if (v.integerValue !== undefined) return Number(v.integerValue);
    if (v.doubleValue !== undefined) return v.doubleValue;
  }
  return 0;
}

export function bool(doc: Doc, keys: string[], fallback: boolean): boolean {
  for (const k of keys) {
    const v = doc.fields[k]?.booleanValue;
    if (v !== undefined) return v;
  }
  return fallback;
}
