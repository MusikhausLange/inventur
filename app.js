'use strict';
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { toast('Speicher voll – bitte exportieren'); return false; } }
};
const fmt = n => Number(n).toLocaleString('de-DE');
const norm = s => String(s ?? '').trim();

let me = ls.get('inv.me', null);
if (!me) { me = {dev: Math.random().toString(36).slice(2, 10), who: '', area: '', mode: '1', beep: '1'}; ls.set('inv.me', me); }
if (me.beep == null) me.beep = '1';
// tap mode is the standard: every tap counts exactly once. Switched once on every phone (December 2026),
// anyone can still choose "automatisch" afterwards.
if (me.cam == null || me.tapStd !== 1) { me.cam = 'tap'; me.tapStd = 1; ls.set('inv.me', me); }
if (me.filiale == null) Object.assign(me, {filiale: '123', risiko: '123', beleg: '98'});
let counts = new Map(ls.get('inv.counts', []));   // id -> {ean, area, qty, who, dev, ts}
let master = new Map();                            // ean -> {a, n, s}
let masterInfo = null;
const undo = [];

/* ---------- helpers ---------- */
const hash = s => { let h = 5381; for (const c of s) h = (h * 33 ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
const idFor = (area, ean, dev = me.dev) => dev + '-' + hash(area + '|' + ean);
const myName = () => me.who || 'Gerät ' + me.dev.slice(0, 4);
// Lookup tolerates leading zeros (a camera often reads EAN-13 "0…" as 12-digit UPC-A)
// and falls back to the article number. A hit under another key carries that key in .e
let byArtNr = null, byDigits = null;
const unknown = a => !a && master.size > 0;
function art(code) {
  const m = master.get(code);
  if (m) return m;
  if (!byArtNr) {
    byArtNr = new Map(); byDigits = new Map();
    for (const [k, v] of master) {
      if (v.a) { byArtNr.set(v.a, {...v, e: k}); if (/^\d+$/.test(v.a)) byArtNr.set(v.a.replace(/^0+/, ''), {...v, e: k}); }
      if (/^\d+$/.test(k)) byDigits.set(k.replace(/^0+/, ''), {...v, e: k});
    }
  }
  const dz = /^\d+$/.test(code) ? code.replace(/^0+/, '') : null;
  return (dz && byDigits.get(dz)) || byArtNr.get(code) || (dz && byArtNr.get(dz)) || null;
}
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2400); }
let actx;
function audio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) {} }
function beep(ok = true) {
  if (me.beep !== '0') try {
    audio(); const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = ok ? 1500 : 320; g.gain.value = .1; o.connect(g); g.connect(actx.destination);
    o.start(); o.stop(actx.currentTime + (ok ? .07 : .25));
  } catch (e) {}
  try { navigator.vibrate && navigator.vibrate(ok ? 40 : [80, 60, 80]); } catch (e) {}
}
// ask(title, text) = yes/no, ask(..., 3) = number, ask(..., 'abc') = text
function ask(title, text, val) {
  return new Promise(res => {
    const d = $('#dlg'); $('#dt').textContent = title; $('#dx').textContent = text;
    const q = $('#dq'), isTxt = typeof val === 'string';
    q.classList.toggle('hide', val == null); q.type = isTxt ? 'text' : 'number';
    if (isTxt) q.setAttribute('list', 'areas'); else q.removeAttribute('list');
    q.inputMode = 'numeric'; if (val != null) q.value = val;
    d.onclose = () => res(d.returnValue !== 'ok' ? null : val == null ? true : isTxt ? (norm(q.value) || null) : Number(q.value));
    d.returnValue = ''; d.showModal(); if (val != null) { q.focus(); q.select(); }
  });
}
async function askLager() {
  const v = await ask('Lager-Nr.', 'In welchem Lager / Regal wird jetzt gezählt? (z. B. 401)', norm(me.area));
  if (v) { me.area = v; ls.set('inv.me', me); renderAll(); }
  return v;
}
async function askWho() {
  const v = await ask('Erfasser-Nr.', 'Wer zählt? Nummer wie bei ScanTouch, z. B. 019.', me.who || '');
  if (v) { me.who = v; ls.set('inv.me', me); $('#who').value = v; renderAll(); }
  return v;
}
const saveCounts = () => ls.set('inv.counts', [...counts]);

/* ---------- counting ---------- */
function setQty(id, base, qty) {
  qty = Math.max(0, Math.round(Number(qty) || 0));
  const old = counts.get(id), now = Date.now();
  if (qty === 0) counts.delete(id);
  else counts.set(id, {ean: base.ean, area: base.area, who: base.who, dev: base.dev, qty, ts: now, t0: (old && old.t0) || base.t0 || now, ls: base.ls || (old && old.ls) || (old && old.t0) || now});
  saveCounts(); renderAll();
}
let lastId = null, busy = false;
async function scanned(raw, fromCam) {
  let code = norm(raw).replace(/\s+/g, '');
  if (!code || busy) return;
  if (!me.who || !norm(me.area)) {
    beep(false); busy = true;
    const ok = (me.who || await askWho()) && (norm(me.area) || await askLager());
    busy = false; if (!ok) return;
  }
  const area = norm(me.area);
  const a = art(code); if (a && a.e) code = a.e;
  const id = idFor(area, code);
  const cur = counts.get(id), prev = cur ? cur.qty : 0;
  let next = prev + 1;
  beep(!!a || master.size === 0);
  // not in the article master: probably a misread or a foreign label, so count it only when confirmed
  if (unknown(a) && me.mode !== 'ask') {
    busy = true;
    const ok = await ask('Unbekannter Barcode', `${code} steht nicht im Artikelstamm. Bitte Etikett prüfen. Trotzdem zählen?`);
    busy = false; holdCam(raw, fromCam);
    if (!ok) { if (!fromCam) $('#scan').focus(); return; }
  }
  if (me.mode === 'ask') {
    busy = true;
    const q = await ask(a ? a.n || a.a || code : code, (unknown(a) ? 'Unbekannter Barcode, bitte Etikett prüfen. ' : '') + 'Wie viele Stück dazuzählen?', 1);
    busy = false; holdCam(raw, fromCam);
    if (q == null || isNaN(q)) { if (!fromCam) $('#scan').focus(); return; }
    next = prev + q;
  }
  const base = {ean: code, area, who: myName(), dev: me.dev, ls: Date.now()};
  undo.push({id, prev, base}); if (undo.length > 100) undo.shift();
  setQty(id, base, next);
  lastId = id; flashId = id;
  $('#scan').value = '';
  if (!fromCam) $('#scan').focus();
}
let flashId = null;

