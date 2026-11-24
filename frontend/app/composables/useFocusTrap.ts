import { nextTick, onBeforeUnmount, onMounted, type Ref } from 'vue';
import { nextFocusIndex } from '../utils/focus';

export interface FocusTrapOptions {
  onEscape?: () => void;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function useFocusTrap(container: Ref<HTMLElement | null | undefined>, options: FocusTrapOptions = {}) {
  let trigger: HTMLElement | null = null;

  function focusables(): HTMLElement[] {
    const el = container.value;
    if (!el) return [];
    return Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE));
  }

  function onKeydown(e: KeyboardEvent) {
    const el = container.value;
    if (!el) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      options.onEscape?.();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = focusables();
    e.preventDefault();
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = nextFocusIndex(current, items.length, e.shiftKey);
    items[next]?.focus();
  }

  onMounted(() => {
    trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.addEventListener('keydown', onKeydown);
    nextTick(() => focusables()[0]?.focus());
  });

  onBeforeUnmount(() => {
    document.removeEventListener('keydown', onKeydown);
    const t = trigger;
    trigger = null;
    if (t && t.isConnected) {
      try {
        t.focus();
      } catch {
        /* 触发元素不可聚焦时忽略 */
      }
    }
  });
}
