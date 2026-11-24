import type { IconName } from './icons';

export type NavGroup = 'browse' | 'create' | 'manage';

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  group: NavGroup;
  ownerOnly: boolean;
}

/** 「记录一场梦」沿用现有跳转，由 /journal 的 ?record=1 监听器打开弹窗 */
export const RECORD_LINK = '/journal?record=1';

/** 需求 2.5 的 10 项，按展示顺序 */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: '日记流', icon: 'house', group: 'browse', ownerOnly: false },
  { to: '/calendar', label: '梦境日历', icon: 'calendar', group: 'browse', ownerOnly: false },
  { to: '/universe', label: '梦境宇宙', icon: 'compass', group: 'browse', ownerOnly: false },
  { to: '/archive', label: '存档冒险', icon: 'swords', group: 'browse', ownerOnly: false },
  { to: '/stats', label: '统计', icon: 'chart-line', group: 'browse', ownerOnly: false },
  { to: '/journal', label: '梦境手记', icon: 'file-text', group: 'create', ownerOnly: false },
  { to: '/stories', label: '梦的另一种可能', icon: 'book-open', group: 'create', ownerOnly: false },
  { to: '/favorites', label: '珍藏的梦', icon: 'heart', group: 'create', ownerOnly: false },
  { to: '/assistant', label: '梦境分析助手', icon: 'bot', group: 'manage', ownerOnly: true },
  { to: '/settings', label: '小屋设置', icon: 'settings', group: 'manage', ownerOnly: true },
];

const GROUP_TITLES: ReadonlyArray<{ group: NavGroup; title: '浏览' | '创作' | '管理' }> = [
  { group: 'browse', title: '浏览' },
  { group: 'create', title: '创作' },
  { group: 'manage', title: '管理' },
];

export interface NavModel {
  groups: Array<{ group: NavGroup; title: '浏览' | '创作' | '管理'; items: NavItem[] }>;
  showRecord: boolean;
  footer: 'login' | 'logout';
}

export function navModel(isOwner: boolean): NavModel {
  const groups = GROUP_TITLES.map(({ group, title }) => ({
    group,
    title,
    items: NAV_ITEMS.filter((i) => i.group === group && (isOwner || !i.ownerOnly)),
  })).filter((g) => g.items.length > 0);
  return { groups, showRecord: isOwner, footer: isOwner ? 'logout' : 'login' };
}

export interface TabItem {
  key: 'home' | 'calendar' | 'record' | 'stories' | 'more';
  to?: string;
  label: string;
  icon: IconName;
  ownerOnly: boolean;
}

const TAB_ITEMS: readonly TabItem[] = [
  { key: 'home', to: '/', label: '日记流', icon: 'house', ownerOnly: false },
  { key: 'calendar', to: '/calendar', label: '日历', icon: 'calendar', ownerOnly: false },
  { key: 'record', to: RECORD_LINK, label: '记录', icon: 'plus', ownerOnly: true },
  { key: 'stories', to: '/stories', label: '故事', icon: 'book-open', ownerOnly: false },
  { key: 'more', label: '更多', icon: 'ellipsis', ownerOnly: false },
];

export function tabModel(isOwner: boolean): TabItem[] {
  return TAB_ITEMS.filter((t) => isOwner || !t.ownerOnly).map((t) => ({ ...t }));
}

/** '/' 仅匹配 '/'；其余在路径段边界上做前缀匹配。path 中的查询串与哈希被忽略。 */
export function isNavActive(itemTo: string, path: string): boolean {
  const p = path.split(/[?#]/)[0] ?? '';
  if (itemTo === '/') return p === '/';
  return p === itemTo || p.startsWith(`${itemTo}/`);
}

export function activeNavTo(path: string): string | null {
  return NAV_ITEMS.find((i) => isNavActive(i.to, path))?.to ?? null;
}
