/**
 * invite-register router: 公开路由，邀请码校验在控制器内完成（需求 2.2-2.6）。
 */
export default {
  routes: [
    {
      method: 'POST',
      path: '/invite-register',
      handler: 'invite-register.register',
      config: { auth: false, policies: [], middlewares: [] },
    },
  ],
};
