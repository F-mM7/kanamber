'use strict';

// かな入力の制御。環境によって2つの方式を切り替える。
// - PC(ハードウェアキーボード): 入力欄を readonly にして IME を働かせず、keydown の英字キーを
//   ゲーム内のローマ字変換(Romaji)に通し、かなが確定した瞬間に判定する(ローマ字方式)。
//   入力途中のローマ字は入力欄に表示する。IME の予測変換候補が出ず、IME のオン/オフに左右されない。
// - タッチ端末(iPad・iPhone・Android 等のソフトキーボード): 以下のタッチ方式。iOS と Android で共通。
//
// タッチ方式は、キーボードの種類によって届くイベントが異なるため2つの経路を持つ。
// (1) 英字キーボード(ローマ字を英字で打つ): 1キーごとに未確定でない beforeinput(insertText、
//     data は1文字)が届く。これを取り消して値を変えさせず、PC と同じローマ字変換に通し、
//     かなが確定した瞬間に判定する。入力途中のローマ字は入力欄に表示する(未確定入力ではないので
//     ページから値を設定してよい)。自動修正・予測候補の挿入などは取り消して無視する。
// (2) 日本語キーボード(フリック、日本語ローマ字キーボード): 未確定入力(composition)になり、
//     ページから止められない。input(isComposing)で届く未確定文字列のうち、新しく増えたかなの
//     最初の1文字を判定し、そのハンドラ内で値を空にする。値を空にするとキーボード側の未確定文字列も
//     消えることを期待している(ブラウザのリセット処理に依存)。
//     消えなかった場合、キーボードは判定済みの部分を含む文字列を送り直してくる(「か」の判定後に
//     「かさ」等)。これに備え、直前にキーボードから届いた未確定文字列(held)と正規化して先頭一致を
//     取り、判定済みの部分は再判定しない。カタカナ化・濁点付け(か→カ、か→が)は同じ文字とみなし、
//     漢字化(かき→書き)を含む変化は判定しない。確定で届いた文字列も同様に扱う。
//     1つのイベントで複数のかなが届いた場合は最初の1文字だけを判定し、残りは捨てる。
//     フリックのトグル入力(か→き→く)は最初の文字で判定される。
const KanaInput = (() => {
  let el = null;
  let onKana = null;
  let enabled = false;
  // 新しい composition の最初の入力をまだ処理していない
  let fresh = false;
  // 直前にキーボードから届いた未確定文字列。その全体を判定済み(判定しないと決めた分を含む)とする。
  // キーボードが未確定文字列を保持し続けていれば、次に届く文字列はこれで始まる。
  // 値を空にして composition を取り消すと Chromium は compositionend を発火しないため、
  // composition をまたいで保持し、確定が届いた時点で空にする。
  let held = '';

  // 同じ文字とみなすか。カタカナ化(か→カ)、濁点・小書きの付け外し(か→が、や→ゃ)は同じ文字とする。
  function sameChar(a, b) {
    if (a === b) return true;
    const na = Kana.normalize(a);
    return na !== null && na === Kana.normalize(b);
  }

  function commonPrefixLength(a, b) {
    let i = 0;
    while (i < a.length && i < b.length && sameChar(a[i], b[i])) i++;
    return i;
  }

  // 変換後の文字(かなでも英字・記号でもない文字: 漢字や長音符など)か
  function isConverted(ch) {
    return !Kana.normalize(ch) && !/^[\x00-\x7f！-～]$/.test(ch);
  }

  // text の from 以降にある最初のかなを返す。なければ null。
  // from 以降に漢字など変換後の文字を含む場合は変換(新しい入力ではない)とみなし、null を返す。
  function firstNewKana(text, from) {
    const tail = [...text.slice(from)];
    if (tail.some(isConverted)) return null;
    for (const ch of tail) {
      const kana = Kana.normalize(ch);
      if (kana) return kana;
    }
    return null;
  }

  // 日本語キーボード: 未確定文字列 v の変化を処理する
  function onComposingInput(v) {
    const p = commonPrefixLength(held, v);
    let from = p;
    if (fresh) {
      fresh = false;
      // 新しい composition の最初の文字列が、前回の文字列を丸ごと含んで長くなっていれば、キーボードが
      // 保持したまま足してきたもの(「か」→「かさ」)。同じ長さで表記だけ違えばカタカナ化などの変換。
      // 全く同じ文字列、または前回の文字列で始まらなければ、新しく打ったもの(「か」→「か」)とみなす。
      const kept = p === held.length && (v.length > held.length || v !== held);
      if (!kept) from = 0;
    }
    held = v;
    const kana = firstNewKana(v, from);
    // 判定したら値を空にする。判定しなかった場合も、入力途中のローマ字(英字)がなければ空にする。
    if (kana || !/[A-Za-z]/.test(v)) el.value = '';
    if (kana) onKana(kana);
  }

  // 未確定でない挿入(日本語キーボードの確定、かなの直接入力、貼り付けなど)を処理する
  function onCommittedInput(t) {
    const kana = firstNewKana(t, commonPrefixLength(held, t));
    held = '';
    fresh = false;
    el.value = romaji.buffer;
    if (kana) onKana(kana);
  }

  // PC 判定: 主なポインタがマウス等(ホバー可能・精密)ならハードウェアキーボード環境とみなす
  const physical = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  // ローマ字変換器(PC の物理キーとタッチ端末の英字キーボードで共用)。入力途中のローマ字(バッファ)を保持する。
  const romaji = Romaji.create();

  // ローマ字1文字を変換器へ渡し、入力途中のローマ字を表示して、確定したかなを判定する
  function feedRomaji(ch) {
    const outs = romaji.feed(ch);
    el.value = romaji.buffer;
    for (const out of outs) {
      const kana = Kana.normalize(out);
      if (kana) onKana(kana);
    }
  }

  // 入力途中のローマ字を1文字消す
  function backspaceRomaji() {
    romaji.backspace();
    el.value = romaji.buffer;
  }

  // 英字キーボードから届くローマ字の1文字(n' のアポストロフィ、長音の - を含む)
  const SOFT_ROMAJI_CHAR = /^[A-Za-z'-]$/;

  function hasKana(text) {
    return [...text].some((ch) => Kana.normalize(ch));
  }

  // タッチ方式の beforeinput。未確定入力(日本語キーボード)の間は何もしない。
  function onTouchBeforeInput(e) {
    if (!enabled || e.isComposing) return;
    const type = e.inputType;
    if (type === 'insertText' && typeof e.data === 'string' && SOFT_ROMAJI_CHAR.test(e.data)) {
      // 英字キーボードの1キー: 入力欄に入れさせず、ローマ字変換に通す
      e.preventDefault();
      feedRomaji(e.data.toLowerCase());
      return;
    }
    if (type === 'deleteContentBackward') {
      e.preventDefault();
      backspaceRomaji();
      return;
    }
    // 未確定入力の更新・確定と、かなを含む挿入(かなの直接入力・貼り付けなど)は input で判定する
    if (type === 'insertCompositionText' || type === 'insertFromComposition') return;
    if ((type === 'insertText' || type === 'insertFromPaste' || type === 'insertFromDrop') &&
        (typeof e.data !== 'string' || hasKana(e.data))) return;
    // 自動修正・予測候補の挿入(insertReplacementText)、かなを含まない挿入(空白・記号)、
    // 改行やその他の削除は無視する
    e.preventDefault();
  }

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
      backspaceRomaji();
      return;
    }
    const ch = romajiCharOf(e);
    if (!ch) return;
    e.preventDefault();
    feedRomaji(ch);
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
      // 英字キーボードで入力途中だったローマ字は、日本語キーボードの入力が始まった時点で捨てる
      romaji.reset();
    });
    el.addEventListener('beforeinput', onTouchBeforeInput);
    el.addEventListener('input', (e) => {
      if (!enabled) { el.value = ''; return; }
      // 判定にはキーボードから届いた文字列(data)を使う。届かない場合(貼り付けなど)だけ値を読む。
      const text = typeof e.data === 'string' ? e.data : el.value;
      if (e.isComposing) onComposingInput(text);
      else onCommittedInput(text);
    });
  }

  function reset() {
    romaji.reset();
    fresh = false;
    held = '';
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
