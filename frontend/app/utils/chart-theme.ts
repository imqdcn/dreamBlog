/** 图表主题：canvas 无法解析 CSS 变量，因此由运行时读取令牌的实际值后传入。纯函数，不触碰 DOM。 */
export const CHART_TOKEN_NAMES = [
  '--ink-600',
  '--ink-700',
  '--ink-750',
  '--ink-800',
  '--ink-850',
  '--text-1',
  '--text-2',
  '--text-3',
  '--teal-300',
  '--teal-400',
  '--amber-300',
  '--emotion-joyful',
  '--emotion-peaceful',
  '--emotion-neutral',
  '--emotion-anxious',
  '--emotion-fearful',
  '--emotion-sad',
  '--emotion-bizarre',
  '--emotion-unknown',
  '--heat-1',
  '--font-ui',
] as const;

export type ChartTokens = Record<(typeof CHART_TOKEN_NAMES)[number], string>;

/** 生成传给 echarts.registerTheme 的主题对象 */
export function buildChartTheme(t: ChartTokens): Record<string, unknown> {
  const axis = {
    axisLine: { show: true, lineStyle: { color: t['--ink-600'], width: 1 } },
    axisTick: { show: false },
    axisLabel: { color: t['--text-3'], fontSize: 11, fontFamily: t['--font-ui'] },
    splitLine: { show: true, lineStyle: { color: t['--ink-700'], width: 1 } },
    nameTextStyle: { color: t['--text-3'], fontSize: 11, fontFamily: t['--font-ui'] },
  };
  return {
    backgroundColor: 'transparent',
    color: [t['--teal-400'], t['--amber-300'], t['--teal-300']],
    textStyle: { color: t['--text-2'], fontFamily: t['--font-ui'] },
    tooltip: {
      backgroundColor: t['--ink-800'],
      borderColor: t['--ink-600'],
      borderWidth: 1,
      textStyle: { color: t['--text-1'], fontFamily: t['--font-ui'] },
      axisPointer: {
        lineStyle: { color: t['--ink-600'] },
        crossStyle: { color: t['--ink-600'] },
      },
    },
    categoryAxis: axis,
    valueAxis: axis,
    timeAxis: axis,
    logAxis: axis,
  };
}
