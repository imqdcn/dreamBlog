import type { EChartsOption } from 'echarts';
import { emotionMeta, type Dream } from '../types/dream';
import { countByDay, countEmotions, countKeywords, emotionTrend } from './aggregate';
import type { ChartTokens } from './chart-theme';

/** 热力档位：0 无梦，1 一个梦，2 两个及以上 */
export function heatLevel(count: number): 0 | 1 | 2 {
  if (!(count > 0)) return 0;
  return count >= 2 ? 2 : 1;
}

/** 把 emotionMeta 返回的 var(--emotion-x) 解析为 ChartTokens 中的实际色值 */
function emotionColor(cssVar: string, t: ChartTokens): string {
  const m = /^var\((--[\w-]+)\)$/.exec(cssVar);
  const name = m?.[1] as keyof ChartTokens | undefined;
  return (name && t[name]) || t['--emotion-unknown'];
}

/** 情绪趋势折线图 */
export function buildTrendOption(dreams: Dream[], t: ChartTokens): EChartsOption {
  const trend = emotionTrend(dreams);
  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 40, right: 20, top: 30, bottom: 40 },
    xAxis: { type: 'category', data: trend.map((p) => p[0]) },
    yAxis: { type: 'value', min: -1, max: 1, interval: 1, name: '情绪分' },
    series: [
      {
        name: '平均情绪分',
        type: 'line',
        smooth: true,
        data: trend.map((p) => p[1]),
        lineStyle: { color: t['--teal-400'], width: 2 },
        itemStyle: { color: t['--ink-850'], borderColor: t['--teal-400'], borderWidth: 2 },
        symbol: 'circle',
        symbolSize: 6,
        areaStyle: { color: t['--teal-400'], opacity: 0.15 },
      },
    ],
  };
}

/** 情绪分布柱状图：数据中出现的每种情绪一根柱 */
export function buildEmotionBarOption(dreams: Dream[], t: ChartTokens): EChartsOption {
  const counts = countEmotions(dreams);
  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 50, right: 20, top: 24, bottom: 30 },
    xAxis: { type: 'category', data: counts.map((c) => emotionMeta(c.emotion).label) },
    yAxis: { type: 'value', minInterval: 1 },
    series: [
      {
        type: 'bar',
        barWidth: '50%',
        data: counts.map((c) => ({
          value: c.count,
          itemStyle: { color: emotionColor(emotionMeta(c.emotion).color, t), borderRadius: 4 },
        })),
        label: {
          show: true,
          position: 'top',
          fontSize: 12,
          fontWeight: 500,
          color: t['--text-2'],
        },
      },
    ],
  };
}

/** 词云配色：按 value / maxValue 分四档，颜色与字重固定，与输入顺序无关 */
export function keywordStyles(
  words: Array<{ name: string; value: number }>,
  t: ChartTokens
): Array<{ name: string; value: number; textStyle: { color: string; fontWeight: 400 | 600 } }> {
  const max = words.reduce((m, w) => Math.max(m, w.value), 0);
  return words.map((w) => {
    const r = max > 0 ? w.value / max : 0;
    const textStyle: { color: string; fontWeight: 400 | 600 } =
      r >= 0.75
        ? { color: t['--teal-300'], fontWeight: 600 }
        : r >= 0.5
          ? { color: t['--amber-300'], fontWeight: 600 }
          : r >= 0.25
            ? { color: t['--emotion-sad'], fontWeight: 400 }
            : { color: t['--emotion-bizarre'], fontWeight: 400 };
    return { name: w.name, value: w.value, textStyle };
  });
}

/** 关键词云 */
export function buildWordcloudOption(dreams: Dream[], t: ChartTokens): EChartsOption {
  const words = countKeywords(dreams);
  return {
    tooltip: { show: true },
    series: [
      {
        type: 'wordCloud',
        shape: 'circle',
        sizeRange: [14, 48],
        rotationRange: [-45, 45],
        gridSize: 8,
        drawOutOfBound: false,
        data: keywordStyles(words, t),
      },
    ] as any,
  };
}

/** 某年全部日期（YYYY-MM-DD），按 UTC 推进以避免夏令时影响 */
function datesOfYear(year: string): string[] {
  const y = Number(year);
  const out: string[] = [];
  for (let d = new Date(Date.UTC(y, 0, 1)); d.getUTCFullYear() === y; d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/**
 * 日历热力图：整年范围，12px 方格 + 3px 间距，三档离散色。
 * ECharts 5.6 的 calendar.itemStyle.borderRadius 不生效（日历格底只画矩形），
 * 因此由系列覆盖整年每一天（无梦日 value=0），圆角与描边写在系列上；
 * tooltip 对 0 返回空串，保持「只有有梦的日期才有提示」。
 */
export function buildCalendarOption(dreams: Dream[], t: ChartTokens): EChartsOption {
  const byDay = countByDay(dreams);
  const year =
    byDay.length > 0 ? byDay[byDay.length - 1]![0].slice(0, 4) : String(new Date().getFullYear());
  const counts = new Map(byDay.map(([date, n]) => [date, n] as const));
  const levelColor = [t['--ink-750'], t['--heat-1'], t['--teal-400']] as const;
  return {
    tooltip: {
      formatter: (p: any) => (p.value[1] > 0 ? `${p.value[0]}：${p.value[1]} 个梦` : ''),
    },
    calendar: {
      range: year,
      cellSize: [15, 15],
      itemStyle: { color: 'transparent', borderWidth: 0 },
      dayLabel: { color: t['--text-3'], fontSize: 10 },
      monthLabel: { color: t['--text-3'], fontSize: 10 },
      yearLabel: { show: false },
      splitLine: { show: false },
    },
    series: [
      {
        type: 'heatmap',
        coordinateSystem: 'calendar',
        itemStyle: { borderColor: t['--ink-850'], borderWidth: 1.5, borderRadius: 3 },
        data: datesOfYear(year).map((date) => {
          const n = counts.get(date) ?? 0;
          return { value: [date, n], itemStyle: { color: levelColor[heatLevel(n)] } };
        }),
      },
    ],
  };
}
