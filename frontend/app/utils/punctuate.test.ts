import { describe, expect, it } from 'vitest';
import { punctuateTranscript } from './punctuate';

describe('punctuateTranscript', () => {
  it('结束整段语音时补句号', () => {
    expect(punctuateTranscript('我昨天梦到海边', { final: true })).toBe('我昨天梦到海边。');
  });

  it('在承接/转折词前补逗号', () => {
    expect(punctuateTranscript('我昨天梦到海边还有一座灯塔', { final: true })).toBe(
      '我昨天梦到海边，还有一座灯塔。'
    );
    expect(punctuateTranscript('我很困但是睡不着', { final: true })).toBe('我很困，但是睡不着。');
  });

  it('以「吗/呢/么」结尾时补问号', () => {
    expect(punctuateTranscript('你吃饭了吗', { final: true })).toBe('你吃饭了吗？');
    expect(punctuateTranscript('你在干什么呢', { final: true })).toBe('你在干什么呢？');
  });

  it('未结束时不补终结符，便于继续说话', () => {
    expect(punctuateTranscript('我昨天梦到海边')).toBe('我昨天梦到海边');
    expect(punctuateTranscript('我昨天梦到海边还有一座')).toBe('我昨天梦到海边，还有一座');
  });

  it('去掉汉字之间被插入的空格', () => {
    expect(punctuateTranscript(' 我 昨天 梦到 海边 ', { final: true })).toBe('我昨天梦到海边。');
  });

  it('合并重复标点，英文使用半角句号', () => {
    expect(punctuateTranscript('你好，，世界', { final: true })).toBe('你好，世界。');
    expect(punctuateTranscript('hello world', { final: true })).toBe('hello world.');
  });

  it('已有终结符时不重复追加', () => {
    expect(punctuateTranscript('你好。', { final: true })).toBe('你好。');
    expect(punctuateTranscript('真的吗？', { final: true })).toBe('真的吗？');
  });

  it('空文本返回空串', () => {
    expect(punctuateTranscript('   ')).toBe('');
  });
});
