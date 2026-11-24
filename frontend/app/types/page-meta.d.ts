export {};

declare module '#app' {
  interface PageMeta {
    /** 主内容区宽度：list（默认）/ prose（阅读页）/ stats */
    width?: 'list' | 'prose' | 'stats';
  }
}

declare module 'vue-router' {
  interface RouteMeta {
    width?: 'list' | 'prose' | 'stats';
  }
}
