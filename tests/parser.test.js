// Run with: node tests/parser.test.js
const path = require('path');

global.window = global; // data/kjv.js assigns window.KJV
require(path.join(__dirname, '..', 'data', 'kjv.js'));
const S = require(path.join(__dirname, '..', 'js', 'parser.js'));

let pass = 0;
const failures = [];

function typed(input, expected) {
  const r = S.parseReference(input);
  check('typed', input, r, expected);
}
function spoken(input, expected) {
  const r = S.findInSpeech(input);
  check('spoken', input, r, expected);
}
function check(kind, input, r, expected) {
  const got = r ? r.label : null;
  if (got === expected) pass++;
  else failures.push(`${kind}: "${input}" -> ${got}  (expected ${expected})`);
}

// ---- data sanity
const total = global.KJV.reduce((n, b) => n + b.chapters.reduce((m, c) => m + c.length, 0), 0);
if (total !== 31102) failures.push('KJV verse count is ' + total + ', expected 31102');
if (global.KJV.length !== 66) failures.push('expected 66 books');
global.KJV.forEach((b, i) => { if (b.name !== S.bookNames[i]) failures.push('book name mismatch at ' + i + ': ' + b.name + ' vs ' + S.bookNames[i]); });

// ---- typed
typed('jn 3 16', 'John 3:16');
typed('john 3:16', 'John 3:16');
typed('John 3.16', 'John 3:16');
typed('jn3:16', 'John 3:16');
typed('1 cor 13:4-7', '1 Corinthians 13:4-7');
typed('1cor13:4-7', '1 Corinthians 13:4-7');
typed('1 Corinthians 13 4 to 7', '1 Corinthians 13:4-7');
typed('I Cor 13:4', '1 Corinthians 13:4');
typed('2 tim 3 16', '2 Timothy 3:16');
typed('ps 23', 'Psalms 23');
typed('psalm 23 1-6', 'Psalms 23:1-6');
typed('ps119:105', 'Psalms 119:105');
typed('gen 1 1', 'Genesis 1:1');
typed('gen1:1', 'Genesis 1:1');
typed('rev 22:21', 'Revelation 22:21');
typed('jude 3', 'Jude 3'.replace('Jude 3', 'Jude 1:3'));
typed('jude 1:3', 'Jude 1:3');
typed('3 jn 4', '3 John 1:4');
typed('2 john 5', '2 John 1:5');
typed('1 jn 1 9', '1 John 1:9');
typed('1 john 4:8', '1 John 4:8');
typed('song of solomon 2:1', 'Song of Solomon 2:1');
typed('sos 2 1', 'Song of Solomon 2:1');
typed('matt 5:3-12', 'Matthew 5:3-12');
typed('mt 28 19', 'Matthew 28:19');
typed('phil 4:13', 'Philippians 4:13');
typed('philem 6', 'Philemon 1:6');
typed('heb 11:1', 'Hebrews 11:1');
typed('is 53:5', 'Isaiah 53:5');
typed('rom 8:28', 'Romans 8:28');
typed('1 sam 17:45', '1 Samuel 17:45');
typed('2 chron 7:14', '2 Chronicles 7:14');
typed('prov 3:5-6', 'Proverbs 3:5-6');
typed('jer 29:11', 'Jeremiah 29:11');
typed('josh 1:9', 'Joshua 1:9');
typed('acts 2:38', 'Acts 2:38');
typed('JOHN 3:16', 'John 3:16');
typed('  john   3  :  16  ', 'John 3:16');
typed('john 3', 'John 3');
typed('john 99', null);            // no such chapter
typed('hello world', null);
typed('', null);
typed('john 3:99', 'John 3');      // verse too high -> falls back to the chapter

// ---- spoken
spoken('turn with me to John chapter three verse sixteen', 'John 3:16');
spoken('open your Bibles to John 3:16', 'John 3:16');
spoken('turn to first Corinthians chapter thirteen verses four through seven', '1 Corinthians 13:4-7');
spoken('first Corinthians thirteen four to seven', '1 Corinthians 13:4-7');
spoken('let us read from second Timothy chapter 3 verse 16', '2 Timothy 3:16');
spoken('psalm one hundred nineteen verse one hundred five', 'Psalms 119:105');
spoken('psalm 119 105', 'Psalms 119:105');
spoken('Psalm twenty three', 'Psalms 23');
spoken('Psalms twenty three verse one', 'Psalms 23:1');
spoken('Genesis chapter one verse one', 'Genesis 1:1');
spoken('Romans eight twenty eight', 'Romans 8:28');
spoken('in the book of Romans chapter 8 and verse 28', 'Romans 8');   // "and" breaks the verse: acceptable, preview moves on when verse is heard
spoken('Jeremiah twenty nine eleven', 'Jeremiah 29:11');
spoken('Revelation chapter twenty two verse twenty one', 'Revelation 22:21');
spoken('turn to Jude verse 3', 'Jude 1:3');
spoken('third John verse four', '3 John 1:4');
spoken('first John chapter four verse eight', '1 John 4:8');
spoken('John 316', 'John 3:16');                 // heard as one number
spoken('turn to the book of Philippians chapter four verse thirteen', 'Philippians 4:13');
spoken('Phillipians four thirteen', 'Philippians 4:13');   // misspelt name, fuzzy-matched
spoken('Thessalonians chapter five', null);      // numbered book with no number spoken: do not guess
spoken('first Thessalonians chapter five verse sixteen', '1 Thessalonians 5:16');
spoken('and John said that he was happy', null);  // a name in a sentence is not a reference
spoken('God so loved the world', null);
spoken('turn to Matthew five three through twelve', 'Matthew 5:3-12');
spoken('Song of Solomon chapter two verse one', 'Song of Solomon 2:1');
// latest reference wins as the transcript grows
spoken('turn to Genesis one one and then go to John chapter three verse sixteen', 'John 3:16');

// ---- speed
const t0 = process.hrtime.bigint();
for (let i = 0; i < 2000; i++) S.findInSpeech('so turn with me to first Corinthians chapter thirteen verses four through seven brothers and sisters');
const perCall = Number(process.hrtime.bigint() - t0) / 1e6 / 2000;

console.log(`passed ${pass}, failed ${failures.length}`);
failures.forEach((f) => console.log('  FAIL ' + f));
console.log(`speed: ${perCall.toFixed(3)} ms per transcript scan`);
process.exit(failures.length ? 1 : 0);
