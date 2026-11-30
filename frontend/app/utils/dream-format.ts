import type { Dream } from '../types/dream';
import { countByDay, countEmotions, dreamDateKey } from './aggregate';

function parse(raw?: string): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

const p2 = (n: number): string => String(n).padStart(2, '0');

/** "YYYY-MM-DD HH:mm"（本地时区），无效返回 "" */
export function formatDateTime(raw?: string): string {
  const d = parse(raw);
  if (!d) return '';
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/** "MM-DD"（本地时区），无效返回 "" */
export function formatMonthDay(raw?: string): string {
  const d = parse(raw);
  if (!d) return '';
  return `${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

/** 摘要优先，缺失取原文；超过 90 个字符截断并加「…」 */
export function dreamExcerpt(d: { summary?: string; rawContent: string }): string {
  const text = d.summary || d.rawContent || '';
  return text.length > 90 ? `${text.slice(0, 90)}…` : text;
}

/** "共 N 场梦 · 最近记录 M 月 D 日"；空列表返回 ""；无有效日期时无后缀 */
export function formatJournalMeta(dreams: Dream[]): string {
  if (dreams.length === 0) return '';
  const base = `共 ${dreams.length} 场梦`;
  let latest: string | null = null;
  for (const d of dreams) {
    const k = dreamDateKey(d);
    if (k && (latest === null || k > latest)) latest = k;
  }
  if (!latest) return base;
  const [, m, day] = latest.split('-');
  return `${base} · 最近记录 ${Number(m)} 月 ${Number(day)} 日`;
}

/** "N 场梦 · M 种情绪 · 自 YYYY-MM-DD 起"；无有效日期时省略后缀 */
export function formatStatsMeta(dreams: Dream[]): string {
  const base = `${dreams.length} 场梦 · ${countEmotions(dreams).length} 种情绪`;
  const days = countByDay(dreams);
  return days.length > 0 ? `${base} · 自 ${days[0]![0]} 起` : base;
}
