/**
 * 语音识别结果的轻量标点整理（纯函数）。
 *
 * 浏览器只返回裸文本，桌面 Chrome 的中文识别通常不带标点。这里做确定性后处理：
 * - 去掉中文字符之间被识别引擎插入的空格
 * - 在常见转折/承接词前补逗号
 * - 结束整段语音时补句号；以「吗/呢/么」结尾时补问号
 * 不改变文字本身，也不调用任何外部服务。
 */

const CONJUNCTIONS = [
  '但是',
  '不过',
  '然后',
  '所以',
  '因为',
  '而且',
  '另外',
  '接着',
  '于是',
  '结果',
  '可是',
  '如果',
  '虽然',
  '还有',
] as const;

/** 去掉汉字之间的空白（识别引擎常按分段插入空格） */
function stripCjkSpaces(text: string): string {
  return text
    .replace(/(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '')
    .replace(/(?<=[\u4e00-\u9fff])\s+(?=[，。！？；：、])/g, '')
    .replace(/(?<=[，。！？；：、])\s+(?=[\u4e00-\u9fff])/g, '');
}

/** 在承接/转折词前补逗号（句首或已有标点时不动） */
function insertClauseCommas(text: string): string {
  let out = text;
  for (const word of CONJUNCTIONS) {
    const re = new RegExp(`([^，。！？；：、,.!?;:\\s])(${word})`, 'g');
    out = out.replace(re, '$1，$2');
  }
  return out;
}

/** 合并重复标点，避免出现「，，」或「，。」 */
function normalizePunctuation(text: string): string {
  return text.replace(/，{2,}/g, '，').replace(/，(?=[。！？])/g, '');
}

export interface PunctuateOptions {
  /** 是否为整段语音的结束（结束时才补句号/问号） */
  final?: boolean;
}

export function punctuateTranscript(text: string, options: PunctuateOptions = {}): string {
  let out = stripCjkSpaces(String(text ?? '').trim());
  if (!out) return '';
  out = normalizePunctuation(insertClauseCommas(out));

  if (options.final) {
    const hasCjk = /[\u4e00-\u9fff]/.test(out);
    const isQuestion = /[吗呢么]$/.test(out) || /？$/.test(out);
    // 结尾若是逗号/顿号等，先去掉再补终结符
    out = out.replace(/[，、；：,;:]$/, '');
    if (!/[。！？!?…]$/.test(out)) {
      if (isQuestion) out += hasCjk ? '？' : '?';
      else out += hasCjk ? '。' : '.';
    }
  }
  return out;
}
