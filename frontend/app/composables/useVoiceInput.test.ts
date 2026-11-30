// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from 'vue';
import { useVoiceInput } from './useVoiceInput';

type Result = ArrayLike<{ transcript: string }> & { isFinal?: boolean };

function result(transcript: string, isFinal = true): Result {
  const arr = [{ transcript }] as unknown as Result;
  arr.isFinal = isFinal;
  return arr;
}

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  lang = '';
  continuous = false;
  interimResults = false;
  onresult: ((e: { results: ArrayLike<Result> }) => void) | null = null;
  onerror: ((e: { error?: string }) => void) | null = null;
  onend: (() => void) | null = null;
  started = 0;
  stopped = 0;
  aborted = 0;
  constructor() {
    FakeRecognition.instances.push(this);
  }
  start() {
    this.started += 1;
  }
  stop() {
    this.stopped += 1;
    this.onend?.();
  }
  abort() {
    this.aborted += 1;
    this.onend?.();
  }
  emit(results: Result[]) {
    this.onresult?.({ results });
  }
  end() {
    this.onend?.();
  }
}

function setup() {
  const texts: string[] = [];
  let api!: ReturnType<typeof useVoiceInput>;
  const app = createApp({
    setup() {
      api = useVoiceInput((t) => texts.push(t));
      return () => null;
    },
  });
  app.mount(document.createElement('div'));
  return { api, texts, unmount: () => app.unmount() };
}

beforeEach(() => {
  FakeRecognition.instances = [];
  (window as unknown as Record<string, unknown>).webkitSpeechRecognition = FakeRecognition;
  localStorage.setItem('voice-input-notice-shown', '1');
});

afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
});

describe('useVoiceInput', () => {
  it('始终发送累计文本，重复触发不会叠加', () => {
    const { api, texts } = setup();
    api.start();
    const rec = FakeRecognition.instances[0]!;
    expect(rec.continuous).toBe(true);
    expect(rec.interimResults).toBe(true);

    rec.emit([result('你', false)]);
    rec.emit([result('你好', false)]);
    rec.emit([result('你好', true), result('世界', false)]);
    rec.emit([result('你好', true), result('世界', false)]);

    expect(texts).toEqual(['你', '你好', '你好世界', '你好世界']);
    api.stop();
  });

  it('一句话结束后自动重启，保持聆听', () => {
    vi.useFakeTimers();
    const { api } = setup();
    api.start();
    const first = FakeRecognition.instances[0]!;
    first.emit([result('第一句')]);
    first.end();

    expect(api.state.value).toBe('listening');
    vi.advanceTimersByTime(250);
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(api.state.value).toBe('listening');
    api.stop();
  });

  it('自动重启后保留已识别的文本，并继续累计', () => {
    vi.useFakeTimers();
    const { api, texts } = setup();
    api.start();
    FakeRecognition.instances[0]!.emit([result('你好')]);
    FakeRecognition.instances[0]!.end();
    vi.advanceTimersByTime(250);
    FakeRecognition.instances[1]!.emit([result('世界')]);
    expect(texts.at(-1)).toBe('你好世界');
    api.stop();
  });

  it('用户主动停止后不再重启', () => {
    vi.useFakeTimers();
    const { api } = setup();
    api.start();
    api.stop();
    expect(api.state.value).toBe('idle');
    vi.advanceTimersByTime(1000);
    expect(FakeRecognition.instances).toHaveLength(1);
  });

  it('静音（no-speech）不会关闭麦克风', () => {
    vi.useFakeTimers();
    const { api } = setup();
    api.start();
    const rec = FakeRecognition.instances[0]!;
    rec.onerror?.({ error: 'no-speech' });
    rec.end();
    vi.advanceTimersByTime(250);
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(api.state.value).toBe('listening');
    api.stop();
  });

  it('连续说三句、跨两次自动重启：文本按顺序拼接且不重复', () => {
    vi.useFakeTimers();
    const { api, texts } = setup();
    api.start();

    const rec1 = FakeRecognition.instances[0]!;
    // 第一句：临时结果逐步变长（Chrome 的典型事件序列）
    rec1.emit([result('我', false)]);
    rec1.emit([result('我昨', false)]);
    rec1.emit([result('我昨天', false)]);
    // 第一个分段定稿，同时出现下一个临时结果
    rec1.emit([result('我昨天', true), result('梦到', false)]);
    rec1.emit([result('我昨天', true), result('梦到海', true), result('边', false)]);
    expect(texts.at(-1)).toBe('我昨天梦到海边');

    // 浏览器结束会话 → 自动重启
    rec1.end();
    vi.advanceTimersByTime(250);
    expect(api.state.value).toBe('listening');
    const rec2 = FakeRecognition.instances[1]!;

    // 第二句
    rec2.emit([result('还有', false)]);
    rec2.emit([result('还有一座', true)]);
    expect(texts.at(-1)).toBe('我昨天梦到海边，还有一座');

    // 再次结束并重启
    rec2.end();
    vi.advanceTimersByTime(250);
    const rec3 = FakeRecognition.instances[2]!;

    // 第三句
    rec3.emit([result('灯塔', false)]);
    rec3.emit([result('灯塔', true)]);
    expect(texts.at(-1)).toBe('我昨天梦到海边，还有一座灯塔');

    // 全程无换行、无重复拼接
    for (const t of texts) expect(t).not.toContain('\n');
    const finalText = texts.at(-1)!;
    expect(finalText.match(/我昨天/g)).toHaveLength(1);
    expect(finalText.match(/还有/g)).toHaveLength(1);

    api.stop();
  });

  it('权限被拒绝时停止并不再自动重启', () => {
    vi.useFakeTimers();
    const { api } = setup();
    api.start();
    FakeRecognition.instances[0]!.onerror?.({ error: 'not-allowed' });
    expect(api.state.value).toBe('error');
    expect(api.errorKind.value).toBe('denied');
    vi.advanceTimersByTime(1000);
    expect(FakeRecognition.instances).toHaveLength(1);
  });
});
