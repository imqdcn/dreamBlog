// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import AppSidebar from './AppSidebar.vue';

const stubs = {
  NuxtLink: { props: ['to'], template: '<a><slot /></a>' },
  AppIcon: true,
  BrandMark: true,
};

describe('AppSidebar', () => {
  it('登录后底部显示退出，而不是登录', () => {
    const w = mount(AppSidebar, { props: { isOwner: true }, global: { stubs } });
    expect(w.text()).toContain('退出小屋');
    expect(w.text()).not.toContain('登录');
    expect(w.text()).toContain('小屋设置');
  });

  it('未登录时底部显示登录', () => {
    const w = mount(AppSidebar, { props: { isOwner: false }, global: { stubs } });
    expect(w.text()).toContain('登录');
    expect(w.text()).not.toContain('退出小屋');
  });
});