/* ---------- live camera scanner ---------- */
// 1D barcodes only: searching for QR codes as well makes every frame much slower
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'];
let stream = null, track = null, detector = null, zx = null, zxHard = null, wasm = false, loopT = 0, torchOn = false;
// zxing-cpp (WebAssembly): much better than zxing-js, used where the browser has no BarcodeDetector (iPhone)
const WF_ALL = ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39', 'Code93', 'Codabar', 'ITF'];
// our own shelf labels are Code 39 / Code 128; manufacturer barcodes (EAN, UPC) are ignored unless switched on
const WF_OWN = ['Code128', 'Code39'];
const ownOnly = () => me.own !== '0';
const cv = document.createElement('canvas'), cx = cv.getContext('2d', {willReadFrequently: true});

let starting = false;
async function camStart(auto) {
  if (stream || starting) return;
  audio();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    if (!auto) toast('Kamera nur über https verfügbar'); return;
  }
  starting = true; $('#camon').disabled = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1080}}});
  } catch (e) {
    starting = false; $('#camon').disabled = false;
    if (!auto) toast(e && e.name === 'NotAllowedError' ? 'Kamera-Zugriff verweigert – in den Browser-Einstellungen erlauben' : 'Kamera nicht verfügbar');
    return;
  }
  starting = false; $('#camon').disabled = false;
  if (!$('#zaehlen').classList.contains('on') || document.hidden) { stream.getTracks().forEach(t => t.stop()); stream = null; return; }
  me.camOn = true; ls.set('inv.me', me);
  const v = $('#video'); v.srcObject = stream;
  $('#cam').classList.remove('off');
  try { await v.play(); } catch (e) {}
  track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  $('#torch').classList.toggle('hide', !caps.torch);
  try { if (caps.focusMode && caps.focusMode.includes('continuous')) await track.applyConstraints({advanced: [{focusMode: 'continuous'}]}); } catch (e) {}
  if (!detector && 'BarcodeDetector' in window) {
    try {
      const sup = await BarcodeDetector.getSupportedFormats();
      const f = FORMATS.filter(x => sup.includes(x) && (!ownOnly() || /^code_/.test(x)));
      if (f.includes('code_39')) detector = new BarcodeDetector({formats: f});
    } catch (e) {}
  }
  if (!detector && !wasm && window.ZXingWASM) {
    try {
      await ZXingWASM.prepareZXingModule({overrides: {locateFile: (p, pre) => p.endsWith('.wasm') ? 'lib/zxing_reader.wasm' : pre + p}, fireImmediately: true});
      wasm = true;
    } catch (e) {}
  }
  if (!detector && !wasm && !zx && window.ZXing) {
    const Z = window.ZXing, hints = new Map();
    const B = Z.BarcodeFormat, fm = ownOnly() ? [B.CODE_128, B.CODE_39] : [B.EAN_13, B.EAN_8, B.UPC_A, B.UPC_E, B.CODE_128, B.CODE_39];
    // live frames: fast mode (a frame without a barcode costs ~30 ms instead of ~900 ms with TRY_HARDER)
    const h1 = new Map(); h1.set(Z.DecodeHintType.POSSIBLE_FORMATS, fm);
    zx = new Z.MultiFormatReader(); zx.setHints(h1);
    // a single tap may take longer and search harder
    const h2 = new Map(h1); h2.set(Z.DecodeHintType.TRY_HARDER, true);
    zxHard = new Z.MultiFormatReader(); zxHard.setHints(h2);
  }
  if (!detector && !wasm && !zx) { toast('Barcode-Erkennung konnte nicht geladen werden'); camStop(); return; }
  // zoom lets an iPhone stay far enough away to focus (its main camera can't focus closer than ~15–20 cm)
  zoomCaps = caps.zoom && caps.zoom.max >= 1.5 ? caps.zoom : null;
  $('#zoom').classList.toggle('hide', !zoomCaps);
  if (zoomCaps) setZoom(me.zoom === '2');
  camModeUI();
  loop(++loopGen);
}
// byUser: the person switched the camera off, so don't start it again by itself
function camStop(byUser) {
  clearTimeout(loopT); loopT = 0; loopGen++;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = track = null; torchOn = false; $('#torch').setAttribute('aria-pressed', 'false');
  $('#cam').classList.add('off');
  if (byUser === true) { me.camOn = false; ls.set('inv.me', me); }
}
let zoomCaps = null;
async function setZoom(on) {
  if (!track || !zoomCaps) return;
  const z = on ? Math.min(2, zoomCaps.max) : Math.max(1, zoomCaps.min || 1);
  try { await track.applyConstraints({advanced: [{zoom: z}]}); } catch (e) { return; }
  me.zoom = on ? '2' : '1'; ls.set('inv.me', me);
  $('#zoom').setAttribute('aria-pressed', String(on));
}
function camAuto() { if (me.camOn && $('#zaehlen').classList.contains('on') && !document.hidden) camStart(true); }
// Read a barcode from exactly the part of the picture inside the aiming frame
// (the video is shown with object-fit: cover, so map screen pixels to video pixels).
// Only a strip around the gold line is read, like the laser line of a hand scanner: a neighbouring
// label above or below is never counted by mistake, and it is about 8× faster than the whole frame.
// own: a tap, search a slightly wider strip thoroughly. full: the whole frame.
let pend = '', pendAt = 0;
// article barcodes hold only letters, digits, '-' and '.'; anything else is a misread
const plain = t => /^[0-9A-Za-z.\-]+$/.test(t);
async function grab(own, full) {
  const v = $('#video');
  if (!stream || v.readyState < 2 || !v.videoWidth) return null;
  const vr = v.getBoundingClientRect(), ar = $('#cam .aim').getBoundingClientRect();
  const s = Math.max(vr.width / v.videoWidth, vr.height / v.videoHeight);
  const ox = (vr.width - v.videoWidth * s) / 2, oy = (vr.height - v.videoHeight * s) / 2;
  let sx = (ar.left - vr.left - ox) / s, sy = (ar.top - vr.top - oy) / s, sw = ar.width / s, sh = ar.height / s;
  sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(v.videoWidth - sx, sw); sh = Math.min(v.videoHeight - sy, sh);
  if (!full) { const h = sh * (own ? 0.5 : 0.35); sy += (sh - h) / 2; sh = h; }
  if (sw < 10 || sh < 10) return null;
  const c = own ? document.createElement('canvas') : cv, g = own ? c.getContext('2d') : cx;
  const k = Math.min(1, (wasm ? (full ? 1280 : 1600) : own ? 1000 : 720) / sw);
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  g.imageSmoothingQuality = 'high';
  g.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
  try {
    if (detector) { const r = await detector.detect(c); return r.length && plain(r[0].rawValue) ? r[0].rawValue : null; }
    if (wasm) {
      const r = await ZXingWASM.readBarcodes(g.getImageData(0, 0, c.width, c.height),
        {formats: ownOnly() ? WF_OWN : WF_ALL, tryHarder: !!own, tryInvert: !!own, tryRotate: !!own, maxNumberOfSymbols: 1, tryCode39ExtendedMode: false});
      if (!r.length || r[0].isValid === false || !plain(r[0].text)) return null;
      const t = r[0].text, now = performance.now();
      // Code 39, Codabar and ITF carry no check digit: a smudged bar gives a wrong number.
      // Count those only once two camera frames in a row agree.
      if (!own && /Code39|Codabar|ITF/.test(r[0].format)) {
        const ok = t === pend && now - pendAt < 700; pend = t; pendAt = now;
        if (!ok) return null;
      }
      return t;
    }
    const Z = window.ZXing;
    const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)));
    const rd = own ? zxHard : zx;
    try { const t = rd.decodeWithState(bmp).getText(); return plain(t) ? t : null; } catch (e) { return null; } finally { rd.reset(); }
  } catch (e) { return null; }
}
let tapCode = '', tapAt = 0;
const TAP_MSG = 'Barcode auf die Linie halten, dann aufs Bild tippen', AUTO_MSG = 'Barcode auf die Linie halten';
function camModeUI() {
  const tap = me.cam === 'tap';
  $('#tapBtn').setAttribute('aria-pressed', String(tap)); $('#camMode').value = me.cam;
$('#ownOnly').value = ownOnly() ? '1' : '0';
$('#ownOnly').onchange = () => {
  me.own = $('#ownOnly').value; ls.set('inv.me', me);
  detector = null; zx = zxHard = null; // rebuilt with the new formats when the camera starts again
  if (stream) { camStop(); camAuto(); }
};
  $('#cam').classList.toggle('tap', tap); $('#cam').classList.remove('ready');
  $('#cammsg').textContent = tap ? TAP_MSG : AUTO_MSG;
}
let loopGen = 0;
async function loop(gen) {
  if (!stream || gen !== loopGen) return;
  // live frames: only the strip around the gold line, so a neighbouring label is never counted by mistake
  const code = busy ? null : await grab(false, false);
  const now = performance.now();
  if (me.cam === 'tap') {
    if (code) {
      if (code !== tapCode || !$('#cam').classList.contains('ready')) $('#cammsg').textContent = 'Antippen zum Erfassen: ' + code;
      tapCode = code; tapAt = now; $('#cam').classList.add('ready');
    } else if (now - tapAt > 500 && $('#cam').classList.contains('ready')) {
      $('#cam').classList.remove('ready'); $('#cammsg').textContent = TAP_MSG;
    }
  } else if (code) seen(code);
  if (!stream || gen !== loopGen) return;
  // next camera frame as soon as it arrives (don't read the same frame twice)
  const v = $('#video');
  if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => loop(gen)); else loopT = setTimeout(loop, 10, gen);
}
async function camTap(e) {
  if (me.cam !== 'tap' || !stream || busy || e.target.closest('.tools,.camstart')) return;
  let code = performance.now() - tapAt < 600 ? tapCode : null;
  if (!code) code = await grab(true);
  if (!code) { beep(false); $('#cammsg').textContent = 'Kein Barcode im Rahmen erkannt'; return; }
  const cam = $('#cam'); cam.classList.add('hit'); setTimeout(() => cam.classList.remove('hit'), 350);
  $('#cammsg').textContent = 'Erfasst: ' + code;
  scanned(code, true);
}
// when each barcode was last read. Remembering every code (not just the last one) matters:
// two labels side by side can be read alternately, and each switch used to count again.
const seenAt = new Map();
function seen(code) {
  const now = performance.now(), t = seenAt.get(code);
  seenAt.set(code, now);
  if (seenAt.size > 50) for (const [k, v] of seenAt) if (now - v > 5000) seenAt.delete(k);
  // still in view (read again within 800 ms): don't count again. Taking it away and back counts again.
  if (t && now - t < 800) return;
  const cam = $('#cam'); cam.classList.add('hit'); setTimeout(() => cam.classList.remove('hit'), 350);
  $('#cammsg').textContent = 'Erkannt: ' + code;
  scanned(code, true);
}

