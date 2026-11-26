'use strict';

// かな入力の制御。環境によって2つの方式を切り替える。
// - PC(ハードウェアキーボード): 入力欄を readonly にして IME を働かせず、keydown の英字キーを
//   ゲーム内のローマ字変換(Romaji)に通し、かなが確定した瞬間に判定する(ローマ字方式)。
//   入力途中のローマ字は入力欄に表示する。IME の予測変換候補が出ず、IME のオン/オフに左右されない。
// - スマホ(ソフトキーボード): 以下の入力欄方式。
//
// 入力欄方式: 入力欄の値(IME の未確定文字列を含む)を input イベントで読み、
// 新しく現れたかなを1イベントにつき1文字だけ onKana(かな) へ渡す。
// 判定したらそのハンドラ内で値を空にし、IME へ未確定文字列の取り消しを促す。
//
// IME が取り消しに従わず未確定文字列を保持し続けた場合(「か」の判定後に「かさ」が届く等)や、
// 判定後に同じ文字の確定が遅れて届いた場合に備え、判定済みの文字列を覚えておき、
// その続きの部分だけを判定する。時間ではなくイベントの内容で判定済みかを決める。
//
// 1つのイベントで複数文字が届いた場合(予測候補の選択など)は、判定済み部分を除いた
// 先頭のかな1文字だけを判定し、残りは捨てる。
const KanaInput = (() => {
  let el = null;
  let onKana = null;
  let enabled = false;
  // 新しい composition の最初の入力をまだ処理していない
  let fresh = false;
  // 判定に使った未確定文字列。IME が保持し続けていれば、次の未確定文字列はこれで始まる。
  let held = '';
  // 判定後に届きうる確定(判定済み文字の再送)の中身。値を空にして composition を取り消すと
  // Chromium は compositionend を発火しないため、判定した時点で設定する。
  let echo = '';

  function commonPrefixLength(a, b) {
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return i;
  }

  // text のうち from 以降にある最初のかなを返す。なければ null。
  function firstKana(text, from) {
    for (let i = from; i < text.length; i++) {
      const kana = Kana.normalize(text[i]);
      if (kana) return kana;
    }
    return null;
  }

  // 未確定文字列の変化を処理する
  function onComposingInput(v) {
    let from;
    if (fresh) {
      fresh = false;
      // IME が前回の判定済み文字列を保持したまま新しい入力を足してきた場合だけ、その部分を飛ばす。
      // 判定済み文字列と同じ内容だけが届いた場合は、同じかなをもう一度入力したものとみなす。
      if (held && v.length > held.length && v.startsWith(held)) {
        from = held.length;
      } else {
        held = '';
        from = 0;
      }
    } else {
      // 同じ composition 内: 判定済み文字列と一致する先頭部分を飛ばす
      from = commonPrefixLength(held, v);
    }
    const kana = firstKana(v, from);
    if (!kana) return; // ローマ字入力途中の英字などは未確定のまま残す
    held = v;
    echo = v;
    el.value = '';
    onKana(kana);
  }

  // 確定済みの挿入(直接入力・確定・貼り付けなど)を処理する
  function onCommittedInput(v, inputType) {
    let base = echo;
    if (!base && inputType === 'insertFromComposition') base = held;
    echo = '';
    const from = base && v.startsWith(base) ? base.length : 0;
    el.value = '';
    const kana = firstKana(v, from);
    if (kana) onKana(kana);
  }

  // PC 判定: 主なポインタがマウス等(ホバー可能・精密)ならハードウェアキーボード環境とみなす
  const physical = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  // ローマ字方式の変換器。入力途中のローマ字(バッファ)を保持する。
  const romaji = Romaji.create();

  // keydown から変換器へ渡す文字を取り出す。対象外なら null。
  // 英字は e.code(KeyA〜KeyZ)で取る。IME オン時は e.key が 'Process'(keyCode 229)になるため。
  // アポストロフィ(n' 用)は e.key で取り、IME オン時は JIS 配列の Shift+7 とみなす。
  function romajiCharOf(e) {
    if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
    if (e.key === "'") return "'";
    if ((e.key === 'Process' || e.keyCode === 229) && e.code === 'Digit7' && e.shiftKey) return "'";
    return null;
  }

  // ローマ字方式の keydown。フォーカスが入力欄から外れていても判定できるよう document で受ける。
  function onRomajiKeydown(e) {
    if (!enabled || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === 'Backspace' || e.key === 'Backspace') {
      e.preventDefault();
      romaji.backspace();
      el.value = romaji.buffer;
      return;
    }
    const ch = romajiCharOf(e);
    if (!ch) return;
    e.preventDefault();
    const outs = romaji.feed(ch);
    el.value = romaji.buffer;
    for (const out of outs) {
      const kana = Kana.normalize(out);
      if (kana) onKana(kana);
    }
  }

  function init(inputEl, handler) {
    el = inputEl;
    onKana = handler;

    if (physical) {
      // readonly の入力欄はフォーカスを受けても IME が composition を始めない
      el.readOnly = true;
      document.addEventListener('keydown', onRomajiKeydown);
      return;
    }

    el.addEventListener('compositionstart', () => {
      fresh = true;
      echo = '';
    });
    el.addEventListener('input', (e) => {
      if (!enabled) { el.value = ''; return; }
      const v = el.value;
      if (e.isComposing) onComposingInput(v);
      else onCommittedInput(v, e.inputType);
    });
  }

  function reset() {
    romaji.reset();
    fresh = false;
    held = '';
    echo = '';
    el.value = '';
  }

  function enable() {
    enabled = true;
    reset();
    el.disabled = false;
    el.focus({ preventScroll: true });
  }

  function disable() {
    enabled = false;
    el.blur();
    el.disabled = true;
    reset();
  }

  return { init, enable, disable };
})();
