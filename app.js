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
if (me.cam == null) me.cam = 'auto';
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
function ask(title, text, num) {
  return new Promise(res => {
    const d = $('#dlg'); $('#dt').textContent = title; $('#dx').textContent = text;
    const q = $('#dq'); q.classList.toggle('hide', num == null); if (num != null) q.value = num;
    d.onclose = () => res(d.returnValue === 'ok' ? (num != null ? Number(q.value) : true) : null);
    d.returnValue = ''; d.showModal(); if (num != null) { q.focus(); q.select(); }
  });
}
const saveCounts = () => ls.set('inv.counts', [...counts]);

/* ---------- counting ---------- */
function setQty(id, base, qty) {
  qty = Math.max(0, Math.round(Number(qty) || 0));
  const old = counts.get(id), now = Date.now();
  if (qty === 0) counts.delete(id);
  else counts.set(id, {ean: base.ean, area: base.area, who: base.who, dev: base.dev, qty, ts: now, t0: (old && old.t0) || base.t0 || now});
  saveCounts(); renderAll();
}
let lastId = null, busy = false;
async function scanned(raw, fromCam) {
  let code = norm(raw).replace(/\s+/g, '');
  if (!code || busy) return;
  const area = norm($('#area').value);
  if (!me.who) { beep(false); toast('Bitte zuerst unter Einstellungen die Erfasser-Nr. eintragen'); return; }
  if (!area) { beep(false); toast('Bitte zuerst die Lager-Nr. eintragen'); $('#area').focus(); return; }
  const a = art(code); if (a && a.e) code = a.e;
  const id = idFor(area, code);
  const cur = counts.get(id), prev = cur ? cur.qty : 0;
  let next = prev + 1;
  beep(!!a || master.size === 0);
  if (me.mode === 'ask') {
    busy = true;
    const q = await ask(a ? a.n || a.a || code : code, (unknown(a) ? 'Unbekannter Barcode. ' : '') + 'Wie viele Stück dazuzählen?', 1);
    busy = false;
    if (q == null || isNaN(q)) { if (!fromCam) $('#scan').focus(); return; }
    next = prev + q;
  }
  const base = {ean: code, area, who: myName(), dev: me.dev};
  undo.push({id, prev, base}); if (undo.length > 100) undo.shift();
  setQty(id, base, next);
  lastId = id; showLast(true);
  $('#scan').value = '';
  if (!fromCam) $('#scan').focus();
}
function showLast(fl) {
  const d = lastId && counts.get(lastId);
  if (!d) { $('#lqty').classList.add('hide'); if (lastId) { $('#lname').textContent = 'Auf 0 gesetzt'; $('#lmeta').textContent = ''; } return; }
  const a = art(d.ean);
  $('#lname').textContent = a ? (a.n || a.a || d.ean) : unknown(a) ? 'Unbekannter Barcode' : d.ean;
  $('#lmeta').innerHTML = (a || unknown(a) ? esc(d.ean) + ' · ' : '') + (a && a.a ? 'Art.-Nr. ' + esc(a.a) + ' · ' : '') + 'Lager ' + esc(d.area) +
    (a && a.s !== '' && a.s != null ? ' · Bestand ' + esc(fmt(a.s)) : '') + (unknown(a) ? ' <span class="warn">nicht im Artikelstamm</span>' : '');
  $('#lqty').classList.remove('hide');
  if (document.activeElement !== $('#lval')) $('#lval').value = d.qty;
  if (fl) { const box = $('#last'); box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash'); }
}
function editLast(v) {
  const d = lastId && counts.get(lastId); if (!d) return;
  undo.push({id: lastId, prev: d.qty, base: d});
  setQty(lastId, d, v); showLast();
}

/* ---------- live camera scanner ---------- */
// 1D barcodes only: searching for QR codes as well makes every frame much slower
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'];
let stream = null, track = null, detector = null, zx = null, zxHard = null, loopT = 0, torchOn = false;
let lastCode = '', lastSeen = 0;
const cv = document.createElement('canvas'), cx = cv.getContext('2d', {willReadFrequently: true});

async function camStart() {
  audio();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast('Kamera nur über https verfügbar'); return;
  }
  $('#camon').disabled = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1080}}});
  } catch (e) {
    $('#camon').disabled = false;
    toast(e && e.name === 'NotAllowedError' ? 'Kamera-Zugriff verweigert – in den Browser-Einstellungen erlauben' : 'Kamera nicht verfügbar');
    return;
  }
  const v = $('#video'); v.srcObject = stream;
  $('#cam').classList.remove('hide'); $('#camon').classList.add('hide'); $('#camon').disabled = false;
  try { await v.play(); } catch (e) {}
  track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  $('#torch').classList.toggle('hide', !caps.torch);
  try { if (caps.focusMode && caps.focusMode.includes('continuous')) await track.applyConstraints({advanced: [{focusMode: 'continuous'}]}); } catch (e) {}
  if (!detector && 'BarcodeDetector' in window) {
    try {
      const sup = await BarcodeDetector.getSupportedFormats();
      const f = FORMATS.filter(x => sup.includes(x));
      if (f.includes('ean_13')) detector = new BarcodeDetector({formats: f});
    } catch (e) {}
  }
  if (!detector && !zx && window.ZXing) {
    const Z = window.ZXing, hints = new Map();
    const B = Z.BarcodeFormat, fm = [B.EAN_13, B.EAN_8, B.UPC_A, B.UPC_E, B.CODE_128, B.CODE_39];
    // live frames: fast mode (a frame without a barcode costs ~30 ms instead of ~900 ms with TRY_HARDER)
    const h1 = new Map(); h1.set(Z.DecodeHintType.POSSIBLE_FORMATS, fm);
    zx = new Z.MultiFormatReader(); zx.setHints(h1);
    // a single tap may take longer and search harder
    const h2 = new Map(h1); h2.set(Z.DecodeHintType.TRY_HARDER, true);
    zxHard = new Z.MultiFormatReader(); zxHard.setHints(h2);
  }
  if (!detector && !zx) { toast('Barcode-Erkennung konnte nicht geladen werden'); camStop(); return; }
  camModeUI();
  try { $('#cam').scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}); } catch (e) {}
  loop();
}
function camStop() {
  clearTimeout(loopT); loopT = 0;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = track = null; torchOn = false;
  $('#cam').classList.add('hide'); $('#camon').classList.remove('hide');
}
// Read a barcode from exactly the part of the picture inside the aiming frame
// (the video is shown with object-fit: cover, so map screen pixels to video pixels).
async function grab(own) {
  const v = $('#video');
  if (!stream || v.readyState < 2 || !v.videoWidth) return null;
  const vr = v.getBoundingClientRect(), ar = $('#cam .aim').getBoundingClientRect();
  const s = Math.max(vr.width / v.videoWidth, vr.height / v.videoHeight);
  const ox = (vr.width - v.videoWidth * s) / 2, oy = (vr.height - v.videoHeight * s) / 2;
  let sx = (ar.left - vr.left - ox) / s, sy = (ar.top - vr.top - oy) / s, sw = ar.width / s, sh = ar.height / s;
  sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(v.videoWidth - sx, sw); sh = Math.min(v.videoHeight - sy, sh);
  if (sw < 10 || sh < 10) return null;
  const c = own ? document.createElement('canvas') : cv, g = own ? c.getContext('2d') : cx;
  const k = Math.min(1, (own ? 1000 : 720) / sw);
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  g.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
  try {
    if (detector) { const r = await detector.detect(c); return r.length ? r[0].rawValue : null; }
    const Z = window.ZXing;
    const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)));
    const rd = own ? zxHard : zx;
    try { return rd.decodeWithState(bmp).getText(); } catch (e) { return null; } finally { rd.reset(); }
  } catch (e) { return null; }
}
let tapCode = '', tapAt = 0;
const TAP_MSG = 'Barcode in den Rahmen halten, dann aufs Bild tippen', AUTO_MSG = 'Barcode in den Rahmen halten';
function camModeUI() {
  const tap = me.cam === 'tap';
  $('#cam').classList.toggle('tap', tap); $('#cam').classList.remove('ready');
  $('#cammsg').textContent = tap ? TAP_MSG : AUTO_MSG;
}
async function loop() {
  if (!stream) return;
  const code = busy ? null : await grab();
  const now = performance.now();
  if (me.cam === 'tap') {
    if (code) {
      if (code !== tapCode || !$('#cam').classList.contains('ready')) $('#cammsg').textContent = 'Antippen zum Erfassen: ' + code;
      tapCode = code; tapAt = now; $('#cam').classList.add('ready');
    } else if (now - tapAt > 500 && $('#cam').classList.contains('ready')) {
      $('#cam').classList.remove('ready'); $('#cammsg').textContent = TAP_MSG;
    }
  } else if (code) seen(code);
  if (stream) loopT = setTimeout(loop, 15);
}
async function camTap(e) {
  if (me.cam !== 'tap' || !stream || busy || e.target.closest('.tools')) return;
  let code = performance.now() - tapAt < 600 ? tapCode : null;
  if (!code) code = await grab(true);
  if (!code) { beep(false); $('#cammsg').textContent = 'Kein Barcode im Rahmen erkannt'; return; }
  const cam = $('#cam'); cam.classList.add('hit'); setTimeout(() => cam.classList.remove('hit'), 350);
  $('#cammsg').textContent = 'Erfasst: ' + code;
  scanned(code, true);
}
function seen(code) {
  const now = performance.now();
  // same barcode still in view: don't count again. Moving away and back counts again.
  if (code === lastCode && now - lastSeen < 600) { lastSeen = now; return; }
  lastCode = code; lastSeen = now;
  const cam = $('#cam'); cam.classList.add('hit'); setTimeout(() => cam.classList.remove('hit'), 350);
  $('#cammsg').textContent = 'Erkannt: ' + code;
  scanned(code, true);
}

