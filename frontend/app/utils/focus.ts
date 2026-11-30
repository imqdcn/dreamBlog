/**
 * 焦点循环：返回下一个可聚焦元素的索引，在 [0, total) 内环绕。
 * total < 1 时返回 -1（无可聚焦元素）。
 */
export function nextFocusIndex(current: number, total: number, backwards: boolean): number {
  if (!Number.isInteger(total) || total < 1) return -1;
  const step = backwards ? -1 : 1;
  const from = Number.isInteger(current) && current >= 0 && current < total ? current : backwards ? 0 : total - 1;
  return (((from + step) % total) + total) % total;
}
