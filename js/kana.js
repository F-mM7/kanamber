'use strict';

// かな ⇔ 番号(1〜46)の対応と、入力文字の正規化。
const Kana = (() => {
  const GOJUON = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん';

  // かな → 番号(インデックス + 1)
  const NUMBER_OF = new Map();
  for (let i = 0; i < GOJUON.length; i++) NUMBER_OF.set(GOJUON[i], i + 1);

  const SMALL = { 'ぁ': 'あ', 'ぃ': 'い', 'ぅ': 'う', 'ぇ': 'え', 'ぉ': 'お', 'っ': 'つ', 'ゃ': 'や', 'ゅ': 'ゆ', 'ょ': 'よ', 'ゎ': 'わ' };

  // 1文字を五十音表の文字へ正規化する。対象外なら null。
  function normalize(ch) {
    let c = ch;
    const code = c.codePointAt(0);
    // カタカナ(ァ〜ヶ) → ひらがな
    if (code >= 0x30a1 && code <= 0x30f6) c = String.fromCodePoint(code - 0x60);
    // 濁点・半濁点を分解して除去(が→か、ぱ→は、ゔ→う)
    c = c.normalize('NFD').replace(/[゙゚]/g, '').normalize('NFC');
    if (c.length !== 1) return null;
    if (SMALL[c]) c = SMALL[c];
    return NUMBER_OF.has(c) ? c : null;
  }

  function numberOf(kana) {
    return NUMBER_OF.get(kana);
  }

  // 番号(1〜46) → かな
  function kanaOf(n) {
    return GOJUON[n - 1];
  }

  // 点数のかな表記: 46 で割った余りのかなを先頭に、商の数だけ「ん」を続ける。0 点は "-"。
  function scoreText(n) {
    if (n === 0) return '-';
    const r = n % GOJUON.length;
    const q = Math.floor(n / GOJUON.length);
    return (r > 0 ? kanaOf(r) : '') + kanaOf(GOJUON.length).repeat(q);
  }

  return { GOJUON, normalize, numberOf, kanaOf, scoreText };
})();