// after a dialog: the same barcode still in front of the camera must not count again
function holdCam(raw, fromCam) { if (fromCam) { seenAt.set(raw, performance.now()); tapAt = 0; } }

/* ---------- backup reminder ---------- */
// counts live only on this phone until they are sent, so remind every 30 minutes
const REMIND = 30 * 60e3;
function unsent() { const s = me.sentAt || 0; return rows().filter(d => d.dev === me.dev && d.ts > s); }
function renderBackup() {
  const u = unsent(), b = $('#backup');
  if (!u.length) { b.classList.add('hide'); return; }
  const since = Math.min(...u.map(d => d.ts)), min = Math.round((Date.now() - since) / 60e3);
  b.classList.toggle('hide', Date.now() - since < REMIND);
  b.textContent = `Seit ${min} Min. nicht gesichert (${fmt(u.reduce((t, d) => t + d.qty, 0))} Stück). Hier tippen: Zwischenstand senden`;
}
async function sendMine() {
  const t = new Date(), hhmm = String(t.getHours()).padStart(2, '0') + '-' + String(t.getMinutes()).padStart(2, '0');
  const ok = await share(`Inventur_${myName().replace(/[^\wäöüÄÖÜß-]+/g, '_')}_${stamp()}_${hhmm}.csv`, exportDetail(true));
  if (ok) { me.sentAt = Date.now(); ls.set('inv.me', me); renderAll(); toast('Zwischenstand gesichert'); }
}

