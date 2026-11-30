/** 组件测试用的 #imports 桩（非 Nuxt 运行环境）。 */
export const useRoute = () => ({ path: '/' });
export const useRouter = () => ({ replace: async () => {} });
export const navigateTo = async () => {};
export const useRuntimeConfig = () => ({ public: {} });
