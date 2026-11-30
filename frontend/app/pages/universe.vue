<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { ENTRY_TYPE_META, ENTRY_TYPE_VALUES, type EntryType } from '../types/dream';

interface UniverseNode {
  documentId: string;
  title: string;
  dreamedAt: string | null;
  tags: string[];
  emotion?: string;
}
interface UniverseEdge {
  source: string;
  target: string;
  score: number;
}

const studio = useStudio();

const SIZE = 600;
const CENTER = SIZE / 2;
const RADIUS = 240;

const entryType = ref<EntryType>('dream');
const nodes = ref<UniverseNode[]>([]);
const edges = ref<UniverseEdge[]>([]);
const loading = ref(true);
const loadError = ref('');
const selectedId = ref<string | null>(null);

async function load() {
  loading.value = true;
  loadError.value = '';
  // 失败时不保留任何节点与边
  nodes.value = [];
  edges.value = [];
  selectedId.value = null;
  try {
    const res = await studio.request<{ nodes?: UniverseNode[]; edges?: UniverseEdge[] }>('/v1/universe', {
      query: { entryType: entryType.value },
    });
    nodes.value = Array.isArray(res?.nodes) ? res.nodes : [];
    edges.value = Array.isArray(res?.edges) ? res.edges : [];
  } catch (e: any) {
    nodes.value = [];
    edges.value = [];
    loadError.value = e?.message || '加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
watch(entryType, () => void load());

/** 节点数据不足 2 条：展示空状态，且不渲染边 */
const insufficient = computed(() => nodes.value.length < 2);

const positions = computed(() => {
  const map = new Map<string, { x: number; y: number }>();
  const n = nodes.value.length;
  nodes.value.forEach((node, i) => {
    const angle = (2 * Math.PI * i) / n - Math.PI / 2;
    map.set(node.documentId, {
      x: CENTER + RADIUS * Math.cos(angle),
      y: CENTER + RADIUS * Math.sin(angle),
    });
  });
  return map;
});

const drawableEdges = computed(() => {
  if (insufficient.value) return [];
  return edges.value
    .map((e) => ({ e, a: positions.value.get(e.source), b: positions.value.get(e.target) }))
    .filter((x) => x.a && x.b)
    .map((x) => ({
      key: `${x.e.source}|${x.e.target}`,
      x1: x.a!.x,
      y1: x.a!.y,
      x2: x.b!.x,
      y2: x.b!.y,
      score: x.e.score,
    }));
});

const selected = computed(() => nodes.value.find((n) => n.documentId === selectedId.value) ?? null);

function formatDate(raw: string | null): string {
  if (!raw) return '日期未知';
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  if (m) return m[1]!;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '日期未知';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function select(id: string) {
  selectedId.value = id;
}

/** 连线颜色：相关度 0→1 对应 --ink-600→--teal-400 */
function edgeColor(score: number): string {
  const pct = Math.round(Math.min(1, Math.max(0, score)) * 100);
  return `color-mix(in srgb, var(--teal-400) ${pct}%, var(--ink-600))`;
}

function shortTitle(t: string): string {
  const s = t || '未命名的梦';
  return s.length > 8 ? `${s.slice(0, 8)}…` : s;
}
</script>

<template>
  <div>
    <h2 class="page-title">梦境宇宙</h2>
    <div class="uni-filters" role="tablist" aria-label="宇宙类型">
      <button
        v-for="t in ENTRY_TYPE_VALUES"
        :key="t"
        type="button"
        role="tab"
        class="uni-filters__tab"
        :class="{ 'uni-filters__tab--on': entryType === t }"
        :aria-selected="entryType === t"
        @click="entryType = t"
      >
        {{ ENTRY_TYPE_META[t].label }}
      </button>
    </div>

    <div v-if="loading" class="uni-loading">
      <p class="page-meta">正在加载梦境宇宙…</p>
      <AppSkeleton height="320px" />
    </div>

    <ErrorBlock
      v-else-if="loadError"
      variant="block"
      role="alert"
      :title="`梦境宇宙加载失败：${loadError}`"
      retryable
      @retry="load"
    />

    <EmptyState
      v-else-if="insufficient"
      :title="`${ENTRY_TYPE_META[entryType].label}还不够多，至少记录 2 条后，才能看到它们之间的联系`"
    />

    <template v-else>
      <div class="uni-canvas">
        <svg
          class="uni-svg"
          :viewBox="`0 0 ${SIZE} ${SIZE}`"
          role="img"
          aria-label="梦境关系图"
        >
          <line
            v-for="l in drawableEdges"
            :key="l.key"
            class="universe-edge"
            :x1="l.x1"
            :y1="l.y1"
            :x2="l.x2"
            :y2="l.y2"
            :style="{ stroke: edgeColor(l.score) }"
            :stroke-opacity="0.35 + 0.65 * Math.min(1, l.score)"
            :stroke-width="1 + 3 * Math.min(1, l.score)"
          />
          <g
            v-for="n in nodes"
            :key="n.documentId"
            class="universe-node"
            :class="{ 'universe-node--selected': n.documentId === selectedId }"
            role="button"
            tabindex="0"
            :aria-label="n.title || '未命名的梦'"
            @click="select(n.documentId)"
            @keydown.enter.prevent="select(n.documentId)"
            @keydown.space.prevent="select(n.documentId)"
          >
            <circle
              class="universe-node__dot"
              :cx="positions.get(n.documentId)!.x"
              :cy="positions.get(n.documentId)!.y"
              :r="n.documentId === selectedId ? 14 : 10"
            />
            <text
              class="universe-node__label"
              :x="positions.get(n.documentId)!.x"
              :y="positions.get(n.documentId)!.y + 26"
              text-anchor="middle"
            >
              {{ shortTitle(n.title) }}
            </text>
          </g>
        </svg>
      </div>

      <p v-if="drawableEdges.length === 0" class="page-meta uni-note">这些记录之间暂时还没有明显的联系。</p>

      <div v-if="selected" class="surface uni-selected">
        <div class="uni-selected__title">{{ selected.title || '未命名的梦' }}</div>
        <div class="uni-selected__meta">{{ formatDate(selected.dreamedAt) }}</div>
        <div v-if="selected.tags.length" class="uni-selected__tags">
          <span v-for="t in selected.tags" :key="t" class="uni-tag">#{{ t }}</span>
        </div>
        <NuxtLink class="uni-selected__link" :to="`/dream/${selected.documentId}`">读一读原梦</NuxtLink>
      </div>
      <p v-else class="page-meta uni-note">点击一个节点，查看这场梦。</p>
    </template>
  </div>
</template>

<style scoped>
.uni-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: var(--sp-3);
}
.uni-filters__tab {
  padding: 6px 14px;
  border: 1px solid var(--ink-600);
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-family: inherit;
  font-size: var(--fs-meta);
  cursor: pointer;
}
.uni-filters__tab--on {
  border-color: var(--teal-400);
  color: var(--teal-300);
}
.uni-loading {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}
.uni-canvas {
  width: 100%;
  max-width: 640px;
  box-sizing: border-box;
  background: var(--ink-900);
  border: 1px solid var(--ink-700);
  border-radius: var(--r-lg);
  overflow: hidden;
}
.uni-svg {
  display: block;
  width: 100%;
  height: auto;
}
.universe-node {
  cursor: pointer;
  outline: none;
}
.universe-node__dot {
  fill: var(--teal-300);
  stroke: var(--ink-900);
  stroke-width: 2;
}
.universe-node--selected .universe-node__dot {
  fill: var(--teal-400);
}
.universe-node:focus-visible .universe-node__dot {
  stroke: var(--focus-ring-color);
  stroke-width: 3;
}
.universe-node__label {
  font-size: 12px;
  fill: var(--text-2);
  pointer-events: none;
}
.uni-note {
  margin-top: var(--sp-3);
}
.uni-selected {
  margin-top: var(--sp-3);
  padding: var(--sp-4);
  max-width: 640px;
  box-sizing: border-box;
}
.uni-selected__title {
  color: var(--text-1);
  font-size: var(--fs-body-lg);
  font-weight: var(--fw-semibold);
}
.uni-selected__meta {
  margin-top: 4px;
  color: var(--text-3);
  font-size: var(--fs-micro);
}
.uni-selected__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: var(--sp-2) 0;
}
.uni-tag {
  color: var(--text-2);
  font-size: var(--fs-micro);
}
.uni-selected__link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--teal-400);
  font-size: var(--fs-meta);
  text-decoration: none;
}
.uni-selected__link:hover {
  color: var(--teal-300);
}
</style>
