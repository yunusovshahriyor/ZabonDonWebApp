// Хонандаи сабуки Supabase (Postgres) тавассути REST/PostgREST, бе SDK.
// Калиди `anon` барои хондани оммавӣ аст (RLS танҳо SELECT-ро иҷозат медиҳад) ва махфӣ нест; онро ҳангоми сохтан гузоред:
//   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
//   EXPO_PUBLIC_SUPABASE_ANON_KEY=...
// Агар гузошта нашуда бошад, барнома мӯҳтаворо аз Firestore мехонад (ҷойгузини пештара).

export const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const supabaseConfigured = SUPABASE_URL.length > 0 && SUPABASE_ANON_KEY.length > 0;

const PAGE = 1000; // ҳадди пешфарзи PostgREST дар як дархост

/** Ҳамаи сатрҳои ҷадвал (бо саҳифабандии Range); `query` — қисми query-string, мас. "select=id,ru&order=sort_order.asc". */
export async function selectAll<T>(table: string, query: string, signal?: AbortSignal): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
      signal,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        Range: `${from}-${from + PAGE - 1}`,
        'Range-Unit': 'items',
      },
    });
    if (res.status === 416) return out; // диапазон аз охири ҷадвал гузашт (шумораи сатрҳо ба PAGE баробар буд)
    if (!res.ok) throw new Error(`Supabase ${table}: HTTP ${res.status}`);
    const rows = (await res.json()) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}
