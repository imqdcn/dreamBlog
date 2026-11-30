import {
  ArrowLeft,
  BookOpen,
  Bot,
  Calendar,
  ChartLine,
  Check,
  CircleAlert,
  CircleCheck,
  Compass,
  Ellipsis,
  FileText,
  Heart,
  House,
  LogIn,
  LogOut,
  Menu,
  Plus,
  Settings,
  Sparkles,
  Star,
  Swords,
  Trash2,
  X,
} from '@lucide/vue';

/**
 * 界面图标注册表（需求 1.10、2.5）。
 * 不注册 download：现有功能没有导出。
 * swords 为需求 2.6 允许替换的候选；如风格不符，将其改为 Scroll 即可。
 */
export const ICONS = {
  house: House,
  calendar: Calendar,
  compass: Compass,
  swords: Swords,
  'chart-line': ChartLine,
  'file-text': FileText,
  'book-open': BookOpen,
  heart: Heart,
  bot: Bot,
  settings: Settings,
  'log-in': LogIn,
  'log-out': LogOut,
  plus: Plus,
  x: X,
  menu: Menu,
  ellipsis: Ellipsis,
  'arrow-left': ArrowLeft,
  star: Star,
  trash: Trash2,
  'circle-alert': CircleAlert,
  'circle-check': CircleCheck,
  sparkles: Sparkles,
  check: Check,
} as const;

export type IconName = keyof typeof ICONS;