/* ---------- rendering ---------- */
const rows = () => [...counts.entries()].map(([id, d]) => ({id, ...d}));
const label = (a, ean) => a ? (a.n || a.a || ean) : ean;
function renderScan() {
  const area = norm(me.area);
  $('#bLager').textContent = area || '–'; $('#bWho').textContent = me.who || '–';
  $('.bar').classList.toggle('need', !area);
  const r = rows().filter(d => d.area === area && d.dev === me.dev).sort((a, b) => (b.ls || b.t0 || b.ts) - (a.ls || a.t0 || a.ts)); // last scanned on top; + and − don't move rows
  $('#bQty').textContent = fmt(r.reduce((t, d) => t + d.qty, 0));
  $('#plist').innerHTML = r.length ? r.map((d, i) => { const a = art(d.ean), id = esc(d.id);
    const name = a ? (a.n || a.a || d.ean) : d.ean;
    const cl = [i === 0 ? 'last' : '', unknown(a) ? 'unk' : ''].join(' ').trim();
    return `<li data-id="${id}"${cl ? ` class="${cl}"` : ''}><button type="button" class="sw qa" data-q="${id}" tabindex="-1">Menge eingeben</button>` +
      `<button type="button" class="sw del" data-del="${id}" tabindex="-1">✕ Löschen</button><div class="row"><div class="pn"><b>${esc(name)}${unknown(a) ? ' <span class="chip">unbekannt</span>' : ''}</b>${a && name !== d.ean ? `<small>${esc(d.ean)}</small>` : ''}</div>` +
      `<button type="button" class="q" data-q="${id}" aria-label="Menge ändern">${esc(fmt(d.qty))}</button>` +
      `<button type="button" data-m="${id}" aria-label="Eins weniger">−</button><button type="button" class="p" data-p="${id}" aria-label="Eins mehr">+</button></div></li>`; }).join('')
    : `<li class="empty">${area ? 'Noch nichts in Lager ' + esc(area) + ' gezählt. Kamera auf einen Barcode richten.' : 'Oben auf „Lager“ tippen und die Lager-Nr. eintragen, dann scannen.'}</li>`;
  if (flashId) { const li = $('#plist').querySelector(`li[data-id="${CSS.escape(flashId)}"]`); if (li) li.classList.add('flash'); flashId = null; }
  const ar = [...new Set(rows().map(d => d.area))].sort();
  $('#areas').innerHTML = ar.map(a => `<option value="${esc(a)}">`).join('');
  const mine = rows().filter(d => d.dev === me.dev), devs = new Set(rows().map(d => d.dev)).size;
  const sa = me.sentAt ? Math.round((Date.now() - me.sentAt) / 60e3) : null;
  $('#status').textContent = `${fmt(mine.reduce((t, d) => t + d.qty, 0))} Stück gezählt` + (devs > 1 ? ` · ${devs} Geräte zusammengeführt` : '') +
    (mine.length ? (sa == null ? ' · noch nicht gesichert' : ` · gesichert vor ${sa < 60 ? sa + ' Min.' : Math.floor(sa / 60) + ' Std.'}`) : '');
  renderBackup();
}
let lLimit = 200;
function renderList() {
  const q = norm($('#lf').value).toLowerCase(), w = $('#lwho').value;
  const whos = [...new Set(rows().map(d => d.who))].sort();
  const sel = $('#lwho'), cur = sel.value;
  sel.innerHTML = '<option value="">Alle</option>' + whos.map(x => `<option${x === cur ? ' selected' : ''}>${esc(x)}</option>`).join('');
  let r = rows().filter(d => (!w || d.who === w) && (!q || (d.ean + ' ' + d.area + ' ' + ((art(d.ean) || {}).n || '')).toLowerCase().includes(q))).sort((a, b) => b.ts - a.ts);
  const tot = r.length; r = r.slice(0, lLimit);
  const tb = $('#ltab tbody');
  if (document.activeElement && tb.contains(document.activeElement)) return;
  tb.innerHTML = r.map(d => { const a = art(d.ean);
    return `<tr><td>${esc(a ? a.n || a.a : unknown(a) ? 'Unbekannt' : '–')}</td><td>${esc(d.ean)}</td><td>${esc(d.area)}</td><td>${esc(d.who)}</td><td class="n"><input type="number" inputmode="numeric" min="0" value="${esc(d.qty)}" data-id="${esc(d.id)}" aria-label="Menge"></td><td><button type="button" data-del="${esc(d.id)}">Löschen</button></td></tr>`; }).join('')
    || '<tr><td colspan="6" class="st">Noch keine Zählungen.</td></tr>';
  $('#lmore').innerHTML = tot > lLimit ? `${fmt(lLimit)} von ${fmt(tot)} Einträgen. <button type="button" id="lm">Mehr zeigen</button>` : `${fmt(tot)} Einträge`;
}
function aggregate() {
  const by = new Map();
  for (const d of counts.values()) { const o = by.get(d.ean) || {ean: d.ean, q: 0}; o.q += d.qty; by.set(d.ean, o); }
  return by;
}
const sollOf = a => a && a.s !== '' && a.s != null ? Number(a.s) : null;
let aLimit = 200;
function renderEval() {
  const by = aggregate(), f = $('#af').value, q = norm($('#as').value).toLowerCase();
  let list = [];
  for (const o of by.values()) { const a = master.get(o.ean); list.push({ean: o.ean, q: o.q, a, s: sollOf(a)}); }
  const miss = []; for (const [e, a] of master) if (!by.has(e) && Number(a.s) > 0) miss.push({ean: e, q: 0, a, s: Number(a.s)});
  const unk = list.filter(x => unknown(x.a)).length, diffs = list.filter(x => x.s != null && x.q !== x.s).length + miss.length;
  const pcs = list.reduce((t, x) => t + x.q, 0);
  $('#kpis').innerHTML = [[fmt(list.length), 'Artikel gezählt'], [fmt(pcs), 'Stück gesamt'], [fmt(new Set(rows().map(d => d.area)).size), 'Lager'],
    [fmt(new Set(rows().map(d => d.dev)).size), 'Geräte'], [master.size ? fmt(diffs) : '–', 'Abweichungen zum Bestand'], [master.size ? fmt(unk) : '–', 'unbekannte Barcodes']]
    .map(([b, s], i) => `<div class="kpi"><b${i === 4 && diffs ? ' class="warn"' : ''}>${b}</b><span>${s}</span></div>`).join('');
  if (f === 'diff') list = list.filter(x => x.s != null && x.q !== x.s).concat(miss);
  if (f === 'miss') list = miss;
  if (f === 'unk') list = list.filter(x => unknown(x.a));
  if (q) list = list.filter(x => (x.ean + ' ' + (x.a ? x.a.n + ' ' + x.a.a : '')).toLowerCase().includes(q));
  list.sort((x, y) => Math.abs((y.s ?? y.q) - y.q) - Math.abs((x.s ?? x.q) - x.q) || String(label(x.a, x.ean)).localeCompare(String(label(y.a, y.ean))));
  const tot = list.length;
  $('#atab tbody').innerHTML = list.slice(0, aLimit).map(x => { const d = x.s == null ? null : x.q - x.s;
    return `<tr><td>${esc(x.a ? x.a.n || x.a.a : unknown(x.a) ? 'Unbekannt' : '–')}</td><td>${esc(x.ean)}</td><td class="n">${esc(fmt(x.q))}</td><td class="n">${x.s == null ? '–' : esc(fmt(x.s))}</td><td class="n ${d ? 'warn' : d === 0 ? 'okc' : ''}">${d == null ? '–' : (d > 0 ? '+' : '') + esc(fmt(d))}</td></tr>`; }).join('')
    || '<tr><td colspan="5" class="st">Nichts in dieser Ansicht.</td></tr>';
  $('#amore').innerHTML = tot > aLimit ? `${fmt(aLimit)} von ${fmt(tot)}. <button type="button" id="am">Mehr zeigen</button>` : '';
}
function renderMaster() {
  $('#minfo').textContent = master.size
    ? `${fmt(master.size)} Artikel geladen` + (masterInfo ? ` aus „${masterInfo.file}“ am ${new Date(masterInfo.at).toLocaleString('de-DE')}.` : '.')
    : 'Kein Artikelstamm geladen. Gezählt werden kann trotzdem, die Artikel heißen dann nur nach ihrem Barcode.';
}
let rT;
function renderAll() {
  clearTimeout(rT);
  rT = setTimeout(() => { renderScan(); const t = document.querySelector('section.on').id; if (t === 'liste') renderList(); if (t === 'auswertung') renderEval(); }, 30);
}

