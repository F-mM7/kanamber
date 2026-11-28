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

  const COUNTDOWN_MS = 3000; // 開始操作からゲーム開始までのカウントダウン(3→2→1)
  const DURATION_MS = 30000;
  const RESTART_GUARD_MS = 1000; // 終了直後の誤操作による即再開を防ぐ
  const MAX = 46;

  const overlay = document.getElementById('overlay');
  const resultEl = document.getElementById('result');
  const startBtn = document.getElementById('start');
  const hintEl = document.getElementById('hint'); // スタート画面のみ表示する入力の案内
  const input = document.getElementById('kana');
  const timerEl = document.getElementById('timer');

  let state = 'idle'; // idle | countdown | playing | over
  let score = 0;
  let current = 0;
  let next = 0;
  let goAt = 0; // カウントダウンの終了(= ゲーム開始)時刻
  let shownCount = 0; // 表示中のカウントダウンの数字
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
    const now = performance.now();
    if (state === 'countdown') {
      const untilGo = goAt - now;
      if (untilGo <= 0) {
        begin(now);
      } else {
        const n = Math.ceil(untilGo / 1000);
        if (n !== shownCount) { shownCount = n; Display.showCount(n); }
      }
      rafId = requestAnimationFrame(tick);
      return;
    }
    const remain = endAt - now;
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

  // 開始操作(START・RETRY・Enter・Space): オーバーレイを閉じてカウントダウンに入る
  function start() {
    if (state === 'countdown' || state === 'playing' || performance.now() < guardUntil) return;
    state = 'countdown';
    score = 0;
    resultEl.hidden = true;
    overlay.classList.add('hidden');
    document.body.classList.add('playing');
    // スタートボタンのタップ(ユーザー操作)内で同期的にフォーカスし、ソフトキーボードを出す。
    // カウントダウン中の入力は判定しない(judge と下の beforeinput の処理で捨てる)。
    KanaInput.enable();
    timerEl.textContent = ''; // 残り時間はカウントダウン後に出す
    goAt = performance.now() + COUNTDOWN_MS;
    shownCount = 3;
    Display.showCount(shownCount);
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(tick);
  }

  // カウントダウン終了: 数字と残り時間を出し、判定を始める
  function begin(now) {
    state = 'playing';
    current = randomExcept(0);
    next = randomExcept(current);
    Display.reset(current, next);
    endAt = goAt + DURATION_MS;
    renderTimer(endAt - now);
  }

  function finish() {
    state = 'over';
    stopPlaying();
    Display.clear(); // スコア画面では数字を出さない(フェード中に透けないよう即座に消す)
    guardUntil = performance.now() + RESTART_GUARD_MS;
    Display.renderResult(resultEl, score);
    resultEl.hidden = false;
    hintEl.hidden = true;
    startBtn.textContent = 'RETRY';
    overlay.classList.remove('hidden');
  }

  // カウントダウン中・プレイ中か
  const isActive = () => state === 'countdown' || state === 'playing';

  // Esc による中断(カウントダウン中を含む): 初回起動時と同じスタート画面(スコアなし)へ戻す
  function abort() {
    if (!isActive()) return;
    state = 'idle';
    stopPlaying();
    Display.clear();
    resultEl.textContent = '';
    resultEl.hidden = true;
    hintEl.hidden = false;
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

  // カウントダウン中の英字入力・かなの直接入力などは、入力欄の処理(KanaInput)に届く前の
  // キャプチャ段階で取り消して捨てる。ローマ字の入力途中も溜めず、入力欄にも表示しない。
  // 未確定入力(IME)は止められないため KanaInput に通し、判定済みの位置を記録させる
  // (judge はカウントダウン中は何もしない)。こうすると未確定文字列が開始後まで残っても、
  // カウントダウン中に入力した部分は判定されない。
  document.addEventListener('beforeinput', (e) => {
    if (state !== 'countdown') return;
    if (e.isComposing || e.inputType === 'insertCompositionText' || e.inputType === 'insertFromComposition') return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  // Esc は IME 変換中(isComposing / keyCode 229 で key が 'Process' になる場合を含む)でも中断する。
  // IME に keydown を奪われる環境に備え keyup でも拾う(中断済みなら何もしない)。
  const isEsc = (e) => e.key === 'Escape' || e.key === 'Esc' || e.code === 'Escape' || e.keyCode === 27;
  let escDown = false; // keydown で中断済みの Esc。対応する keyup で新しいゲームを中断しないための目印
  document.addEventListener('keydown', (e) => {
    if (!isEsc(e) || !isActive()) return;
    e.preventDefault();
    escDown = true;
    abort();
  }, true);
  document.addEventListener('keyup', (e) => {
    if (!isEsc(e)) return;
    if (escDown) { escDown = false; return; }
    if (!isActive()) return;
    e.preventDefault();
    abort();
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key !== 'Enter' && e.key !== ' ' && e.code !== 'Space') return;
    if (isActive()) {
      // カウントダウン中・ゲーム中は再スタートしない(Space が入力欄に入るのも防ぐ)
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
