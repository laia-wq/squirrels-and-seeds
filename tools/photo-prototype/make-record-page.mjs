// Builds record.html: a throwaway page for reading test sentences aloud in Edge or Chrome.
// The browser's speech recognition turns each reading into text, and the page saves
// those transcripts as sentences.spoken-v2.json, ready for:
//   node speak.mjs --model qwen3.8:27b --catalog catalog.large.json --sentences sentences.spoken-v2.json
//
//   node make-record-page.mjs [sentences.hard.json]
// Then open record.html. Nothing here touches the app or any database.
//
// v2: recording no longer stops by itself (it keeps listening through pauses until you press Stop),
// and the microphone icon only turns bright green once the microphone is really capturing audio.
import fs from 'node:fs';

const file = process.argv[2] || 'sentences.hard.json';
const sentences = JSON.parse(fs.readFileSync(file, 'utf8'));
const data = JSON.stringify(sentences).replace(/</g, '\\u003c');

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Read-aloud test</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  body{font-family:system-ui,sans-serif;max-width:720px;margin:32px auto;padding:0 16px;color:#222}
  h1{font-size:20px;margin:0 0 4px} .sub{color:#666;margin:0 0 20px;font-size:14px}
  .card{border:1px solid #ccc;border-radius:12px;padding:20px;margin-bottom:16px}
  .say{font-size:28px;line-height:1.3;margin:8px 0 4px} .label{font-size:12px;color:#777;text-transform:uppercase;letter-spacing:.05em}
  .heard{font-size:20px;min-height:28px;color:#0a5} button{font-size:16px;padding:10px 16px;margin:4px 6px 4px 0;border-radius:8px;border:1px solid #888;background:#f6f6f6;cursor:pointer}
  button.rec{background:#2a7;color:#fff;border-color:#2a7} button.rec.on{background:#c33;border-color:#c33}
  .bar{height:6px;background:#eee;border-radius:3px;margin-bottom:16px} .bar div{height:6px;background:#2a7;border-radius:3px}
  .warn{background:#fff7e0;border:1px solid #e5c860;padding:10px 14px;border-radius:8px;font-size:14px;margin-bottom:16px}
  .micwrap{display:flex;align-items:center;gap:16px;margin-bottom:12px}
  .mic{width:72px;height:72px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex:none;background:#eee;color:#888;transition:all .15s}
  .mic svg{width:36px;height:36px;fill:currentColor}
  .mic.wait{background:#ffe9a8;color:#a37400;animation:slow 1.2s ease-in-out infinite}
  .mic.go{background:#2a7;color:#fff;box-shadow:0 0 0 8px rgba(34,170,119,.25);animation:live 1s ease-in-out infinite}
  .mic.err{background:#fde0e0;color:#c33}
  .hint{font-size:14px;color:#666}
  @keyframes slow{50%{opacity:.5}} @keyframes live{50%{box-shadow:0 0 0 14px rgba(34,170,119,.12)}}
</style></head><body>
<h1>Read-aloud test</h1>
<p class="sub">Read the sentence as written, in a normal voice, like you're telling a volunteer. Include the "uh" and corrections as written.
Press <b>Start</b> (or the spacebar), <b>wait until the microphone icon turns bright green</b>, say the sentence, then press <b>Stop</b> (or the spacebar again). It keeps listening through pauses until you stop it.</p>
<div class="warn">Use Edge or Chrome. The browser's speech recognition sends your audio to Microsoft (Edge) or Google (Chrome), so only read these made-up sentences, nothing private.</div>
<div id="tabwarn" class="warn" style="display:none;background:#fde0e0;border-color:#e08a8a">This page is open in another tab or window. Close the other one (and this one if unsure), then open a single copy. Two copies fight over the microphone and give empty transcripts.</div>
<div class="bar"><div id="bar" style="width:0"></div></div>
<div class="card">
  <div class="label" id="count"></div>
  <div class="label">Please say</div><div class="say" id="say"></div>
  <div class="label" style="margin-top:16px">The browser heard</div><div class="heard" id="heard">(nothing yet)</div>
</div>
<div class="micwrap">
  <div id="mic" class="mic idle"><svg viewBox="0 0 24 24"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg></div>
  <div><div id="hint" class="hint">Grey: off. Yellow: starting. Bright green: listening, speak now.</div>
  <div id="dbg" class="hint" style="font-family:monospace;font-size:12px;color:#999"></div></div>
</div>
<button id="rec" class="rec">Start</button>
<button id="redo">Redo</button><button id="skip">Skip</button><button id="back">Back</button><button id="next">Next</button>
<p style="margin-top:24px"><button id="save">Download results (sentences.spoken-v2.json)</button> <button id="reset">Start over</button></p>
<script>
const S = ${data};
const KEY = 'readAloudProgress-v2:' + S.length;
let saved = {}; try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch {}
let i = Math.min(Object.keys(saved).length, S.length - 1);
// One recognizer object per recording ("session"). Only the current session may change the page,
// so a stopped or abandoned recording can never keep listening or leak words into the next sentence.
let cur = null, waitTimer = null;
const $ = (id) => document.getElementById(id);
const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;

// The microphone icon is the signal: grey = off, yellow = starting up, bright green = listening.
const HINTS = { idle: 'Grey: off. Yellow: starting. Bright green: listening, speak now.', wait: 'Starting up... wait for green', go: 'Listening', err: '' };
function state(kind, msg) { $('mic').className = 'mic ' + kind; $('hint').textContent = msg && kind !== 'go' ? msg : HINTS[kind]; }
function show() {
  $('say').textContent = S[i].text;
  $('count').textContent = 'Sentence ' + (i + 1) + ' of ' + S.length + ' · saved ' + Object.keys(saved).length;
  $('heard').textContent = saved[i] !== undefined ? saved[i] || '(skipped)' : '(nothing yet)';
  $('bar').style.width = (100 * Object.keys(saved).length / S.length) + '%';
}
function store(t, idx = i) { saved[idx] = t; localStorage.setItem(KEY, JSON.stringify(saved)); show(); }

const textOf = (s) => (s.prev + ' ' + s.text).replace(/\\s+/g, ' ').trim();
function recUi(on) { $('rec').textContent = on ? 'Stop' : 'Start'; $('rec').classList.toggle('on', on); }

function makeSession() {
  const rec = new Rec(); rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
  rec.lang = S[i].lang || 'en-CA';
  const s = { rec, prev: '', text: '', stopping: false, live: false, idx: i };
  // Edge may not send every event Chrome does, so any sign of capture turns the icon green, and the last events are shown for debugging.
  const green = () => { if (cur !== s) return; s.live = true; clearTimeout(waitTimer); clearTimeout(s.fallback); state('go', ''); };
  const log = (n) => { if (cur !== s) return; dbg.push(n); $('dbg').textContent = 'browser events: ' + dbg.slice(-8).join(' > '); };
  const dbg = [];
  rec.onstart = () => { log('start'); if (cur !== s) return; s.fallback = setTimeout(() => { if (cur === s && !s.live && !dbg.includes('audiostart')) { dbg.push('(no audiostart, going green)'); green(); } }, 2500); };
  rec.onaudiostart = () => { log('audiostart'); green(); };
  rec.onsoundstart = () => { log('soundstart'); green(); };
  rec.onspeechstart = () => { log('speechstart'); green(); };
  rec.onspeechend = () => log('speechend');
  rec.onaudioend = () => log('audioend');
  rec.onresult = (e) => {
    if (cur !== s) return;
    log('result[' + [...e.results].map((r) => (r.isFinal ? 'F:' : 'i:') + JSON.stringify(r[0] && r[0].transcript)).join(',') + ']'); green();
    if (![...e.results].some((r) => r[0] && r[0].transcript)) $('hint').textContent = 'The browser got sound but no words. Close any other tab or app using the microphone, check the right microphone is selected in Windows, and speak a little closer.';
    let t = ''; for (const r of e.results) t += r[0].transcript + ' ';
    s.text = t.trim();
    $('heard').textContent = textOf(s);
  };
  // The engine ends the session by itself after a pause. Unless you pressed Stop, listen again and keep what was heard.
  rec.onend = () => {
    if (cur !== s) return;
    log('end');
    if (s.stopping) { finish(s); return; }
    s.prev = textOf(s); s.text = ''; s.live = false;
    try { rec.start(); } catch { finish(s); }
  };
  rec.onerror = (e) => {
    log('error:' + e.error);
    if (cur !== s || e.error === 'no-speech' || e.error === 'aborted') return;
    clearTimeout(waitTimer); clearTimeout(s.fallback); const text = textOf(s); cur = null; recUi(false);
    if (text) store(text, s.idx);
    state('err', 'Error: ' + e.error + ' (allow the microphone, then press Start again)');
  };
  return s;
}
function begin() {
  if (!Rec || cur) return;
  cur = makeSession();
  recUi(true); $('heard').textContent = ''; $('dbg').textContent = '';
  state('wait', 'Starting the microphone... wait for green');
  clearTimeout(waitTimer);
  const s = cur;
  waitTimer = setTimeout(() => { if (cur === s && !s.live) state('wait', 'Still starting... if this takes long, press Stop and Start again'); }, 6000);
  try { s.rec.start(); } catch { cur = null; recUi(false); state('err', 'Could not start the microphone. Press Start again.'); }
}
// Stop: wait for the last words, then onend calls finish().
function stop() { if (!cur) return; cur.stopping = true; try { cur.rec.stop(); } catch { finish(cur); } }
function finish(s) {
  if (cur !== s) return;
  clearTimeout(waitTimer); const text = textOf(s); cur = null; recUi(false);
  if (text) store(text, s.idx);
  state('idle', text ? 'Saved. Press Next, or Redo to try again.' : 'Nothing heard. Press Start to try again.');
}
// Moving to another sentence while recording: keep what was heard for the sentence it belonged to, then cut the session loose.
function abandon() {
  if (!cur) return;
  const s = cur; clearTimeout(waitTimer); cur = null; recUi(false);
  const text = textOf(s); if (text) store(text, s.idx);
  try { s.rec.abort(); } catch {}
}

// Only one tab can use the speech engine at a time. If this page is open twice, say so (an old tab can keep the microphone busy).
try {
  const bc = new BroadcastChannel('read-aloud-tabs'); const me = Math.random();
  bc.onmessage = (m) => {
    if (m.data && m.data.from !== me) {
      $('tabwarn').style.display = 'block';
      if (m.data.type === 'hello') bc.postMessage({ type: 'here', from: me });
    }
  };
  bc.postMessage({ type: 'hello', from: me });
} catch {}

if (!Rec) { $('rec').disabled = true; $('heard').textContent = 'This browser has no speech recognition. Open the page in Edge or Chrome.'; }
function toggle() { if (cur) stop(); else begin(); }
$('rec').onclick = () => { toggle(); $('rec').blur(); };
function go(n) { abandon(); i = Math.max(0, Math.min(S.length - 1, n)); show(); state('idle', ''); }
$('redo').onclick = () => { abandon(); delete saved[i]; localStorage.setItem(KEY, JSON.stringify(saved)); show(); state('idle', ''); };
$('skip').onclick = () => { abandon(); store(''); go(i + 1); };
$('next').onclick = () => go(i + 1);
$('back').onclick = () => go(i - 1);
$('reset').onclick = () => { if (confirm('Delete all saved recordings in this page and start over?')) { saved = {}; localStorage.removeItem(KEY); go(0); } };
// Spacebar toggles recording. Stop the browser from also "clicking" whichever button has focus (that caused double toggles).
document.addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) toggle(); } });
document.addEventListener('keyup', (e) => { if (e.code === 'Space') e.preventDefault(); });
document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => b.blur()));
$('save').onclick = () => {
  const out = S.map((s, n) => ({ ...s, prompt: s.text, text: saved[n] })).filter((s) => s.text);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
  a.download = 'sentences.spoken-v2.json'; a.click();
};
show();
</script></body></html>`;

fs.writeFileSync('record.html', html);
console.log(`Wrote record.html with ${sentences.length} sentences from ${file}`);
