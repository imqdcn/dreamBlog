import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**', '.tmp/**'],
    // 启动真实 Strapi 实例的夹具较慢
    hookTimeout: 120000,
    testTimeout: 60000,
  },
});
