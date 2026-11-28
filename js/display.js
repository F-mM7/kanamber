'use strict';

// 中央(現在)と右(次)の数字の表示とアニメーション。
// 各数字は「位置を担う外側要素」と「揺れを担う内側要素」の2層で構成し、
// 位置の遷移(transform transition)と揺れ(animation)が干渉しないようにする。
const Display = (() => {
  const EXIT_MS = 320;
  let stage = null;
  let centerEl = null;
  let nextEl = null;
  const exiting = new Set();

  function makeEl(n, slotClass) {
    const outer = document.createElement('div');
    outer.className = 'num ' + slotClass;
    const inner = document.createElement('span');
    inner.className = 'num-inner';
    inner.textContent = String(n);
    outer.appendChild(inner);
    stage.appendChild(outer);
    return outer;
  }

  function removeEl(el) {
    exiting.delete(el);
    el.remove();
  }

  function flushExiting() {
    for (const el of exiting) el.remove();
    exiting.clear();
  }

  function init(stageEl) {
    stage = stageEl;
  }

  // アニメーションなしで初期表示する
  function reset(current, next) {
    flushExiting();
    stage.textContent = '';
    centerEl = makeEl(current, 'slot-center');
    nextEl = makeEl(next, 'slot-next');
  }

  // 正解時: 中央→左へフェードアウト、右→中央へ拡大移動、新しい次の数字をフェードイン
  function advance(newNext) {
    // 連打時に退場中の要素が溜まらないよう、前回の退場要素は即座に破棄する
    flushExiting();

    const old = centerEl;
    old.className = 'num slot-exit';
    exiting.add(old);
    setTimeout(() => { if (exiting.has(old)) removeEl(old); }, EXIT_MS);

    centerEl = nextEl;
    centerEl.className = 'num slot-center';

    nextEl = makeEl(newNext, 'slot-enter');
    void nextEl.offsetWidth; // 初期状態を確定させてから遷移を開始
    nextEl.className = 'num slot-next';
  }

  // 開始前のカウントダウンの数字を中央に1つだけ出す(揺らす対象にはしない)
  function showCount(n) {
    flushExiting();
    stage.textContent = '';
    makeEl(n, 'slot-center countdown');
    centerEl = null;
    nextEl = null;
  }

  // 不正解時: 中央の数字を揺らす
  function shake() {
    if (!centerEl) return;
    const inner = centerEl.firstChild;
    inner.classList.remove('shake');
    void inner.offsetWidth; // アニメーションを先頭から再生させる
    inner.classList.add('shake');
  }

  function clear() {
    flushExiting();
    if (stage) stage.textContent = '';
    centerEl = null;
    nextEl = null;
  }

  // 終了時のスコア表示「13 10 1 : <かな>」を描く。
  // 「13 10 1」(す・こ・あ の番号表記)は各数字を同じ幅の枠に入れて揃える。
  // 枠の間と「:」の前後には空白の文字ノードを残し、textContent は従来どおりの文字列になる。
  function renderResult(el, score) {
    el.textContent = '';
    ['13', '10', '1'].forEach((s, i) => {
      if (i > 0) el.append(' ');
      const cell = document.createElement('span');
      cell.className = 'result-num';
      cell.textContent = s;
      el.append(cell);
    });
    el.append(' ');
    const sep = document.createElement('span');
    sep.className = 'result-sep';
    sep.textContent = ':';
    el.append(sep, ' ');
    const kana = document.createElement('span');
    kana.className = 'result-kana';
    kana.textContent = Kana.scoreText(score);
    el.append(kana);
  }

  return { init, reset, showCount, advance, shake, clear, renderResult };
})();
