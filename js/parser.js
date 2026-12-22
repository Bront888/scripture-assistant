/*
 * Scripture reference parser.
 *
 * Understands typed references ("jn 3 16", "1 cor 13:4-7", "ps23") and spoken
 * ones ("turn to first Corinthians chapter thirteen verses four through seven").
 * Works in the browser (window.Scripture) and in Node (module.exports).
 *
 * Needs the Bible data (window.KJV / global.KJV) only for validation, so a
 * reference is always checked against real chapter and verse counts.
 */
(function (root) {
  'use strict';

  // [canonical index order]: name, prefix number (0 = none), spoken names, typed-only abbreviations.
  const BOOK_DEFS = [
    ['Genesis', 0, ['genesis'], ['gen', 'ge', 'gn']],
    ['Exodus', 0, ['exodus'], ['exod', 'exo', 'ex']],
    ['Leviticus', 0, ['leviticus'], ['lev', 'le', 'lv']],
    ['Numbers', 0, ['numbers'], ['num', 'nu', 'nm', 'numb']],
    ['Deuteronomy', 0, ['deuteronomy'], ['deut', 'deu', 'dt']],
    ['Joshua', 0, ['joshua'], ['josh', 'jos', 'jsh']],
    ['Judges', 0, ['judges'], ['judg', 'jdg', 'jg']],
    ['Ruth', 0, ['ruth'], ['rut', 'ru']],
    ['1 Samuel', 1, ['samuel'], ['sam', 'sa', 'sm']],
    ['2 Samuel', 2, ['samuel'], ['sam', 'sa', 'sm']],
    ['1 Kings', 1, ['kings'], ['kgs', 'ki', 'kin', 'kn']],
    ['2 Kings', 2, ['kings'], ['kgs', 'ki', 'kin', 'kn']],
    ['1 Chronicles', 1, ['chronicles'], ['chron', 'chr']],
    ['2 Chronicles', 2, ['chronicles'], ['chron', 'chr']],
    ['Ezra', 0, ['ezra'], ['ezr']],
    ['Nehemiah', 0, ['nehemiah'], ['neh', 'ne']],
    ['Esther', 0, ['esther'], ['esth', 'est', 'es']],
    ['Job', 0, ['job'], ['jb']],
    ['Psalms', 0, ['psalms', 'psalm'], ['ps', 'psa', 'pslm', 'psm', 'pss']],
    ['Proverbs', 0, ['proverbs', 'proverb'], ['prov', 'pro', 'prv', 'pr']],
    ['Ecclesiastes', 0, ['ecclesiastes'], ['eccles', 'eccl', 'ecc', 'ec']],
    ['Song of Solomon', 0, ['song of solomon', 'song of songs', 'songs of solomon'], ['songs', 'song', 'sos', 'ss', 'cant', 'canticles']],
    ['Isaiah', 0, ['isaiah'], ['isa', 'is']],
    ['Jeremiah', 0, ['jeremiah'], ['jer', 'je']],
    ['Lamentations', 0, ['lamentations'], ['lam', 'la']],
    ['Ezekiel', 0, ['ezekiel'], ['ezek', 'eze', 'ezk']],
    ['Daniel', 0, ['daniel'], ['dan', 'da', 'dn']],
    ['Hosea', 0, ['hosea'], ['hos', 'ho']],
    ['Joel', 0, ['joel'], ['jl']],
    ['Amos', 0, ['amos'], ['am']],
    ['Obadiah', 0, ['obadiah'], ['obad', 'oba', 'ob']],
    ['Jonah', 0, ['jonah'], ['jon', 'jnh']],
    ['Micah', 0, ['micah'], ['mic', 'mc']],
    ['Nahum', 0, ['nahum'], ['nah', 'na']],
    ['Habakkuk', 0, ['habakkuk'], ['hab', 'hb']],
    ['Zephaniah', 0, ['zephaniah'], ['zeph', 'zep', 'zp']],
    ['Haggai', 0, ['haggai'], ['hag', 'hg']],
    ['Zechariah', 0, ['zechariah'], ['zech', 'zec', 'zc']],
    ['Malachi', 0, ['malachi'], ['mal', 'ml']],
    ['Matthew', 0, ['matthew', 'mathew'], ['matt', 'mat', 'mt']],
    ['Mark', 0, ['mark'], ['mrk', 'mar', 'mk', 'mr']],
    ['Luke', 0, ['luke'], ['luk', 'lk']],
    ['John', 0, ['john'], ['joh', 'jhn', 'jn']],
    ['Acts', 0, ['acts'], ['act', 'ac']],
    ['Romans', 0, ['romans'], ['rom', 'ro', 'rm']],
    ['1 Corinthians', 1, ['corinthians'], ['cor']],
    ['2 Corinthians', 2, ['corinthians'], ['cor']],
    ['Galatians', 0, ['galatians'], ['gal', 'ga']],
    ['Ephesians', 0, ['ephesians'], ['eph', 'ephes']],
    ['Philippians', 0, ['philippians'], ['phil', 'php', 'pp']],
    ['Colossians', 0, ['colossians'], ['col']],
    ['1 Thessalonians', 1, ['thessalonians'], ['thess', 'thes', 'th']],
    ['2 Thessalonians', 2, ['thessalonians'], ['thess', 'thes', 'th']],
    ['1 Timothy', 1, ['timothy'], ['tim', 'ti']],
    ['2 Timothy', 2, ['timothy'], ['tim', 'ti']],
    ['Titus', 0, ['titus'], ['tit']],
    ['Philemon', 0, ['philemon'], ['philem', 'phm', 'pm']],
    ['Hebrews', 0, ['hebrews'], ['heb']],
    ['James', 0, ['james'], ['jas', 'jm']],
    ['1 Peter', 1, ['peter'], ['pet', 'pe', 'pt']],
    ['2 Peter', 2, ['peter'], ['pet', 'pe', 'pt']],
    ['1 John', 1, ['john'], ['jn', 'jhn', 'joh']],
    ['2 John', 2, ['john'], ['jn', 'jhn', 'joh']],
    ['3 John', 3, ['john'], ['jn', 'jhn', 'joh']],
    ['Jude', 0, ['jude'], ['jud', 'jd']],
    ['Revelation', 0, ['revelation', 'revelations'], ['rev', 're', 'rv']],
  ];

  const BOOK_NAMES = BOOK_DEFS.map((d) => d[0]);

  // alias tables: key is "alias" (unnumbered books) or "N alias" (numbered books)
  const SPOKEN = new Map();
  const TYPED = new Map();
  let maxAliasWords = 1;
  BOOK_DEFS.forEach(([, num, names, abbr], idx) => {
    const put = (map, alias) => {
      const key = num ? num + ' ' + alias : alias;
      if (!map.has(key)) map.set(key, idx);
      maxAliasWords = Math.max(maxAliasWords, alias.split(' ').length);
    };
    names.forEach((n) => { put(SPOKEN, n); put(TYPED, n); });
    abbr.forEach((a) => put(TYPED, a));
  });

  const PREFIX_SPOKEN = { 1: 1, 2: 2, 3: 3, first: 1, second: 2, third: 3 };
  const PREFIX_TYPED = Object.assign({ i: 1, ii: 2, iii: 3 }, PREFIX_SPOKEN);

  // Words that can legitimately appear right after a book and before numbers
  const KW_CHAPTER = new Set(['chapter', 'chapters', 'ch', 'chap']);
  const KW_VERSE = new Set(['verse', 'verses', 'vs', 'v', 'ver', 'vv']);
  const KW_RANGE = new Set(['to', 'through', 'thru', 'until', 'till']);

  const ONES = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
  const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

  // ---------------------------------------------------------------- tokenising

  function isNum(t) { return typeof t === 'string' && /^\d+$/.test(t); }

  /** Read a spoken number starting at tokens[i]; returns {value, len} or null. */
  function numberWordAt(tokens, i) {
    let j = i;
    let val = 0;
    const t0 = tokens[j];
    const startsNumber = (t) => t in ONES || t in TEENS || t in TENS;

    if ((t0 in ONES || t0 === 'a') && tokens[j + 1] === 'hundred') {
      val = (t0 === 'a' ? 1 : ONES[t0]) * 100;
      j += 2;
      if (tokens[j] === 'and' && tokens[j + 1] && startsNumber(tokens[j + 1])) j += 1;
    }
    const t = tokens[j];
    if (t in TENS) {
      val += TENS[t]; j++;
      if (tokens[j] in ONES) { val += ONES[tokens[j]]; j++; }
    } else if (t in TEENS) {
      val += TEENS[t]; j++;
    } else if (t in ONES) {
      val += ONES[t]; j++;
    } else if (j === i) {
      return null;
    }
    if (j === i) return null;
    return { value: val, len: j - i };
  }

  function tokenize(text) {
    let s = String(text || '').toLowerCase();
    s = s.replace(/&/g, ' and ');
    s = s.replace(/\b(\d+)(?:st|nd|rd|th)\b/g, '$1');
    s = s.replace(/(\d)\s*[–—-]\s*(\d)/g, '$1 to $2');       // 4-7  -> 4 to 7
    s = s.replace(/(\d)\s*[:.]\s*(\d)/g, '$1 colon $2');      // 3:16 -> 3 colon 16
    s = s.replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2'); // 1cor13 -> 1 cor 13
    s = s.replace(/[^a-z0-9\s]/g, ' ');
    const raw = s.split(/\s+/).filter(Boolean);

    const out = [];
    for (let i = 0; i < raw.length;) {
      const n = isNum(raw[i]) ? null : numberWordAt(raw, i);
      if (n) { out.push(String(n.value)); i += n.len; } else { out.push(raw[i]); i++; }
    }
    return out;
  }

  // ------------------------------------------------------------ fuzzy matching

  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const prev = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      let cur = [i];
      let rowMin = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return max + 1;
      for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
    }
    return prev[b.length];
  }

  const FUZZY_WORDS = [];
  (function () {
    const seen = new Set();
    BOOK_DEFS.forEach(([, , names]) => names.forEach((n) => {
      if (n.indexOf(' ') === -1 && n.length >= 5 && !seen.has(n)) { seen.add(n); FUZZY_WORDS.push(n); }
    }));
  })();

  function fuzzyWord(tok) {
    if (tok.length < 5 || !/^[a-z]+$/.test(tok)) return null;
    const max = tok.length >= 8 ? 2 : 1;
    let best = null; let bestD = max + 1;
    for (const w of FUZZY_WORDS) {
      const d = lev(tok, w, max);
      if (d < bestD) { bestD = d; best = w; }
    }
    return best;
  }

  // ------------------------------------------------------------- book matching

  function matchBookAt(tokens, i, typed) {
    const table = typed ? TYPED : SPOKEN;
    const prefixes = typed ? PREFIX_TYPED : PREFIX_SPOKEN;
    const tryAlias = (start, num) => {
      for (let n = Math.min(maxAliasWords, tokens.length - start); n >= 1; n--) {
        const alias = tokens.slice(start, start + n).join(' ');
        const key = num ? num + ' ' + alias : alias;
        if (table.has(key)) return { bookIndex: table.get(key), len: n };
      }
      return null;
    };
    const t = tokens[i];
    if (t in prefixes) {
      const m = tryAlias(i + 1, prefixes[t]);
      if (m) return { bookIndex: m.bookIndex, len: m.len + 1 };
    }
    return tryAlias(i, 0);
  }

  // ---------------------------------------------------------------- tail parse

  function parseTail(tokens, start, chapterCount) {
    let k = start;
    let sawChapterKw = false;
    if (KW_CHAPTER.has(tokens[k])) { sawChapterKw = true; k++; }

    let chapter = null; let vStart = null; let vEnd = null;

    // "Jude verse 3" - verse keyword straight after a single-chapter book
    if (!sawChapterKw && KW_VERSE.has(tokens[k]) && isNum(tokens[k + 1]) && chapterCount === 1) {
      return { chapter: 1, vStart: +tokens[k + 1], vEnd: parseEnd(tokens, k + 2, +tokens[k + 1]).end, used: parseEnd(tokens, k + 2, +tokens[k + 1]).k - start };
    }
    if (!isNum(tokens[k])) return null;
    const first = +tokens[k]; k++;

    if (chapterCount === 1 && !sawChapterKw && !(tokens[k] === 'colon' || KW_VERSE.has(tokens[k]) || isNum(tokens[k]))) {
      // "Jude 3": the lone number is the verse
      const e = parseEnd(tokens, k, first);
      return { chapter: 1, vStart: first, vEnd: e.end, used: e.k - start };
    }
    chapter = first;

    if (tokens[k] === 'colon' || KW_VERSE.has(tokens[k])) {
      if (isNum(tokens[k + 1])) { vStart = +tokens[k + 1]; k += 2; }
    } else if (isNum(tokens[k])) {
      vStart = +tokens[k]; k++;
    }
    if (vStart != null) {
      const e = parseEnd(tokens, k, vStart);
      vEnd = e.end; k = e.k;
    }
    return { chapter, vStart, vEnd, used: k - start };
  }

  function parseEnd(tokens, k, vStart) {
    if (KW_RANGE.has(tokens[k]) && isNum(tokens[k + 1]) && +tokens[k + 1] > vStart) {
      return { end: +tokens[k + 1], k: k + 2 };
    }
    return { end: null, k };
  }

  // ---------------------------------------------------------------- validation

  function bibleData() {
    return root.KJV || (typeof globalThis !== 'undefined' ? globalThis.KJV : null) || null;
  }

  function chapterCountOf(bookIndex) {
    const data = bibleData();
    return data && data[bookIndex] ? data[bookIndex].chapters.length : 150;
  }

  function versesIn(bookIndex, chapter) {
    const data = bibleData();
    if (!data || !data[bookIndex] || !data[bookIndex].chapters[chapter - 1]) return 0;
    return data[bookIndex].chapters[chapter - 1].length;
  }

  function buildLabel(r) {
    let s = BOOK_NAMES[r.bookIndex] + ' ' + r.chapter;
    if (r.verseStart != null) {
      s += ':' + r.verseStart;
      if (r.verseEnd != null && r.verseEnd !== r.verseStart) s += '-' + r.verseEnd;
    }
    return s;
  }

  /** Check a raw reference against real chapter/verse counts. Returns a ref or null. */
  function finish(bookIndex, tail) {
    const data = bibleData();
    let { chapter, vStart, vEnd } = tail;
    const chapters = chapterCountOf(bookIndex);
    let warning = null;

    // "John 316" (spoken "three sixteen" heard as one number)
    if (data && chapter > chapters && vStart == null && chapter >= 100) {
      const s = String(chapter);
      for (let cut = 1; cut < s.length; cut++) {
        const c = +s.slice(0, cut); const v = +s.slice(cut);
        if (c >= 1 && c <= chapters && v >= 1 && v <= versesIn(bookIndex, c)) { chapter = c; vStart = v; break; }
      }
    }
    if (chapter < 1 || chapter > chapters) return null;

    if (data && vStart != null) {
      const count = versesIn(bookIndex, chapter);
      if (vStart < 1 || vStart > count) {
        warning = BOOK_NAMES[bookIndex] + ' ' + chapter + ' only has ' + count + ' verses';
        vStart = null; vEnd = null;
      } else if (vEnd != null && vEnd > count) {
        vEnd = count;
      }
    }
    const ref = { bookIndex, book: BOOK_NAMES[bookIndex], chapter, verseStart: vStart, verseEnd: vEnd, warning };
    ref.label = buildLabel(ref);
    ref.complete = vStart != null;
    return ref;
  }

  // ------------------------------------------------------------------ scanning

  /** Find every reference in the text, left to right. */
  function scan(text, mode) {
    const typed = mode !== 'speech';
    const tokens = tokenize(text);
    const table = typed ? TYPED : SPOKEN;

    // fuzzy-fix misheard book names, but only when a number or "chapter" follows
    for (let i = 0; i < tokens.length - 1; i++) {
      const t = tokens[i];
      if (isNum(t) || table.has(t) || t.length < 5) continue;
      const next = tokens[i + 1];
      if (!(isNum(next) || KW_CHAPTER.has(next))) continue;
      const fixed = fuzzyWord(t);
      if (fixed) tokens[i] = fixed;
    }

    const found = [];
    for (let i = 0; i < tokens.length;) {
      const m = matchBookAt(tokens, i, typed);
      if (!m) { i++; continue; }
      const tail = parseTail(tokens, i + m.len, chapterCountOf(m.bookIndex));
      if (!tail) { i += m.len; continue; }
      const ref = finish(m.bookIndex, tail);
      if (ref) { ref.tokenIndex = i; found.push(ref); }
      i += m.len + tail.used;
    }
    return found;
  }

  /** Typed search box: first reference in the text, or null. */
  function parseReference(text) {
    const all = scan(text, 'typed');
    return all.length ? all[0] : null;
  }

  /** Live transcript: the most recent reference, or null. */
  function findInSpeech(text) {
    const all = scan(text, 'speech');
    return all.length ? all[all.length - 1] : null;
  }

  /**
   * Every word the spoken-reference parser understands, plus a few common lead-in words.
   * The offline speech engine can be restricted to this list, which makes it far more
   * accurate on references (everything else is heard as "[unk]").
   */
  function vocabulary() {
    const words = new Set();
    BOOK_DEFS.forEach((d) => d[2].forEach((n) => n.split(' ').forEach((w) => words.add(w))));
    ['first', 'second', 'third', 'hundred', 'and', 'a'].forEach((w) => words.add(w));
    [ONES, TEENS, TENS].forEach((t) => Object.keys(t).forEach((w) => words.add(w)));
    [KW_CHAPTER, KW_VERSE, KW_RANGE].forEach((s) => s.forEach((w) => { if (w.length > 2) words.add(w); }));
    ['turn', 'open', 'to', 'the', 'book', 'of', 'in', 'your', 'bible', 'bibles', 'read', 'look', 'at', 'with', 'me',
      'go', 'back', 'now', 'lets', 'let', 'us', 'from', 'into', 'colon'].forEach((w) => words.add(w));
    return Array.from(words).sort();
  }

  const api = { parseReference, findInSpeech, scan, tokenize, buildLabel, vocabulary, bookNames: BOOK_NAMES, versesIn, chapterCountOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Scripture = api;
})(typeof window !== 'undefined' ? window : globalThis);
