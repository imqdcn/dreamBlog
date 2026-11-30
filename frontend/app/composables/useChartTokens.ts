import { CHART_TOKEN_NAMES, type ChartTokens } from '../utils/chart-theme';

/**
 * 读取图表所需令牌的计算值（canvas 无法解析 CSS 变量）。仅在浏览器执行；
 * 服务端或令牌缺失时对应值为空串，开发环境下对缺失令牌给出告警。
 */
export function useChartTokens(): ChartTokens {
  const tokens = {} as ChartTokens;
  const style =
    typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null;
  const missing: string[] = [];

  for (const name of CHART_TOKEN_NAMES) {
    const value = style ? style.getPropertyValue(name).trim() : '';
    tokens[name] = value;
    if (style && !value) missing.push(name);
  }

  if (missing.length && import.meta.dev) {
    console.warn(`[useChartTokens] 缺失令牌：${missing.join(', ')}`);
  }
  return tokens;
}
