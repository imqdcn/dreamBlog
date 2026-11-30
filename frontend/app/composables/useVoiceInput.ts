import { onBeforeUnmount, ref } from 'vue';
import { punctuateTranscript } from '../utils/punctuate';

/** 浏览器自带语音识别（需求 18.1–18.11）；不使用任何第三方服务或密钥 */
export type VoiceErrorKind = 'no-speech' | 'network' | 'aborted' | 'denied' | 'unknown';
export const VOICE_NOTICE_KEY = 'voice-input-notice-shown';

interface SpeechResultLike extends ArrayLike<{ transcript: string }> {
  isFinal?: boolean;
}
interface SpeechResultEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechResultEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function recognizerCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function mapError(code: string | undefined): VoiceErrorKind {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'denied';
  if (code === 'no-speech') return 'no-speech';
  if (code === 'network') return 'network';
  if (code === 'aborted') return 'aborted';
  return 'unknown';
}

/** 浏览器在静音/一句话结束后会主动结束会话；重启间隔 */
const RESTART_DELAY_MS = 200;

export function useVoiceInput(onText: (fullText: string) => void) {
  const supported = recognizerCtor() !== null;
  const state = ref<'idle' | 'listening' | 'error'>('idle');
  const errorKind = ref<VoiceErrorKind | null>(null);
  /** 首次启动时展示一次的厂商提示（需求 18.11） */
  const showVendorNotice = ref(false);

  let recognizer: SpeechRecognitionLike | null = null;
  /** 之前已完成会话的文本（跨自动重启保留） */
  let committed = '';
  /** 当前识别会话中的最终文本 */
  let sessionFinal = '';
  /** 当前识别会话中的临时文本 */
  let sessionInterim = '';
  /** 用户是否已主动停止；false 时 onend 会自动重启 */
  let stopped = true;
  let restartTimer: ReturnType<typeof setTimeout> | undefined;

  function noticeShown(): boolean {
    if (typeof localStorage === 'undefined') return true;
    try {
      return localStorage.getItem(VOICE_NOTICE_KEY) === '1';
    } catch {
      return true;
    }
  }

  function markNoticeShown() {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(VOICE_NOTICE_KEY, '1');
    } catch {
      /* 忽略存储失败 */
    }
  }

  /**
   * 从结果事件重建“本次会话的完整文本”。
   * Chrome 会对同一个 result 反复触发事件，因此这里始终发送累计文本，
   * 由调用方整体替换输入框，避免逐字追加造成重复。
   */
  function rebuild(event: SpeechResultEventLike): string {
    let finals = '';
    let interim = '';
    for (let i = 0; i < event.results.length; i++) {
      const result = event.results[i];
      const text = result?.[0]?.transcript ?? '';
      if (result?.isFinal) finals += text;
      else interim += text;
    }
    sessionFinal = finals;
    sessionInterim = interim;
    // 已定稿部分整理标点；临时结果保持原样，避免标点跳动
    return (punctuateTranscript(committed + finals) + interim).trim();
  }

  function scheduleRestart() {
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = setTimeout(() => {
      restartTimer = undefined;
      if (!stopped && state.value === 'listening') begin();
    }, RESTART_DELAY_MS);
  }

  function begin() {
    const Ctor = recognizerCtor();
    if (!Ctor || stopped) return;
    const r = new Ctor();
    r.lang = 'zh-CN';
    // 持续聆听：浏览器仍可能在一句话后结束，由 onend 自动重启
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      const full = rebuild(e);
      if (full) onText(full);
    };
    r.onerror = (e) => {
      const kind = mapError(e.error);
      errorKind.value = kind;
      if (kind === 'denied' || kind === 'network') {
        // 权限被拒绝后不自动重试：只有用户再次点击 start() 才会重新请求权限
        stopped = true;
        state.value = 'error';
        if (restartTimer) clearTimeout(restartTimer);
        restartTimer = undefined;
      }
      // no-speech / aborted：保持 listening，由 onend 重启；主动 stop() 时 stopped=true
    };
    r.onend = () => {
      if (stopped) {
        state.value = 'idle';
        return;
      }
      // 提交本次会话的最终文本（含未及定稿的尾部），随后重启继续聆听
      committed += sessionFinal + sessionInterim;
      sessionFinal = '';
      sessionInterim = '';
      scheduleRestart();
    };
    try {
      r.start();
      recognizer = r;
      state.value = 'listening';
      errorKind.value = null;
    } catch {
      state.value = 'error';
      errorKind.value = 'unknown';
    }
  }

  function start() {
    if (!supported || state.value === 'listening') return;
    if (!noticeShown()) {
      showVendorNotice.value = true;
      markNoticeShown();
    }
    stopped = false;
    committed = '';
    sessionFinal = '';
    sessionInterim = '';
    errorKind.value = null;
    begin();
  }

  function stop() {
    // 整段语音结束：补句号/问号后再通知调用方
    const raw = committed + sessionFinal + sessionInterim;
    if (raw.trim()) onText(punctuateTranscript(raw, { final: true }));
    stopped = true;
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = undefined;
    }
    try {
      recognizer?.stop();
    } catch {
      /* 已结束 */
    }
    state.value = 'idle';
  }

  onBeforeUnmount(() => {
    stopped = true;
    if (restartTimer) clearTimeout(restartTimer);
    try {
      recognizer?.abort();
    } catch {
      /* 忽略 */
    }
  });

  return { supported, state, errorKind, showVendorNotice, start, stop };
}

export const VOICE_ERROR_TEXT: Record<VoiceErrorKind, string> = {
  'no-speech': '没有识别到语音，请再说一次。',
  network: '语音识别网络错误，请检查网络后重试。',
  aborted: '语音识别已中断。',
  denied: '麦克风权限被拒绝，可在浏览器设置中重新允许。',
  unknown: '语音识别出错，已保留已输入的内容。',
};
