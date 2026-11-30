export default defineNuxtRouteMiddleware((to) => {
  const session = useUserSession();
  const publicPaths = ['/login', '/register'];
  if (publicPaths.includes(to.path)) return;
  if (!session.current()) return navigateTo('/login');
});