/* ---------- CSV export ---------- */
const csvCell = v => { v = String(v ?? ''); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const csv = rs => '﻿' + rs.map(r => r.map(csvCell).join(';')).join('\r\n');
const num = n => String(n).replace('.', ',');
const stamp = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function exportSum() {
  const by = aggregate(), out = [['EAN', 'Artikelnummer', 'Bezeichnung', 'Gezählt', 'Bestand', 'Differenz']];
  for (const o of by.values()) { const a = master.get(o.ean), s = sollOf(a); out.push([o.ean, a ? a.a : '', a ? a.n : '', num(o.q), s == null ? '' : num(s), s == null ? '' : num(o.q - s)]); }
  for (const [e, a] of master) if (!by.has(e) && Number(a.s) > 0) out.push([e, a.a, a.n, '0', num(a.s), num(-a.s)]);
  return out;
}
const DETAIL_HEAD = ['Lagerort', 'EAN', 'Artikelnummer', 'Bezeichnung', 'Menge', 'Zähler', 'Zeit', 'Geräte-ID', 'Erstscan-ms', 'Export-ms'];
function exportDetail(onlyMine) {
  const out = [DETAIL_HEAD], made = Date.now();
  rows().filter(d => !onlyMine || d.dev === me.dev).sort((a, b) => a.area.localeCompare(b.area) || a.ean.localeCompare(b.ean))
    .forEach(d => { const a = master.get(d.ean); out.push([d.area, d.ean, a ? a.a : '', a ? a.n : '', num(d.qty), d.who, new Date(d.ts).toLocaleString('de-DE'), d.dev, d.t0 || d.ts, made]); });
  return out;
}
// ShopMaster import format, exactly like the ScanTouch "stocktaking.csv":
// one Beleg per Erfasser + Lager, one Pos per article in order of first scan.
const p2 = n => String(n).padStart(2, '0');
const dmy = d => p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + '.' + String(d.getFullYear()).slice(2);
const hm = d => p2(d.getHours()) + ':' + p2(d.getMinutes());
function exportShopMaster() {
  const groups = new Map();
  for (const d of counts.values()) {
    const k = d.who + '\u0000' + d.area;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(d);
  }
  const t = d => d.t0 || d.ts;
  const belege = [...groups.values()].map(g => g.sort((a, b) => t(a) - t(b))).sort((a, b) => t(a[0]) - t(b[0]));
  const now = new Date(), first = parseInt(me.beleg, 10) || 1;
  const out = [['Pos', 'BelegNr', 'Filiale', 'Erfasser', 'Lager', 'Risiko', 'Barcode_EAN', 'Sollmenge', 'Menge', 'Datum', 'Zeit', 'ArtikelNummer', 'Scanzeitpunkt']];
  belege.forEach((g, bi) => g.forEach((d, pi) => {
    const s = new Date(t(d));
    out.push([pi + 1, first + bi, me.filiale, d.who, d.area, me.risiko, d.ean, '0', d.qty, dmy(now), hm(now), '', dmy(s) + ' ' + hm(s) + ':' + p2(s.getSeconds())]);
  }));
  return {out, first, last: first + belege.length - 1, n: belege.length};
}
function download(name, rs) {
  const blob = new Blob([csv(rs)], {type: 'text/csv;charset=utf-8'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function share(name, rs) {
  const file = new File([csv(rs)], name, {type: 'text/csv'});
  if (navigator.canShare && navigator.canShare({files: [file]})) {
    try { await navigator.share({files: [file], title: name}); return true; } catch (e) { if (e && e.name === 'AbortError') return false; }
  }
  download(name, rs); return true;
}

/* ---------- CSV import (master + merge) ---------- */
function parseCSV(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const dlm = [';', '\t', ',', '|'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const out = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === dlm) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); if (row.some(x => x.trim())) out.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell); if (row.some(x => x.trim())) out.push(row);
  return out;
}
async function readText(file) {
  const buf = await file.arrayBuffer();
  let t; try { t = new TextDecoder('utf-8', {fatal: true}).decode(buf); } catch (e) { t = new TextDecoder('windows-1252').decode(buf); }
  return t.replace(/^﻿/, '');
}
const guess = (h, words) => h.findIndex(x => words.some(w => x.toLowerCase().replace(/\s/g, '').includes(w)));
let parsed = null;
async function readMaster(file) {
  const all = parseCSV(await readText(file));
  if (all.length < 2) { toast('Datei enthält keine Zeilen'); return; }
  const h = all[0].map(x => x.trim());
  parsed = {file: file.name, rows: all.slice(1)};
  const opts = '<option value="-1">– keine –</option>' + h.map((x, i) => `<option value="${i}">${esc(x || 'Spalte ' + (i + 1))}</option>`).join('');
  const set = (id, i) => { $(id).innerHTML = opts; $(id).value = String(i); };
  set('#cE', guess(h, ['ean', 'gtin', 'barcode', 'strichcode', 'upc']));
  set('#cA', guess(h, ['artikelnr', 'artnr', 'art.-nr', 'art-nr', 'artikelnummer', 'sku', 'bestellnr', 'nummer']));
  set('#cN', guess(h, ['bezeichnung', 'name', 'artikeltext', 'beschreibung', 'text', 'titel']));
  set('#cS', guess(h, ['lagerbestand', 'bestand', 'menge', 'soll', 'anzahl']));
  $('#map').classList.remove('hide'); previewMap();
}
function previewMap() {
  if (!parsed) return;
  const e = +$('#cE').value, n = +$('#cN').value;
  const ok = parsed.rows.filter(r => norm(r[e])).length;
  const ex = parsed.rows.slice(0, 3).map(r => norm(r[e]) + (n >= 0 ? ' = ' + norm(r[n]) : '')).join(' · ');
  $('#mprev').textContent = e < 0 ? 'Bitte die Barcode-Spalte wählen.' : `${fmt(ok)} Artikel mit Barcode erkannt. Beispiel: ${ex}`;
}
function applyMaster() {
  const e = +$('#cE').value, a = +$('#cA').value, n = +$('#cN').value, s = +$('#cS').value;
  if (e < 0) { toast('Barcode-Spalte fehlt'); return; }
  const m = new Map();
  for (const r of parsed.rows) {
    const k = norm(r[e]).replace(/\s+/g, ''); if (!k) continue;
    let sv = s >= 0 ? norm(r[s]).replace(/\./g, '').replace(',', '.') : ''; sv = sv === '' || isNaN(+sv) ? '' : +sv;
    m.set(k, {a: a >= 0 ? norm(r[a]) : '', n: n >= 0 ? norm(r[n]) : '', s: sv});
  }
  master = m; byArtNr = byDigits = null; masterInfo = {file: parsed.file, at: Date.now()};
  if (!ls.set('inv.master', {info: masterInfo, rows: [...master].map(([k, v]) => [k, v.a, v.n, v.s])})) return;
  $('#map').classList.add('hide'); parsed = null; $('#mfile').value = '';
  renderMaster(); renderAll(); toast(fmt(master.size) + ' Artikel übernommen');
}
async function mergeFiles(files) {
  let added = 0, skipped = 0, older = 0; const devsIn = new Set();
  // when a phone sent several interim states (e.g. by mail every 30 min), only its newest one counts,
  // whatever order the files are chosen or imported in
  const merged = ls.get('inv.merged', {}), parsed = [];
  for (const f of files) {
    const all = parseCSV(await readText(f));
    const h = (all[0] || []).map(x => x.trim());
    const ci = k => h.indexOf(k);
    const iX = ci('Export-ms');
    parsed.push({f, all, ci, made: iX >= 0 && all[1] ? Number(all[1][iX]) || 0 : 0});
  }
  parsed.sort((a, b) => a.made - b.made);
  for (const {f, all, ci, made} of parsed) {
    const [iA, iE, iQ, iW, iD, i0] = [ci('Lagerort'), ci('EAN'), ci('Menge'), ci('Zähler'), ci('Geräte-ID'), ci('Erstscan-ms')];
    if (iA < 0 || iE < 0 || iQ < 0 || iD < 0) { toast(`„${f.name}“ ist keine Zählungs-Datei dieser App`); continue; }
    const fileRows = all.slice(1).filter(r => norm(r[iD]) && norm(r[iE]));
    const devs = new Set(fileRows.map(r => norm(r[iD])));
    devs.delete(me.dev); // never overwrite this phone's own counts
    for (const d of [...devs]) if (made && (merged[d] || 0) > made) { devs.delete(d); older++; }
    if (!devs.size) { skipped++; continue; }
    for (const d of devs) merged[d] = Math.max(merged[d] || 0, made);
    // a device's file replaces everything previously imported from that device
    for (const [id, d] of counts) if (devs.has(d.dev)) counts.delete(id);
    for (const r of fileRows) {
      const dev = norm(r[iD]); if (!devs.has(dev)) continue;
      const area = norm(r[iA]), ean = norm(r[iE]), qty = Number(norm(r[iQ]).replace(',', '.')) || 0;
      if (qty <= 0) continue;
      const id = idFor(area, ean, dev), prev = counts.get(id);
      const t0 = i0 >= 0 ? Number(r[i0]) || Date.now() : Date.now();
      counts.set(id, {ean, area, qty: (prev ? prev.qty : 0) + qty, who: iW >= 0 ? norm(r[iW]) : dev, dev, ts: Date.now(), t0: prev ? Math.min(prev.t0, t0) : t0});
      added++;
    }
    devs.forEach(d => devsIn.add(d));
  }
  ls.set('inv.merged', merged); saveCounts(); renderAll();
  toast(added ? `Stand von ${devsIn.size} Handy(s) übernommen` + (older ? `, ${older} ältere Datei(en) übersprungen` : '')
    : older ? 'Schon ein neuerer Stand dieses Handys übernommen' : skipped ? 'Das ist die eigene Zählung dieses Handys' : 'Nichts übernommen');
}

/* ---------- events ---------- */
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.setAttribute('aria-selected', x === b));
  document.querySelectorAll('section').forEach(s => s.classList.toggle('on', s.id === b.dataset.t));
  if (b.dataset.t !== 'zaehlen') camStop(); else camAuto();
  renderAll();
});
$('#scanform').onsubmit = e => { e.preventDefault(); scanned($('#scan').value); };
$('#mode').value = me.mode; $('#who').value = me.who; $('#beepOn').value = me.beep;
$('#barLager').onclick = () => { if (!busy) askLager(); };
$('#barWho').onclick = () => { if (!busy) askWho(); };
$('#tapBtn').onclick = () => { me.cam = me.cam === 'tap' ? 'auto' : 'tap'; ls.set('inv.me', me); camModeUI(); toast(me.cam === 'tap' ? 'Scannen beim Antippen' : 'Automatisch scannen'); };
// swipe a row like in ScanTouch: to the left shows "Löschen", to the right "Menge eingeben"
let swOpen = null, sw = null;
function swClose() { if (swOpen) { swOpen.querySelector('.row').style.transform = ''; swOpen = null; } }
$('#plist').addEventListener('pointerdown', e => {
  const li = e.target.closest('li[data-id]'); if (!li || e.target.closest('.sw')) return;
  sw = {li, x: e.clientX, y: e.clientY, dx: 0, on: false, base: li === swOpen ? (parseFloat(li.querySelector('.row').style.transform.slice(11)) || 0) : 0};
});
$('#plist').addEventListener('pointermove', e => {
  if (!sw) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  if (!sw.on) { if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; } if (Math.abs(dx) < 10) return; sw.on = true; if (swOpen && swOpen !== sw.li) swClose(); sw.li.classList.add('drag'); }
  const w = sw.li.offsetWidth * 0.46;
  sw.dx = Math.max(-w, Math.min(w, sw.base + dx));
  sw.li.querySelector('.row').style.transform = `translateX(${sw.dx}px)`;
});
function swEnd() {
  if (!sw) return; const s = sw; sw = null; if (!s.on) return;
  s.li.classList.remove('drag'); swiped = performance.now();
  const w = s.li.offsetWidth * 0.46, row = s.li.querySelector('.row');
  if (Math.abs(s.dx) > 60) { row.style.transform = `translateX(${s.dx < 0 ? -w : w}px)`; swOpen = s.li; }
  else { row.style.transform = ''; if (swOpen === s.li) swOpen = null; }
}
$('#plist').addEventListener('pointerup', swEnd);
$('#plist').addEventListener('pointercancel', swEnd);
let swiped = 0;
$('#plist').addEventListener('click', async e => {
  if (performance.now() - swiped < 400) return; // the end of a swipe is not a tap
  const b = e.target.closest('button');
  if (swOpen && !(b && b.classList.contains('sw'))) { swClose(); return; } // a tap anywhere else closes an open row
  if (!b || busy) return;
  swClose();
  if (b.dataset.del) {
    const d = counts.get(b.dataset.del); if (!d) return;
    undo.push({id: b.dataset.del, prev: d.qty, base: d}); setQty(b.dataset.del, d, 0); toast(`${d.ean} gelöscht`); return;
  }
  const id = b.dataset.p || b.dataset.m || b.dataset.q, d = id && counts.get(id); if (!d) return;
  let q = d.qty;
  if (b.dataset.p) q++;
  else if (b.dataset.m) q--;
  else { busy = true; const v = await ask(label(art(d.ean), d.ean), 'Menge eingeben', d.qty); busy = false; if (v == null || isNaN(v)) return; q = v; }
  undo.push({id, prev: d.qty, base: d});
  setQty(id, d, q);
});
$('#mode').onchange = () => { me.mode = $('#mode').value; ls.set('inv.me', me); };
$('#camMode').value = me.cam;
$('#camMode').onchange = () => { me.cam = $('#camMode').value; ls.set('inv.me', me); camModeUI(); };
$('#cam').addEventListener('click', camTap);
$('#who').oninput = () => { me.who = norm($('#who').value); ls.set('inv.me', me); renderAll(); };
$('#beepOn').onchange = () => { me.beep = $('#beepOn').value; ls.set('inv.me', me); };
for (const k of ['filiale', 'risiko', 'beleg']) { const el = $('#sm-' + k); el.value = me[k]; el.oninput = () => { me[k] = norm(el.value); ls.set('inv.me', me); }; }
$('#exSM').onclick = async () => {
  if (!counts.size) { toast('Noch nichts gezählt'); return; }
  // last check before ShopMaster: misreads (special characters) and manufacturer EANs (12/13 digits)
  const odd = rows().filter(d => !plain(d.ean) || (ownOnly() && /^\d{12,13}$/.test(d.ean)));
  if (odd.length) {
    const list = odd.slice(0, 8).map(d => `${d.ean} (Lager ${d.area}, Erfasser ${d.who}${plain(d.ean) ? ', Hersteller-EAN' : ', Fehllesung'})`).join(' · ');
    if (!await ask(`${odd.length} verdächtige Barcodes`, `${list}${odd.length > 8 ? ' · …' : ''}. Unter „Erfasst“ korrigieren oder löschen. Trotzdem jetzt exportieren?`)) return;
  }
  const r = exportShopMaster();
  const raw = r.out.map(x => x.join(';')).join('\n') + '\n';
  const blob = new Blob([raw], {type: 'text/csv'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'stocktaking.csv';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  me.beleg = String(r.last + 1); $('#sm-beleg').value = me.beleg; ls.set('inv.me', me);
  toast(r.n === 1 ? `Beleg ${r.first} exportiert` : `Belege ${r.first}–${r.last} exportiert`);
};
$('#camon').onclick = () => camStart(false);
$('#camoff').onclick = () => camStop(true);
$('#zoom').onclick = () => setZoom(me.zoom !== '2');
$('#torch').onclick = async () => { if (!track) return; torchOn = !torchOn; try { await track.applyConstraints({advanced: [{torch: torchOn}]}); $('#torch').setAttribute('aria-pressed', String(torchOn)); } catch (e) { toast('Licht nicht verfügbar'); } };
document.addEventListener('visibilitychange', () => { if (document.hidden) camStop(); else camAuto(); });
// browsers only allow sound after a touch: unlock it on the first one
document.addEventListener('pointerdown', audio, {once: true});
$('#lf').oninput = renderList; $('#lwho').onchange = renderList;
$('#ltab').addEventListener('change', e => { const id = e.target.dataset.id; if (!id) return; const d = counts.get(id); if (d) { e.target.blur(); setQty(id, d, e.target.value); } });
$('#ltab').addEventListener('click', async e => { const id = e.target.dataset.del; if (!id) return; const d = counts.get(id); if (d && await ask('Eintrag löschen?', `${d.ean} in ${d.area} (${d.qty} Stück)`)) setQty(id, d, 0); });
$('#lmore').addEventListener('click', e => { if (e.target.id === 'lm') { lLimit += 500; renderList(); } });
$('#amore').addEventListener('click', e => { if (e.target.id === 'am') { aLimit += 500; renderEval(); } });
$('#af').onchange = renderEval; $('#as').oninput = renderEval;
$('#exMine').onclick = sendMine;
$('#backup').onclick = sendMine;
setInterval(() => { if (!document.hidden) renderScan(); }, 60e3);
// ask the browser not to clear this site's data when storage runs low
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
$('#exSum').onclick = () => download(`Inventur_Summe_${stamp()}.csv`, exportSum());
$('#exLoc').onclick = () => download(`Inventur_Lagerorte_${stamp()}.csv`, exportDetail(false));
$('#mergefile').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) await mergeFiles(fs); };
$('#mfile').onchange = e => { const f = e.target.files[0]; if (f) readMaster(f); };
['#cE', '#cA', '#cN', '#cS'].forEach(s => $(s).onchange = previewMap);
$('#mgo').onclick = applyMaster;
$('#reset').onclick = async () => {
  if (!await ask('Alle Zählungen löschen?', `${fmt(counts.size)} Einträge auf diesem Handy werden gelöscht. Das lässt sich nicht rückgängig machen.`)) return;
  counts.clear(); undo.length = 0; lastId = null; saveCounts(); ls.set('inv.merged', {}); me.sentAt = 0; ls.set('inv.me', me); renderAll();
  toast('Neue Inventur gestartet');
};
// Bluetooth/USB scanners type like a keyboard: send keys to the scan field
document.addEventListener('keydown', e => {
  if (!$('#zaehlen').classList.contains('on') || $('#dlg').open) return;
  const t = document.activeElement; if (t && /INPUT|SELECT|TEXTAREA/.test(t.tagName)) return;
  if (/^[0-9A-Za-z]$/.test(e.key)) $('#scan').focus();
});

/* ---------- boot ---------- */
{ const m = ls.get('inv.master', null); if (m) { master = new Map(m.rows.map(r => [String(r[0]), {a: r[1], n: r[2], s: r[3]}])); masterInfo = m.info; } }
renderMaster(); renderAll(); camModeUI(); camAuto();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
