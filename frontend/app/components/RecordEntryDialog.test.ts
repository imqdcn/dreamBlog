// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';

vi.mock('../composables/useStudio', () => ({
  StudioError: class StudioError extends Error {},
  MSG_UNAVAILABLE: '服务暂不可用',
  useStudio: () => ({
    request: vi.fn(),
    notice: { value: null },
    unavailable: { value: false },
  }),
}));

import RecordEntryDialog from './RecordEntryDialog.vue';

const stubs = {
  AppTextarea: true,
  AppButton: { template: '<button><slot /></button>' },
  AppIcon: true,
  teleport: true,
};

function mountDialog() {
  return mount(RecordEntryDialog, {
    props: { studioUnavailable: false },
    global: { stubs },
  });
}

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  delete (window as unknown as Record<string, unknown>).SpeechRecognition;
});

describe('RecordEntryDialog 语音入口', () => {
  it('浏览器提供识别 API 时显示语音按钮，而不是“不支持”', () => {
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition = class {};
    const w = mountDialog();
    expect(w.text()).toContain('语音输入');
    expect(w.text()).not.toContain('当前浏览器不支持语音识别');
  });

  it('浏览器没有识别 API 时才显示不支持提示', () => {
    const w = mountDialog();
    expect(w.text()).toContain('当前浏览器不支持语音识别');
    expect(w.text()).not.toContain('语音输入');
  });
});
