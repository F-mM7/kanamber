'use strict';

// ローマ字 → かなの変換(PC の物理キー入力用)。
// 1打鍵ずつ feed() に渡し、かなが確定するたびに判定用の1文字を返す。
//
// 変換表: Google 日本語入力(Mozc)のローマ字テーブル
//   https://github.com/google/mozc/blob/master/src/data/preedit/romanji-hiragana.tsv
// のうち英字とアポストロフィだけで打てる綴りを機械的に取り込み、
// Microsoft IME の一覧(https://blogs.windows.com/japan/2016/09/27/jpimetips3/ の表画像)に
// あって Mozc にない綴り(qwa・qya・fwa・fyi など)を末尾に加えたもの。
// 値が [出力, 残り] の項目は、確定後にバッファへ「残り」を戻す(kk → っ + k)。
//
// このゲームは1文字で判定するため、出力の扱いは次のとおり。
// - 拗音など2文字になる出力(kya → きゃ)は先頭の1文字(き)だけを判定する。
// - 促音(残りのある項目: kk → っ + k)は判定しない。バッファは残り(k)だけになる。
// - かな以外の出力(zh → ← など)は呼び出し側の正規化で捨てられる。
const Romaji = (() => {
  const TABLE = {
    'zh': '←', 'zj': '↓', 'zk': '↑', 'zl': '→', 'va': 'ゔぁ', 'vi': 'ゔぃ', 'vu': 'ゔ', 've': 'ゔぇ',
    'vo': 'ゔぉ', 'vya': 'ゔゃ', 'vyi': 'ゔぃ', 'vyu': 'ゔゅ', 'vye': 'ゔぇ', 'vyo': 'ゔょ', 'qq': ['っ', 'q'],
    'vv': ['っ', 'v'], 'll': ['っ', 'l'], 'xx': ['っ', 'x'], 'kk': ['っ', 'k'], 'gg': ['っ', 'g'],
    'ss': ['っ', 's'], 'zz': ['っ', 'z'], 'jj': ['っ', 'j'], 'tt': ['っ', 't'], 'tch': ['っ', 'ch'],
    'dd': ['っ', 'd'], 'hh': ['っ', 'h'], 'ff': ['っ', 'f'], 'bb': ['っ', 'b'], 'pp': ['っ', 'p'],
    'mm': ['っ', 'm'], 'yy': ['っ', 'y'], 'rr': ['っ', 'r'], 'ww': ['っ', 'w'], 'www': ['w', 'ww'],
    'cc': ['っ', 'c'], 'kya': 'きゃ', 'kyi': 'きぃ', 'kyu': 'きゅ', 'kye': 'きぇ', 'kyo': 'きょ', 'gya': 'ぎゃ',
    'gyi': 'ぎぃ', 'gyu': 'ぎゅ', 'gye': 'ぎぇ', 'gyo': 'ぎょ', 'sya': 'しゃ', 'syi': 'しぃ', 'syu': 'しゅ',
    'sye': 'しぇ', 'syo': 'しょ', 'sha': 'しゃ', 'shi': 'し', 'shu': 'しゅ', 'she': 'しぇ', 'sho': 'しょ',
    'zya': 'じゃ', 'zyi': 'じぃ', 'zyu': 'じゅ', 'zye': 'じぇ', 'zyo': 'じょ', 'tya': 'ちゃ', 'tyi': 'ちぃ',
    'tyu': 'ちゅ', 'tye': 'ちぇ', 'tyo': 'ちょ', 'cha': 'ちゃ', 'chi': 'ち', 'chu': 'ちゅ', 'che': 'ちぇ',
    'cho': 'ちょ', 'cya': 'ちゃ', 'cyi': 'ちぃ', 'cyu': 'ちゅ', 'cye': 'ちぇ', 'cyo': 'ちょ', 'dya': 'ぢゃ',
    'dyi': 'ぢぃ', 'dyu': 'ぢゅ', 'dye': 'ぢぇ', 'dyo': 'ぢょ', 'tsa': 'つぁ', 'tsi': 'つぃ', 'tse': 'つぇ',
    'tso': 'つぉ', 'tha': 'てゃ', 'thi': 'てぃ', "t'i": 'てぃ', 'thu': 'てゅ', 'the': 'てぇ', 'tho': 'てょ',
    "t'yu": 'てゅ', 'dha': 'でゃ', 'dhi': 'でぃ', "d'i": 'でぃ', 'dhu': 'でゅ', 'dhe': 'でぇ', 'dho': 'でょ',
    "d'yu": 'でゅ', 'twa': 'とぁ', 'twi': 'とぃ', 'twu': 'とぅ', 'twe': 'とぇ', 'two': 'とぉ', "t'u": 'とぅ',
    'dwa': 'どぁ', 'dwi': 'どぃ', 'dwu': 'どぅ', 'dwe': 'どぇ', 'dwo': 'どぉ', "d'u": 'どぅ', 'nya': 'にゃ',
    'nyi': 'にぃ', 'nyu': 'にゅ', 'nye': 'にぇ', 'nyo': 'にょ', 'hya': 'ひゃ', 'hyi': 'ひぃ', 'hyu': 'ひゅ',
    'hye': 'ひぇ', 'hyo': 'ひょ', 'bya': 'びゃ', 'byi': 'びぃ', 'byu': 'びゅ', 'bye': 'びぇ', 'byo': 'びょ',
    'pya': 'ぴゃ', 'pyi': 'ぴぃ', 'pyu': 'ぴゅ', 'pye': 'ぴぇ', 'pyo': 'ぴょ', 'fa': 'ふぁ', 'fi': 'ふぃ',
    'fu': 'ふ', 'fe': 'ふぇ', 'fo': 'ふぉ', 'fya': 'ふゃ', 'fyu': 'ふゅ', 'fyo': 'ふょ', 'hwa': 'ふぁ',
    'hwi': 'ふぃ', 'hwe': 'ふぇ', 'hwo': 'ふぉ', 'hwyu': 'ふゅ', 'mya': 'みゃ', 'myi': 'みぃ', 'myu': 'みゅ',
    'mye': 'みぇ', 'myo': 'みょ', 'rya': 'りゃ', 'ryi': 'りぃ', 'ryu': 'りゅ', 'rye': 'りぇ', 'ryo': 'りょ',
    "n'": 'ん', 'nn': 'ん', 'n': 'ん', 'xn': 'ん', 'a': 'あ', 'i': 'い', 'u': 'う', 'wu': 'う', 'e': 'え',
    'o': 'お', 'xa': 'ぁ', 'xi': 'ぃ', 'xu': 'ぅ', 'xe': 'ぇ', 'xo': 'ぉ', 'la': 'ぁ', 'li': 'ぃ',
    'lu': 'ぅ', 'le': 'ぇ', 'lo': 'ぉ', 'lyi': 'ぃ', 'xyi': 'ぃ', 'lye': 'ぇ', 'xye': 'ぇ', 'ye': 'いぇ',
    'ka': 'か', 'ki': 'き', 'ku': 'く', 'ke': 'け', 'ko': 'こ', 'xka': 'ヵ', 'xke': 'ヶ', 'lka': 'ヵ',
    'lke': 'ヶ', 'ga': 'が', 'gi': 'ぎ', 'gu': 'ぐ', 'ge': 'げ', 'go': 'ご', 'sa': 'さ', 'si': 'し',
    'su': 'す', 'se': 'せ', 'so': 'そ', 'ca': 'か', 'ci': 'し', 'cu': 'く', 'ce': 'せ', 'co': 'こ',
    'qa': 'くぁ', 'qi': 'くぃ', 'qu': 'く', 'qe': 'くぇ', 'qo': 'くぉ', 'kwa': 'くぁ', 'kwi': 'くぃ',
    'kwu': 'くぅ', 'kwe': 'くぇ', 'kwo': 'くぉ', 'gwa': 'ぐぁ', 'gwi': 'ぐぃ', 'gwu': 'ぐぅ', 'gwe': 'ぐぇ',
    'gwo': 'ぐぉ', 'swa': 'すぁ', 'swi': 'すぃ', 'swu': 'すぅ', 'swe': 'すぇ', 'swo': 'すぉ', 'zwa': 'ずぁ',
    'zwi': 'ずぃ', 'zwu': 'ずぅ', 'zwe': 'ずぇ', 'zwo': 'ずぉ', 'za': 'ざ', 'zi': 'じ', 'zu': 'ず', 'ze': 'ぜ',
    'zo': 'ぞ', 'ja': 'じゃ', 'ji': 'じ', 'ju': 'じゅ', 'je': 'じぇ', 'jo': 'じょ', 'jya': 'じゃ', 'jyi': 'じぃ',
    'jyu': 'じゅ', 'jye': 'じぇ', 'jyo': 'じょ', 'ta': 'た', 'ti': 'ち', 'tu': 'つ', 'tsu': 'つ', 'te': 'て',
    'to': 'と', 'da': 'だ', 'di': 'ぢ', 'du': 'づ', 'de': 'で', 'do': 'ど', 'xtu': 'っ', 'xtsu': 'っ',
    'ltu': 'っ', 'ltsu': 'っ', 'na': 'な', 'ni': 'に', 'nu': 'ぬ', 'ne': 'ね', 'no': 'の', 'ha': 'は',
    'hi': 'ひ', 'hu': 'ふ', 'he': 'へ', 'ho': 'ほ', 'ba': 'ば', 'bi': 'び', 'bu': 'ぶ', 'be': 'べ',
    'bo': 'ぼ', 'pa': 'ぱ', 'pi': 'ぴ', 'pu': 'ぷ', 'pe': 'ぺ', 'po': 'ぽ', 'ma': 'ま', 'mi': 'み',
    'mu': 'む', 'me': 'め', 'mo': 'も', 'xya': 'ゃ', 'lya': 'ゃ', 'ya': 'や', 'wyi': 'ゐ', 'xyu': 'ゅ',
    'lyu': 'ゅ', 'yu': 'ゆ', 'wye': 'ゑ', 'xyo': 'ょ', 'lyo': 'ょ', 'yo': 'よ', 'ra': 'ら', 'ri': 'り',
    'ru': 'る', 're': 'れ', 'ro': 'ろ', 'xwa': 'ゎ', 'lwa': 'ゎ', 'wa': 'わ', 'wi': 'うぃ', 'we': 'うぇ',
    'wo': 'を', 'wha': 'うぁ', 'whi': 'うぃ', 'whu': 'う', 'whe': 'うぇ', 'who': 'うぉ', 'qwa': 'くぁ',
    'qwi': 'くぃ', 'qwu': 'くぅ', 'qwe': 'くぇ', 'qwo': 'くぉ', 'qya': 'くゃ', 'qyi': 'くぃ', 'qyu': 'くゅ',
    'qye': 'くぇ', 'qyo': 'くょ', 'fwa': 'ふぁ', 'fwi': 'ふぃ', 'fwu': 'ふぅ', 'fwe': 'ふぇ', 'fwo': 'ふぉ',
    'fyi': 'ふぃ', 'fye': 'ふぇ',
  };

  // 表の綴りの途中まで(完全一致を除く)の集合。これに含まれる間は続きを待つ。
  const PREFIXES = new Set();
  for (const key of Object.keys(TABLE)) {
    for (let i = 1; i < key.length; i++) PREFIXES.add(key.slice(0, i));
  }

  function entryOf(key) {
    const v = TABLE[key];
    return Array.isArray(v) ? { out: v[0], rest: v[1] } : { out: v, rest: '' };
  }

  // 変換器を作る。buffer は入力途中のローマ字。
  function create() {
    let buffer = '';

    // 確定した項目を処理し、判定する文字があれば out に足す
    function emit(key, out) {
      const { out: text, rest } = entryOf(key);
      if (!rest) out.push(text[0]); // 促音(残りあり)は判定しない
      return rest;
    }

    // 1文字(英小文字かアポストロフィ)を加え、確定したかなの先頭文字の配列を返す
    function feed(ch) {
      const out = [];
      buffer += ch;
      while (buffer) {
        if (PREFIXES.has(buffer)) break; // 続きを待つ(n、ky、ww など)
        if (TABLE[buffer] !== undefined) {
          buffer = emit(buffer, out);
          continue; // 残りがさらに確定することはないが、表の内容に依存しないよう再評価する
        }
        // 表に続きようがない: 確定できる最長の先頭部分を確定し、残りで再解釈する(nk → ん + k)。
        // 確定できる先頭部分がなければ先頭の1文字を捨てる(IME と同様)。
        let len = buffer.length - 1;
        while (len > 0 && TABLE[buffer.slice(0, len)] === undefined) len--;
        if (len > 0) {
          const rest = emit(buffer.slice(0, len), out);
          buffer = rest + buffer.slice(len);
        } else {
          buffer = buffer.slice(1);
        }
      }
      return out;
    }

    function backspace() {
      buffer = buffer.slice(0, -1);
    }

    function reset() {
      buffer = '';
    }

    return { feed, backspace, reset, get buffer() { return buffer; } };
  }

  return { TABLE, create };
})();
