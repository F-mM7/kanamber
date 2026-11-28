'use strict';

// かな入力の制御。PC(ハードウェアキーボード)とタッチ端末(iPad・iPhone・Android 等の
// ソフトキーボード)で共通の入力欄方式をとる。
//
// キーボードの種類・IME の状態によって届くイベントが異なるため2つの経路を持つ。
// (1) 英字入力(PC の IME オフ、ソフトキーボードの英字キーボード): 1キーごとに未確定でない
//     beforeinput(insertText、data は1文字)が届く。これを取り消して値を変えさせず、ゲーム内の
//     ローマ字変換(Romaji)に通し、かなが確定した瞬間に判定する。入力途中のローマ字は入力欄に
//     表示する(未確定入力ではないのでページから値を設定してよい)。
//     自動修正・予測候補の挿入、空白・改行などは取り消して無視する。
// (2) IME オン(PC のかな入力・ローマ字入力、フリック、日本語ローマ字キーボード):
//     未確定入力(composition)になり、ページから止められない。input で届く未確定文字列のうち、
//     判定済みの位置(judgedLen)より後ろにある最初のかなを1文字判定し、そのハンドラ内で値を空にする。
//     値を空にするとキーボード側の未確定文字列も消えることを期待している(Android など)。
//     消えないキーボードは、判定済みのかなを含む文字列を送り直してくる(「か」の判定後に「かさ」)。
//     判定済みの位置より後ろだけを見るので、判定済みの部分は再判定しない。
//     1つのイベントで複数のかな(予測候補の挿入など)が届いた場合は最初の1文字だけを判定し、残りは捨てる。
//     同じ composition の中では、判定済みの部分が漢字・カタカナに変わっても、長さが増えなければ
//     判定しない。確定も同様に扱う。
const KanaInput = (() => {
  let el = null;
  let onKana = null;
  let enabled = false;
  // 新しい composition の最初の入力をまだ処理していない
  let fresh = false;
  // 直前にキーボードから届いた未確定文字列(前回の composition の最終文字列を含む)
  let prev = '';
  // 現在の未確定文字列のうち判定済みの長さ。これより後ろだけを判定の対象にする。
  let judgedLen = 0;

  // カタカナ・濁点・小書きの違いを同じ文字とみなして比べるための正規化
  const norm = (ch) => Kana.normalize(ch) || ch;

  // cur が prev で始まり、かつ長いか(キーボードが保持していた文字列に足して送り直してきた)
  function extendsPrev(cur) {
    if (cur.length <= prev.length) return false;
    for (let i = 0; i < prev.length; i++) if (norm(cur[i]) !== norm(prev[i])) return false;
    return true;
  }

  // 判定の開始位置。新しい composition の最初の入力では、前回の文字列の送り直しならその後ろから、
  // それ以外(同じ・短い・別の文字で始まる)は新しい入力として先頭から。
  function startOf(cur) {
    if (!fresh) return Math.min(judgedLen, cur.length);
    fresh = false;
    return extendsPrev(cur) ? prev.length : 0;
  }

  // text の from 以降にある最初のかなを返す。なければ null。
  function firstKana(text, from) {
    for (const ch of text.slice(from)) {
      const kana = Kana.normalize(ch);
      if (kana) return kana;
    }
    return null;
  }

  // 未確定文字列 cur の変化を処理する
  function onComposingInput(cur) {
    judgedLen = startOf(cur);
    prev = cur;
    const kana = firstKana(cur, judgedLen);
    if (kana) judgedLen = cur.length;
    // 判定したら値を空にする。判定しなかった場合も、入力途中のローマ字(英字)がなければ空にする。
    if (kana || !/[A-Za-z]/.test(cur)) el.value = '';
    if (kana) onKana(kana);
  }

  // 未確定でない挿入(日本語キーボードの確定、かなの直接入力、貼り付けなど)を処理する。
  // 確定で届いた文字列のうち判定済みの分は再判定しない。
  function onCommittedInput(t) {
    const kana = firstKana(t, startOf(t));
    fresh = false;
    prev = '';
    judgedLen = 0;
    el.value = romaji.buffer;
    if (kana) onKana(kana);
  }

  // ローマ字変換器(英字入力の経路で使う)。入力途中のローマ字(バッファ)を保持する。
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

  // 英字入力で届くローマ字の1文字(n' のアポストロフィ、長音の - を含む)
  const ROMAJI_CHAR = /^[A-Za-z'-]$/;

  function hasKana(text) {
    return [...text].some((ch) => Kana.normalize(ch));
  }

  // beforeinput。未確定入力(IME オン)の間は何もしない。
  function onBeforeInput(e) {
    if (!enabled || e.isComposing) return;
    const type = e.inputType;
    if (type === 'insertText' && typeof e.data === 'string' && ROMAJI_CHAR.test(e.data)) {
      // 英字入力の1キー: 入力欄に入れさせず、ローマ字変換に通す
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
    // 改行(insertLineBreak 等)やその他の削除は無視する
    e.preventDefault();
  }

  function init(inputEl, handler) {
    el = inputEl;
    onKana = handler;

    // プレイ中は入力欄からフォーカスを外さない。PC では入力欄の外をクリックすると外れるため、
    // その既定動作(フォーカス移動)を止める。
    document.addEventListener('mousedown', (e) => {
      if (enabled && e.target !== el) e.preventDefault();
    });
    // それでも外れていた場合(Tab キーなど)は、次のキー入力の時点で戻す。keydown 中にフォーカスを
    // 移すと、そのキーの文字入力は移動先の入力欄に届く。
    document.addEventListener('keydown', () => {
      if (enabled && document.activeElement !== el) el.focus({ preventScroll: true });
    }, true);

    el.addEventListener('compositionstart', () => {
      fresh = true;
      // 英字入力で入力途中だったローマ字は、IME の未確定入力が始まった時点で捨てる
      romaji.reset();
    });
    el.addEventListener('beforeinput', onBeforeInput);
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
    prev = '';
    judgedLen = 0;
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