/* ---------- rendering ---------- */
const rows = () => [...counts.entries()].map(([id, d]) => ({id, ...d}));
const label = (a, ean) => a ? (a.n || a.a || ean) : ean;
function renderRecent() {
  const area = norm($('#area').value) || 'Ohne Bereich';
  const r = rows().filter(d => d.area === area && d.dev === me.dev).sort((a, b) => b.ts - a.ts).slice(0, 12);
  $('#recent').innerHTML = r.length ? r.map(d => { const a = art(d.ean);
    return `<li><span>${esc(label(a, d.ean))}${unknown(a) ? ' <span class="chip">unbekannt</span>' : ''}${a || unknown(a) ? `<br><span class="st">${esc(d.ean)}</span>` : ''}</span><b class="big">${esc(fmt(d.qty))}</b></li>`; }).join('')
    : '<li class="st">Hier wurde noch nichts gezählt.</li>';
  const ar = [...new Set(rows().map(d => d.area))].sort();
  $('#areas').innerHTML = ar.map(a => `<option value="${esc(a)}">`).join('');
  const mine = rows().filter(d => d.dev === me.dev), devs = new Set(rows().map(d => d.dev)).size;
  $('#status').textContent = `${fmt(mine.reduce((t, d) => t + d.qty, 0))} Stück gezählt` + (devs > 1 ? ` · ${devs} Geräte zusammengeführt` : '');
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
  rT = setTimeout(() => { renderRecent(); const t = document.querySelector('section.on').id; if (t === 'liste') renderList(); if (t === 'auswertung') renderEval(); showLast(); }, 30);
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
const DETAIL_HEAD = ['Lagerort', 'EAN', 'Artikelnummer', 'Bezeichnung', 'Menge', 'Zähler', 'Zeit', 'Geräte-ID', 'Erstscan-ms'];
function exportDetail(onlyMine) {
  const out = [DETAIL_HEAD];
  rows().filter(d => !onlyMine || d.dev === me.dev).sort((a, b) => a.area.localeCompare(b.area) || a.ean.localeCompare(b.ean))
    .forEach(d => { const a = master.get(d.ean); out.push([d.area, d.ean, a ? a.a : '', a ? a.n : '', num(d.qty), d.who, new Date(d.ts).toLocaleString('de-DE'), d.dev, d.t0 || d.ts]); });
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
    try { await navigator.share({files: [file], title: name}); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  download(name, rs);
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
  let added = 0, devsIn = 0, skipped = 0;
  for (const f of files) {
    const all = parseCSV(await readText(f));
    const h = (all[0] || []).map(x => x.trim());
    const ci = k => h.indexOf(k);
    const [iA, iE, iQ, iW, iD, i0] = [ci('Lagerort'), ci('EAN'), ci('Menge'), ci('Zähler'), ci('Geräte-ID'), ci('Erstscan-ms')];
    if (iA < 0 || iE < 0 || iQ < 0 || iD < 0) { toast(`„${f.name}“ ist keine Zählungs-Datei dieser App`); continue; }
    const fileRows = all.slice(1).filter(r => norm(r[iD]) && norm(r[iE]));
    const devs = new Set(fileRows.map(r => norm(r[iD])));
    devs.delete(me.dev); // never overwrite this phone's own counts
    if (!devs.size) { skipped++; continue; }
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
    devsIn += devs.size;
  }
  saveCounts(); renderAll();
  toast(added ? `${fmt(added)} Zeilen von ${devsIn} Gerät(en) übernommen` : skipped ? 'Das ist die eigene Zählung dieses Handys' : 'Nichts übernommen');
}

/* ---------- events ---------- */
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.setAttribute('aria-selected', x === b));
  document.querySelectorAll('section').forEach(s => s.classList.toggle('on', s.id === b.dataset.t));
  if (b.dataset.t !== 'zaehlen') camStop();
  renderAll();
});
$('#scanform').onsubmit = e => { e.preventDefault(); scanned($('#scan').value); };
$('#area').value = me.area; $('#mode').value = me.mode; $('#who').value = me.who; $('#beepOn').value = me.beep;
$('#area').oninput = () => { me.area = $('#area').value; ls.set('inv.me', me); renderRecent(); };
$('#mode').onchange = () => { me.mode = $('#mode').value; ls.set('inv.me', me); };
$('#camMode').value = me.cam;
$('#camMode').onchange = () => { me.cam = $('#camMode').value; ls.set('inv.me', me); camModeUI(); };
$('#cam').addEventListener('click', camTap);
$('#who').oninput = () => { me.who = norm($('#who').value); ls.set('inv.me', me); };
$('#beepOn').onchange = () => { me.beep = $('#beepOn').value; ls.set('inv.me', me); };
for (const k of ['filiale', 'risiko', 'beleg']) { const el = $('#sm-' + k); el.value = me[k]; el.oninput = () => { me[k] = norm(el.value); ls.set('inv.me', me); }; }
$('#exSM').onclick = () => {
  if (!counts.size) { toast('Noch nichts gezählt'); return; }
  const r = exportShopMaster();
  const raw = r.out.map(x => x.join(';')).join('\n') + '\n';
  const blob = new Blob([raw], {type: 'text/csv'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'stocktaking.csv';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  me.beleg = String(r.last + 1); $('#sm-beleg').value = me.beleg; ls.set('inv.me', me);
  toast(r.n === 1 ? `Beleg ${r.first} exportiert` : `Belege ${r.first}–${r.last} exportiert`);
};
$('#camon').onclick = camStart;
$('#camoff').onclick = camStop;
$('#torch').onclick = async () => { if (!track) return; torchOn = !torchOn; try { await track.applyConstraints({advanced: [{torch: torchOn}]}); } catch (e) { toast('Licht nicht verfügbar'); } };
document.addEventListener('visibilitychange', () => { if (document.hidden) camStop(); });
$('#undo').onclick = () => { const u = undo.pop(); if (!u) { toast('Nichts zum Zurücknehmen'); return; } setQty(u.id, u.base, u.prev); lastId = u.id; showLast(true); toast('Zurückgenommen'); };
$('#plus').onclick = () => { const d = counts.get(lastId); editLast((d ? d.qty : 0) + 1); };
$('#minus').onclick = () => { const d = counts.get(lastId); editLast((d ? d.qty : 0) - 1); };
$('#lval').onchange = () => editLast($('#lval').value);
$('#lf').oninput = renderList; $('#lwho').onchange = renderList;
$('#ltab').addEventListener('change', e => { const id = e.target.dataset.id; if (!id) return; const d = counts.get(id); if (d) { e.target.blur(); setQty(id, d, e.target.value); } });
$('#ltab').addEventListener('click', async e => { const id = e.target.dataset.del; if (!id) return; const d = counts.get(id); if (d && await ask('Eintrag löschen?', `${d.ean} in ${d.area} (${d.qty} Stück)`)) setQty(id, d, 0); });
$('#lmore').addEventListener('click', e => { if (e.target.id === 'lm') { lLimit += 500; renderList(); } });
$('#amore').addEventListener('click', e => { if (e.target.id === 'am') { aLimit += 500; renderEval(); } });
$('#af').onchange = renderEval; $('#as').oninput = renderEval;
$('#exMine').onclick = () => share(`Inventur_${myName().replace(/[^\wäöüÄÖÜß-]+/g, '_')}_${stamp()}.csv`, exportDetail(true));
$('#exSum').onclick = () => download(`Inventur_Summe_${stamp()}.csv`, exportSum());
$('#exLoc').onclick = () => download(`Inventur_Lagerorte_${stamp()}.csv`, exportDetail(false));
$('#mergefile').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) await mergeFiles(fs); };
$('#mfile').onchange = e => { const f = e.target.files[0]; if (f) readMaster(f); };
['#cE', '#cA', '#cN', '#cS'].forEach(s => $(s).onchange = previewMap);
$('#mgo').onclick = applyMaster;
$('#reset').onclick = async () => {
  if (!await ask('Alle Zählungen löschen?', `${fmt(counts.size)} Einträge auf diesem Handy werden gelöscht. Das lässt sich nicht rückgängig machen.`)) return;
  counts.clear(); undo.length = 0; lastId = null; saveCounts(); renderAll();
  $('#lname').textContent = 'Noch nichts gescannt'; toast('Neue Inventur gestartet');
};
// Bluetooth/USB scanners type like a keyboard: send keys to the scan field
document.addEventListener('keydown', e => {
  if (!$('#zaehlen').classList.contains('on') || $('#dlg').open) return;
  const t = document.activeElement; if (t && /INPUT|SELECT|TEXTAREA/.test(t.tagName)) return;
  if (/^[0-9A-Za-z]$/.test(e.key)) $('#scan').focus();
});

/* ---------- boot ---------- */
{ const m = ls.get('inv.master', null); if (m) { master = new Map(m.rows.map(r => [String(r[0]), {a: r[1], n: r[2], s: r[3]}])); masterInfo = m.info; } }
renderMaster(); renderAll();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
