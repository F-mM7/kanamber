'use strict';

// ゲーム進行(開始・タイマー・判定・終了)。
(() => {
  // 依存するグローバル(先に読み込む JS が定義)が欠けていれば、何が欠けているかを出して起動しない。
  // 定義元のスクリプトが初期化中に例外で止まると const は未初期化のまま残り、typeof でも
  // ReferenceError になるため、参照ごと try で包む。
  const deps = {
    Kana: () => Kana,
    Display: () => Display,
    Romaji: () => Romaji,
    KanaInput: () => KanaInput,
  };
  const isDefined = (get) => {
    try { return get() !== undefined; } catch (e) {
      if (e instanceof ReferenceError) return false;
      throw e;
    }
  };
  const missing = Object.keys(deps).filter((name) => !isDefined(deps[name]));
  if (missing.length) {
    console.error('[かなんば] 必要なグローバルが未定義のため起動できません: ' + missing.join(', ') +
      '(JS の読み込み失敗か、新旧ファイルの混在の可能性)');
    return;
  }

  const DURATION_MS = 30000;
  const RESTART_GUARD_MS = 1000; // 終了直後の誤操作による即再開を防ぐ
  const MAX = 46;

  const overlay = document.getElementById('overlay');
  const resultEl = document.getElementById('result');
  const startBtn = document.getElementById('start');
  const input = document.getElementById('kana');
  const timerEl = document.getElementById('timer');

  let state = 'idle'; // idle | playing | over
  let score = 0;
  let current = 0;
  let next = 0;
  let endAt = 0;
  let rafId = 0;
  let guardUntil = 0;

  // 直前の値と異なる 1〜46 の乱数
  function randomExcept(prev) {
    let n;
    do { n = 1 + Math.floor(Math.random() * MAX); } while (n === prev);
    return n;
  }

  // 残り時間を小数1桁で表示する(切り上げ: 開始時 30.0、終了直前 0.1)
  function renderTimer(remainMs) {
    const text = (Math.ceil(remainMs / 100) / 10).toFixed(1);
    if (timerEl.textContent !== text) timerEl.textContent = text;
  }

  function tick() {
    const remain = endAt - performance.now();
    if (remain <= 0) { finish(); return; }
    renderTimer(remain);
    rafId = requestAnimationFrame(tick);
  }

  // プレイ中の状態(タイマー・入力・表示)をすべて止める
  function stopPlaying() {
    cancelAnimationFrame(rafId);
    rafId = 0;
    KanaInput.disable();
    document.body.classList.remove('playing');
    timerEl.textContent = '';
  }

  function start() {
    if (state === 'playing' || performance.now() < guardUntil) return;
    state = 'playing';
    score = 0;
    resultEl.hidden = true;
    current = randomExcept(0);
    next = randomExcept(current);
    Display.reset(current, next);
    overlay.classList.add('hidden');
    document.body.classList.add('playing');
    // スタートボタンのタップ(ユーザー操作)内で同期的にフォーカスし、ソフトキーボードを出す
    KanaInput.enable();
    endAt = performance.now() + DURATION_MS;
    renderTimer(DURATION_MS);
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(tick);
  }

  function finish() {
    state = 'over';
    stopPlaying();
    Display.clear(); // スコア画面では数字を出さない(フェード中に透けないよう即座に消す)
    guardUntil = performance.now() + RESTART_GUARD_MS;
    Display.renderResult(resultEl, score);
    resultEl.hidden = false;
    startBtn.textContent = 'RETRY';
    overlay.classList.remove('hidden');
  }

  // Esc による中断: 初回起動時と同じスタート画面(スコアなし)へ戻す
  function abort() {
    if (state !== 'playing') return;
    state = 'idle';
    stopPlaying();
    Display.clear();
    resultEl.textContent = '';
    resultEl.hidden = true;
    startBtn.textContent = 'START';
    overlay.classList.remove('hidden');
  }

  function judge(kana) {
    if (state !== 'playing') return;
    if (Kana.numberOf(kana) === current) {
      score++;
      current = next;
      next = randomExcept(current);
      Display.advance(next);
    } else {
      Display.shake();
    }
  }

  Display.init(document.getElementById('stage'));
  KanaInput.init(input, judge);

  startBtn.addEventListener('click', start);

  // Esc は IME 変換中(isComposing / keyCode 229 で key が 'Process' になる場合を含む)でも中断する。
  // IME に keydown を奪われる環境に備え keyup でも拾う(中断済みなら何もしない)。
  const isEsc = (e) => e.key === 'Escape' || e.key === 'Esc' || e.code === 'Escape' || e.keyCode === 27;
  let escDown = false; // keydown で中断済みの Esc。対応する keyup で新しいゲームを中断しないための目印
  document.addEventListener('keydown', (e) => {
    if (!isEsc(e) || state !== 'playing') return;
    e.preventDefault();
    escDown = true;
    abort();
  }, true);
  document.addEventListener('keyup', (e) => {
    if (!isEsc(e)) return;
    if (escDown) { escDown = false; return; }
    if (state !== 'playing') return;
    e.preventDefault();
    abort();
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key !== 'Enter' && e.key !== ' ' && e.code !== 'Space') return;
    if (state === 'playing') {
      // ゲーム中は再スタートしない(Space が入力欄に入るのも防ぐ)
      if (e.key === ' ' || e.code === 'Space') e.preventDefault();
      return;
    }
    e.preventDefault(); // ボタンにフォーカスがある場合の click 二重発火を防ぐ
    if (e.repeat) return;
    start();
  });

  // ソフトキーボード表示時に見えている領域の高さへレイアウトを合わせる
  if (window.visualViewport) {
    const fit = () => {
      document.documentElement.style.setProperty('--vvh', window.visualViewport.height + 'px');
      window.scrollTo(0, 0);
    };
    window.visualViewport.addEventListener('resize', fit);
    fit();
  }
})();
