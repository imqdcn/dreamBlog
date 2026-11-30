<script lang="ts">
// 模块级：同一页面生命周期内所有 BaseChart 实例共享
let themeRegistered = false;
</script>

<script setup lang="ts">
import { use, registerTheme } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { LineChart, HeatmapChart, BarChart } from 'echarts/charts';
import {
  TooltipComponent,
  GridComponent,
  VisualMapComponent,
  CalendarComponent,
  TitleComponent,
} from 'echarts/components';
import 'echarts-wordcloud';
import VChart from 'vue-echarts';
import type { EChartsOption } from 'echarts';
import { buildChartTheme } from '../utils/chart-theme';
import { useChartTokens } from '../composables/useChartTokens';

use([
  CanvasRenderer,
  LineChart,
  HeatmapChart,
  BarChart,
  TooltipComponent,
  GridComponent,
  VisualMapComponent,
  CalendarComponent,
  TitleComponent,
]);

// 主题只在首次加载时注册一次（标志位在模块级，见上方普通 script 块）
if (!themeRegistered) {
  registerTheme('dream-hut', buildChartTheme(useChartTokens()));
  themeRegistered = true;
}

defineProps<{ option: EChartsOption; minWidth?: string | number }>();
</script>

<template>
  <VChart
    class="chart"
    :option="option"
    autoresize
    theme="dream-hut"
    :style="minWidth !== undefined ? { minWidth: typeof minWidth === 'number' ? `${minWidth}px` : minWidth } : undefined"
  />
</template>
