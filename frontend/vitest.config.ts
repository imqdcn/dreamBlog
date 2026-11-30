import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '~': fileURLToPath(new URL('./app', import.meta.url)),
      '#imports': fileURLToPath(new URL('./app/test-utils/nuxt-imports.ts', import.meta.url)),
    },
  },
  test: {
    // 默认 node 环境；组件测试文件顶部加 `// @vitest-environment happy-dom`。
    environment: 'node',
    include: [
      'app/utils/**/*.test.ts',
      'app/composables/**/*.test.ts',
      'app/components/**/*.test.ts',
    ],
  },
});
