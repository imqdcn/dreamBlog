<script setup lang="ts">
import { computed, useSlots } from 'vue';
import type { IconName } from '~/utils/icons';

export type AppButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid';
export type AppButtonSize = 'sm' | 'md' | 'lg';

const props = withDefaults(
  defineProps<{
    variant?: AppButtonVariant;
    size?: AppButtonSize;
    icon?: IconName;
    loading?: boolean;
    loadingText?: string;
    disabled?: boolean;
    pressed?: boolean;
    to?: string;
    ariaLabel?: string;
    type?: 'button' | 'submit';
  }>(),
  {
    variant: 'secondary',
    size: 'md',
    icon: undefined,
    loading: false,
    loadingText: undefined,
    disabled: false,
    pressed: undefined,
    to: undefined,
    ariaLabel: undefined,
    type: 'button',
  },
);

const emit = defineEmits<{ (e: 'click', event: MouseEvent): void }>();
const slots = useSlots();

const hasLabel = computed(() => !!slots.default);
const blocked = computed(() => props.disabled || props.loading);
const iconSize = 16;

if (import.meta.dev && !hasLabel.value && !props.ariaLabel) {
  console.warn('[AppButton] 仅图标按钮必须提供 ariaLabel');
}

const classes = computed(() => [
  'app-btn',
  `app-btn--${props.variant}`,
  `app-btn--${props.size}`,
  {
    'app-btn--disabled': props.disabled,
    'app-btn--loading': props.loading,
    'app-btn--icon-only': !hasLabel.value,
  },
]);

function onClick(event: MouseEvent) {
  if (blocked.value) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  emit('click', event);
}
</script>

<template>
  <NuxtLink
    v-if="to"
    :to="to"
    :class="classes"
    :aria-label="ariaLabel"
    :aria-disabled="blocked ? 'true' : undefined"
    :aria-busy="loading ? 'true' : undefined"
    :tabindex="blocked ? -1 : undefined"
    @click="onClick"
  >
    <span class="app-btn__layer" :class="{ 'app-btn__layer--hidden': loading }">
      <AppIcon v-if="icon" :name="icon" :size="iconSize" />
      <slot />
    </span>
    <span v-if="loading" class="app-btn__layer app-btn__layer--loading" role="status">
      <span class="app-btn__spinner" aria-hidden="true" />
      <span v-if="loadingText">{{ loadingText }}</span>
    </span>
  </NuxtLink>
  <button
    v-else
    :type="type"
    :class="classes"
    :disabled="disabled"
    :aria-label="ariaLabel"
    :aria-pressed="pressed === undefined ? undefined : pressed"
    :aria-busy="loading ? 'true' : undefined"
    :aria-disabled="loading ? 'true' : undefined"
    @click="onClick"
  >
    <span class="app-btn__layer" :class="{ 'app-btn__layer--hidden': loading }">
      <AppIcon v-if="icon" :name="icon" :size="iconSize" />
      <slot />
    </span>
    <span v-if="loading" class="app-btn__layer app-btn__layer--loading" role="status">
      <span class="app-btn__spinner" aria-hidden="true" />
      <span v-if="loadingText">{{ loadingText }}</span>
    </span>
  </button>
</template>

<style scoped>
.app-btn {
  display: inline-grid;
  place-items: center;
  box-sizing: border-box;
  border: 1px solid transparent;
  border-radius: var(--r-md);
  font-family: var(--font-ui);
  font-weight: var(--fw-medium);
  line-height: 1;
  white-space: nowrap;
  text-decoration: none;
  cursor: pointer;
  user-select: none;
  transition:
    background-color var(--dur-1) var(--ease-out),
    color var(--dur-1) var(--ease-out),
    border-color var(--dur-1) var(--ease-out);
}

.app-btn--sm { height: 28px; padding: 0 12px; font-size: var(--fs-meta); }
.app-btn--md { height: 36px; padding: 0 16px; font-size: var(--fs-ui); }
.app-btn--lg { height: 44px; padding: 0 20px; font-size: var(--fs-body); }
.app-btn--icon-only.app-btn--sm { width: 28px; padding: 0; }
.app-btn--icon-only.app-btn--md { width: 36px; padding: 0; }
.app-btn--icon-only.app-btn--lg { width: 44px; padding: 0; }

/* 标签层与加载层叠在同一个 grid 单元，宽度取两者最大值，切换时不变 */
.app-btn__layer {
  grid-area: 1 / 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
.app-btn__layer--hidden { visibility: hidden; }

.app-btn__spinner {
  width: 14px;
  height: 14px;
  box-sizing: border-box;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: app-btn-spin 0.8s linear infinite;
}
@keyframes app-btn-spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .app-btn__spinner { animation-duration: 2.4s; }
}

/* 焦点环：按钮外侧 2px，2px 描边（圆角随按钮 10px + 2px = 12px） */
.app-btn:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: var(--focus-ring-offset);
}

/* Primary */
.app-btn--primary { background: var(--paper-100); color: var(--text-inverse); }
.app-btn--primary:hover { background: var(--paper-050); }
.app-btn--primary:active { background: var(--paper-200); }

/* Secondary */
.app-btn--secondary { background: transparent; color: var(--text-1); border-color: var(--ink-600); }
.app-btn--secondary:hover { background: var(--ink-800); }
.app-btn--secondary:active { background: var(--ink-750); }

/* Ghost：文字链接样式 */
.app-btn--ghost { background: transparent; color: var(--teal-400); }
.app-btn--ghost:hover { color: var(--teal-300); background: var(--teal-tint); }
.app-btn--ghost:active { background: var(--teal-tint-strong); }

/* Danger */
.app-btn--danger { background: transparent; color: var(--clay-500); border-color: var(--clay-border); }
.app-btn--danger:hover { background: var(--clay-tint); }
.app-btn--danger:active { background: var(--clay-tint); border-color: var(--clay-500); }

/* Danger-solid */
.app-btn--danger-solid { background: var(--clay-600); color: #fff; }
.app-btn--danger-solid:hover { background: var(--clay-500); }
.app-btn--danger-solid:active { background: var(--clay-600); filter: brightness(0.9); }

/* Disabled：实色，覆盖所有 variant 与 hover/active */
.app-btn--disabled,
.app-btn--disabled:hover,
.app-btn--disabled:active {
  background: var(--btn-disabled-bg);
  color: var(--btn-disabled-fg);
  border-color: transparent;
  filter: none;
  cursor: not-allowed;
}

.app-btn--loading { cursor: progress; }
</style>
