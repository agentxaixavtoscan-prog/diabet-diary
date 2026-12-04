'use strict';
/* ===== состояние ===== */
const LS = 'dd_v2';
const SEED = [
  ['гречневая каша', 18, ['гречка', 'гречки']],
  ['пшеничная каша', 13.5, ['пшеничка']],
  ['пшенная каша', 24, ['пшено', 'пшенка']],
  ['овсяная каша', 15, ['овсянка']],
  ['картофельное пюре', 18, ['пюре', 'картошка пюре']],
  ['варёный картофель', 17, ['варёная картошка', 'картошка варёная', 'отварная картошка', 'отварной картофель']],
  ['печёный картофель', 21, ['печёная картошка', 'картошка печёная', 'запечённая картошка', 'запечённый картофель']],
  ['банан', 22, []],
  ['яблоко', 10, []]
];
const DEF = () => ({
  settings: {
    url: '', token: '',
    ratio: { morning: null, day: null, evening: null, night: null },
    low: 4, high: 9, zones: { m: 6, d: 10, e: 18 }, delay: 120, anDays: 14, anMin: 5, dictSilence: 5, secret: ''
  },
  cloud: { url: 'https://gaftrgqfiqnhjkvsevki.supabase.co', key: 'sb_publishable_R2C_qLHDGz2seGjDZdr1zg_qbv9DaUd', email: '', session: null, since: 0, lastUid: '' },
  foods: [], meals: [], cur: null, mode: null, extra: null, tab: 'meal', q: '', day: '',
  dirty: {}, tomb: [], seeded: false, su: 0
});
function mergeDef(d, s) {
  if (!s || typeof s !== 'object') return d;
  for (const k of Object.keys(d)) {
    if (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) d[k] = mergeDef(d[k], s[k]);
    else if (s[k] !== undefined) d[k] = s[k];
  }
  return d;
}
let S = load();
function load() {
  const d = DEF();
  try {
    const s = JSON.parse(localStorage.getItem(LS));
    if (s) {
      d.settings = mergeDef(d.settings, s.settings);
      const project = { url: d.cloud.url, key: d.cloud.key };
      d.cloud = mergeDef(d.cloud, s.cloud);
      if (!d.cloud.url || (d.cloud.url === project.url && !d.cloud.key)) Object.assign(d.cloud, project);
      ['foods', 'meals', 'cur', 'mode', 'extra', 'tab', 'q', 'day', 'dirty', 'tomb', 'seeded', 'su'].forEach(k => { if (s[k] !== undefined) d[k] = s[k]; });
    }
  } catch (e) {}
  return d;
}
const SIG = {};
const sigOf = o => { const c = Object.assign({}, o); delete c.u; return JSON.stringify(c); };
function initSig() {
  Object.keys(SIG).forEach(k => delete SIG[k]);
  S.meals.forEach(m => SIG['meal:' + m.id] = sigOf(m));
  S.foods.forEach(f => SIG['food:' + f.id] = sigOf(f));
  SIG['settings:main'] = JSON.stringify(S.settings);
}
let pushTimer = null;
function save() {
  const now = Date.now(), seen = {};
  const mark = k => { S.dirty[k] = (S.dirty[k] || 0) + 1; };
  for (const m of S.meals) { const k = 'meal:' + m.id; seen[k] = 1; const s = sigOf(m); if (SIG[k] !== s) { SIG[k] = s; m.u = now; mark(k); } }
  for (const f of S.foods) { const k = 'food:' + f.id; seen[k] = 1; const s = sigOf(f); if (SIG[k] !== s) { SIG[k] = s; f.u = now; mark(k); } }
  const ss = JSON.stringify(S.settings);
  if (SIG['settings:main'] !== ss) { SIG['settings:main'] = ss; S.su = now; mark('settings:main'); }
  for (const k of Object.keys(SIG)) if (k !== 'settings:main' && !seen[k]) { delete SIG[k]; S.tomb.push({ k, u: now }); mark(k); }
  if (S.tomb.length) S.tomb = S.tomb.filter(t => !seen[t.k]);
  try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {}
  if (cloudOn() && Object.keys(S.dirty).length) { clearTimeout(pushTimer); pushTimer = setTimeout(() => push().catch(() => {}), 2500); }
}

/* ===== утилиты ===== */
const $ = s => document.querySelector(s);
const r1 = x => Math.round((x + 1e-9) * 10) / 10;
const fmt = x => (x == null || isNaN(x)) ? '—' : r1(x).toFixed(1).replace('.', ',');
const fmtg = x => (x == null || isNaN(x)) ? '—' : String(r1(x)).replace('.', ',');
const unitsText = n => n == null ? '—' : String(Math.round(n * 1000) / 1000).replace('.', ',');
const fmtc = x => (x == null || isNaN(x)) ? '' : r1(x).toFixed(1).replace('.', ',');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = n => String(n).padStart(2, '0');
const dstr = ts => { const d = new Date(ts); return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear(); };
const tstr = ts => { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const dkey = ts => { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const dtLocal = ts => dkey(ts) + 'T' + tstr(ts);
const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
const ZN = { morning: 'утро', day: 'день', evening: 'вечер', night: 'ночь' };
const ZORDER = ['morning', 'day', 'evening', 'night'];
function zoneOf(ts) { const h = new Date(ts).getHours(), z = S.settings.zones; return h >= z.e ? 'evening' : h >= z.d ? 'day' : h >= z.m ? 'morning' : 'night'; }
const ARR = { Flat: '→', FortyFiveUp: '↗', SingleUp: '↑', DoubleUp: '⇈', FortyFiveDown: '↘', SingleDown: '↓', DoubleDown: '⇊' };
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

/* ===== разбор речи ===== */
const ONES = { ноль:0,один:1,одна:1,одну:1,два:2,две:2,три:3,четыре:4,пять:5,шесть:6,семь:7,восемь:8,девять:9,десять:10,одиннадцать:11,двенадцать:12,тринадцать:13,четырнадцать:14,пятнадцать:15,шестнадцать:16,семнадцать:17,восемнадцать:18,девятнадцать:19,двадцать:20,тридцать:30,сорок:40,пятьдесят:50,шестьдесят:60,семьдесят:70,восемьдесят:80,девяносто:90,сто:100,двести:200,триста:300,четыреста:400,пятьсот:500,шестьсот:600,семьсот:700,восемьсот:800,девятьсот:900 };
const ORD = { первый:1,первое:1,первая:1,второй:2,второе:2,вторая:2,третий:3,третье:3,третья:3,четвертый:4,четвертое:4,четвертая:4,пятый:5,пятое:5,пятая:5 };
function wordsToDigits(t) {
  const out = []; let acc = null;
  for (const w of t.split(' ')) {
    if (Object.prototype.hasOwnProperty.call(ONES, w)) acc = (acc || 0) + ONES[w];
    else { if (acc !== null) { out.push(String(acc)); acc = null; } out.push(w); }
  }
  if (acc !== null) out.push(String(acc));
  return out.join(' ');
}
function norm(t) {
  t = String(t).toLowerCase().replace(/ё/g, 'е').replace(/полторы/g, '1.5')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/(\d)([а-я%])/g, '$1 $2').replace(/([а-я])(\d)/g, '$1 $2')
    .replace(/[^a-zа-я0-9.%]+/g, ' ')
    .replace(/(^|\s)\.+/g, ' ').replace(/\.+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return wordsToDigits(t);
}
const UNIT = /^(?:г|гр|грамм|грамма|граммов|грам|граммы)$/;
const STOP = new Set(['съел','съела','съели','ел','ела','кушал','кушала','поел','поела','добавь','добавить','запиши','записать','внеси','еще','ребенок','рома','порция','порцию','на','с','со','из','было','положи','плюс','и','потом','затем','прием','пищи','дневник','диабетика','диабетик','в','во','также']);
function wmatch(a, b) {
  const sa = a.slice(0, Math.max(3, a.length - 3)), sb = b.slice(0, Math.max(3, b.length - 3));
  return a.startsWith(sb) || b.startsWith(sa);
}
function firstNum(t) { const m = String(t).match(/\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : null; }
const slug = n => norm(n).replace(/ /g, '_');
const foodNames = f => [f.name].concat(f.alias || []);
function findFoods(name) {
  const n = norm(name);
  const ex = S.foods.filter(f => foodNames(f).some(x => norm(x) === n));
  if (ex.length) return ex;
  const q = n.split(' ').filter(Boolean);
  if (!q.length) return [];
  const c = S.foods.filter(f => foodNames(f).some(x => { const w = norm(x).split(' '); return q.every(a => w.some(b => wmatch(a, b))); }));
  c.sort((a, b) => a.name.length - b.name.length);
  return c;
}
function parseSeg(raw) {
  const tok = norm(raw).split(' ').filter(Boolean);
  let grams = null, carbs = null; const name = [];
  for (let i = 0; i < tok.length; i++) {
    const w = tok[i];
    if (/^\d+(\.\d+)?$/.test(w)) {
      const n = parseFloat(w), nx = tok[i + 1] || '';
      if (UNIT.test(nx)) { grams = n; i++; }
      else if (/^(?:углевод[а-я]*|уг)$/.test(nx)) { carbs = n; i++; }
      else if (grams == null) grams = n;
    } else if (!STOP.has(w) && !UNIT.test(w) && w !== '%') name.push(w);
  }
  return { name: name.join(' '), grams, carbs };
}
function splitSegs(raw) {
  return String(raw).split(/\n|(?<!\d),|,(?!\d)|;|\s+и\s+|\s+потом\s+|\s+плюс\s+|\s+затем\s+/i).map(s => s.trim()).filter(Boolean).map(parseSeg).filter(s => s.name || s.grams != null);
}
function parseAmount(t) {
  let g = null, p = null; const tok = t.split(' ');
  for (let i = 0; i < tok.length; i++) {
    if (/^\d+(\.\d+)?$/.test(tok[i])) {
      const n = parseFloat(tok[i]), nx = tok[i + 1] || '';
      if (nx === '%' || /^процент/.test(nx)) p = n;
      else if (UNIT.test(nx)) g = n;
      else if (g == null && p == null) g = n;
    }
  }
  if (p == null && g == null) {
    if (/половин|(^| )пол( |$)/.test(t)) p = 50;
    else if (/треть/.test(t)) p = 100 / 3;
    else if (/четверт/.test(t)) p = 25;
    else if (/(^| )все( |$)|целиком|полностью|совсем/.test(t)) p = 100;
  }
  return { g, p };
}
function resolveSegs(segs) {
  const items = [], errs = [];
  for (const s of segs) {
    if (!s.name || s.grams == null) { errs.push('Не понял «' + (s.name || '?') + '»' + (s.grams == null ? ': нет веса' : '')); continue; }
    const c = findFoods(s.name);
    if (s.carbs != null && s.grams > 0) { items.push({ name: c.length === 1 ? c[0].name : s.name, grams: s.grams, c100: s.carbs * 100 / s.grams }); continue; }
    if (c.length === 1) items.push({ name: c[0].name, grams: s.grams, c100: c[0].c100 });
    else if (!c.length) errs.push('Нет в таблице: «' + s.name + '»');
    else errs.push('Уточни «' + s.name + '»: ' + c.map(x => x.name).join(' / '));
  }
  return { items, errs };
}

/* ===== расчёты ===== */
const itemPlan = i => r1(i.grams * i.c100 / 100);
const itemEaten = i => r1(Math.max(0, i.grams - (i.left || 0)) * i.c100 / 100);
const evCarbs = e => r1(e.items.reduce((a, i) => a + itemEaten(i), 0));
const ratioOf = m => m.ratio > 0 ? m.ratio : (S.settings.ratio[m.zone] > 0 ? S.settings.ratio[m.zone] : null);
function totals(m) {
  const ra = ratioOf(m);
  const plan = r1(m.items.reduce((a, i) => a + itemPlan(i), 0));
  const eat = r1(m.items.reduce((a, i) => a + itemEaten(i), 0));
  const exC = r1(m.extras.filter(e => e.kind === 'food').reduce((a, e) => a + evCarbs(e), 0));
  const exI = m.extras.filter(e => e.kind === 'insulin').reduce((a, e) => a + e.units, 0);
  return { plan, eat, dosePlan: ra ? r1(plan / ra) : null, doseEat: ra ? r1(eat / ra) : null, exC, exI, total: r1(eat + exC) };
}
const lastMeal = () => { const a = S.meals.slice().sort((x, y) => y.ts - x.ts); return a.find(m => m.items.length) || a[0] || null; };
const curMeal = () => S.meals.find(m => m.id === S.cur) || null;
const targetMeal = () => (S.mode === 'meal' && curMeal()) || lastMeal();
function mkMeal(ts) {
  const z = zoneOf(ts);
  const m = { id: ts, ts, zone: z, ratio: S.settings.ratio[z], items: [], extras: [], given: null, givenTs: null, bg0: null, bg2: null };
  while (S.meals.some(x => x.id === m.id)) m.id++;
  S.meals.push(m); return m;
}
function removeEmpty() {
  S.meals = S.meals.filter(m => m.items.length || m.extras.some(e => e.kind === 'insulin' || (e.items && e.items.length)) || m.given != null);
  S.meals.forEach(m => { m.extras = m.extras.filter(e => e.kind === 'insulin' || (e.items && e.items.length)); });
}
function mealHas(m, words) {
  const names = m.items.map(i => i.name).concat(...m.extras.filter(e => e.items).map(e => e.items.map(i => i.name)));
  return names.some(n => { const w = norm(n).split(' '); return words.every(a => w.some(b => wmatch(a, b))); });
}

/* ===== статистика суток ===== */
function dayData(key) {
  const rows = []; let carbs = 0, insRec = 0, insPlanOnly = 0, exIns = 0;
  const zones = {}; ZORDER.forEach(z => zones[z] = { carbs: 0, ins: 0 });
  for (const m of S.meals) {
    const T = totals(m);
    if (!m.injectionOnly && dkey(m.ts) === key) {
      const ins = m.given != null ? m.given : null;
      rows.push({ ts: m.ts, type: 'meal', m, T, ins });
      carbs += T.eat; zones[m.zone].carbs += T.eat;
      if (m.given != null) { insRec += m.given; zones[m.zone].ins += m.given; } else { insPlanOnly += (T.doseEat || 0); }
    }
    for (const e of m.extras) {
      if (dkey(e.ts) !== key) continue;
      const z = zoneOf(e.ts);
      if (e.kind === 'food' && e.items.length) { const c = evCarbs(e); rows.push({ ts: e.ts, type: 'xfood', m, e, c }); carbs += c; zones[z].carbs += c; }
      if (e.kind === 'insulin') { rows.push({ ts: e.ts, type: 'xins', m, e }); exIns += e.units; zones[z].ins += e.units; }
    }
  }
  rows.sort((a, b) => a.ts - b.ts);
  const bgs = [];
  rows.filter(r => r.type === 'meal').forEach(r => { if (r.m.bg0 && r.m.bg0.v != null) bgs.push(r.m.bg0.v); if (r.m.bg2 && r.m.bg2.v != null) bgs.push(r.m.bg2.v); });
  return { rows, carbs: r1(carbs), insRec, insPlanOnly: r1(insPlanOnly), exIns, zones, avgBg: avg(bgs), n: rows.filter(r => r.type === 'meal').length };
}
function allDays() { const s = new Set(); S.meals.forEach(m => { if (!m.injectionOnly) s.add(dkey(m.ts)); m.extras.forEach(e => s.add(dkey(e.ts))); }); return Array.from(s).sort().reverse(); }

/* ===== анализ по частям суток ===== */
function analyze(zone) {
  const st = S.settings, since = Date.now() - st.anDays * 864e5, cur = st.ratio[zone];
  const all = S.meals.filter(m => m.zone === zone && m.ts >= since && m.items.length);
  const ms = all.filter(m => m.bg2 && m.bg2.v != null && !m.extras.length);
  const n = ms.length, lo = ms.filter(m => m.bg2.v < st.low).length, hi = ms.filter(m => m.bg2.v > st.high).length, ok = n - lo - hi;
  const eff = m => { const T = totals(m); const dose = m.given != null ? m.given : T.dosePlan; return dose > 0 ? T.eat / dose : null; };
  const okEff = ms.filter(m => m.bg2.v >= st.low && m.bg2.v <= st.high).map(eff).filter(x => x != null).sort((a, b) => a - b);
  const med = okEff.length >= 3 ? okEff[Math.floor(okEff.length / 2)] : null;
  const deltas = ms.filter(m => m.bg0 && m.bg0.v != null).map(m => m.bg2.v - m.bg0.v);
  const res = { zone, cur, n, total: all.length, lo, hi, ok, med, avgDelta: avg(deltas), sug: null, text: '' };
  if (!(cur > 0)) { res.text = 'Не задан коэффициент для этой части суток (⚙ Настройки).'; return res; }
  if (n < st.anMin) { res.text = 'Мало данных: приёмов с сахаром через 2 ч — ' + n + ' из нужных ' + st.anMin + ' (за ' + st.anDays + ' дн.). Приёмы с доп. едой/инсулином не учитываются.'; return res; }
  let t = null;
  if (lo / n >= 0.25 && lo > hi) { t = cur * 1.1; res.text = 'Часто ниже цели через 2 ч (' + lo + ' из ' + n + '): инсулина, возможно, многовато. '; }
  else if (hi / n >= 0.5 && lo === 0) { t = cur * 0.9; res.text = 'Часто выше цели через 2 ч (' + hi + ' из ' + n + '): инсулина, возможно, маловато. '; }
  else res.text = 'Сахар через 2 ч в целевом диапазоне в ' + ok + ' из ' + n + ' приёмов. Менять нечего. ';
  if (t != null) { res.sug = Math.round(t * 2) / 2; res.text += 'Осторожное предложение: ' + fmtg(res.sug) + ' г на 1 ед (сейчас ' + fmtg(cur) + ').'; }
  return res;
}
function lastCompletedZone() {
  const now = new Date(), h = now.getHours(), z = S.settings.zones;
  if (h >= z.e) return 'day'; if (h >= z.d) return 'morning'; if (h >= z.m) return 'night'; return 'evening';
}

/* ===== сеть ===== */
const rol = (n, s) => (n << s) | (n >>> (32 - s));
function sha1hex(str) {
  const msg = unescape(encodeURIComponent(str)), words = [];
  for (let i = 0; i < msg.length; i++) words[i >> 2] |= msg.charCodeAt(i) << (24 - (i % 4) * 8);
  const l = msg.length * 8; words[l >> 5] |= 0x80 << (24 - l % 32); words[(((l + 64) >> 9) << 4) + 15] = l;
  const w = new Array(80); let a = 1732584193, b = -271733879, c = -1732584194, d = 271733878, e = -1009589776;
  for (let i = 0; i < words.length; i += 16) {
    const oa = a, ob = b, oc = c, od = d, oe = e;
    for (let j = 0; j < 80; j++) {
      w[j] = j < 16 ? (words[i + j] | 0) : rol(w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16], 1);
      const f = j < 20 ? (b & c) | (~b & d) : j < 40 ? b ^ c ^ d : j < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = j < 20 ? 1518500249 : j < 40 ? 1859775393 : j < 60 ? -1894007588 : -899497514;
      const t = (rol(a, 5) + f + e + k + w[j]) | 0; e = d; d = c; c = rol(b, 30); b = a; a = t;
    }
    a = (a + oa) | 0; b = (b + ob) | 0; c = (c + oc) | 0; d = (d + od) | 0; e = (e + oe) | 0;
  }
  return [a, b, c, d, e].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
const pend = {};
window.onHttp = (id, ok, res) => { const p = pend[id]; delete pend[id]; if (p) ok ? p.res(res) : p.rej(new Error(res)); };
function req(method, url, headers, body) {
  if (window.Android && Android.httpReq) {
    return new Promise((res, rej) => {
      const id = String(Math.random()); pend[id] = { res, rej };
      Android.httpReq(id, method, url, JSON.stringify(headers || {}), body || '');
      setTimeout(() => { if (pend[id]) { delete pend[id]; rej(new Error('timeout')); } }, 25000);
    }).then(s => JSON.parse(s));
  }
  return fetch(url, { method, headers, body: body || undefined }).then(async r => ({ status: r.status, body: await r.text() }));
}
function nsUrl(path) {
  const s = S.settings;
  return s.url.replace(/\/+$/, '') + path + (path.includes('?') ? '&' : '?') + (s.token ? 'token=' + encodeURIComponent(s.token) : '');
}
async function nsGet(path) { if (!S.settings.url) throw new Error('не задан адрес Nightscout'); const r = await req('GET', nsUrl(path), S.settings.secret ? { 'api-secret': sha1hex(S.settings.secret) } : {}); if (r.status >= 300) throw new Error('NS ' + r.status); return JSON.parse(r.body); }
const conv = e => ({ v: r1(e.sgv / 18.018), ts: e.date, dir: e.direction || '' });
async function nsLatest() { const r = await nsGet('/api/v1/entries/sgv.json?count=1'); return r && r[0] ? conv(r[0]) : null; }
async function nsAt(ts) {
  const a = ts - 20 * 60000, b = ts + 20 * 60000;
  const r = await nsGet('/api/v1/entries/sgv.json?find[date][$gte]=' + a + '&find[date][$lte]=' + b + '&count=40');
  if (!r || !r.length) return null;
  r.sort((x, y) => Math.abs(x.date - ts) - Math.abs(y.date - ts));
  return conv(r[0]);
}
async function fillBg(m, live) {
  try { const e = live ? await nsLatest() : await nsAt(m.ts); if (e) m.bg0 = e; } catch (x) {}
  const due = m.ts + S.settings.delay * 60000;
  if (due <= Date.now()) { try { const e = await nsAt(due); if (e) m.bg2 = e; } catch (x) {} }
  save();
}
const bgTxt = b => (b && b.v != null) ? fmt(b.v) + (ARR[b.dir] ? ' ' + ARR[b.dir] : '') + ' (' + tstr(b.ts) + ')' : '—';
function bgState(v) { const s = S.settings; return v < s.low ? 'ниже цели' : v > s.high ? 'выше цели' : 'в цели'; }
function bgCls(v) { const s = S.settings; return v < s.low ? 'lo' : v > s.high ? 'hi' : 'ok'; }
const TRY = {};
async function check2h() {
  if (!S.settings.url) return;
  const now = Date.now(), delay = S.settings.delay * 60000;
  for (const m of S.meals) {
    const due = m.ts + delay;
    if (m.injectionOnly || m.bg2 || now < due || now > m.ts + 72 * 3600000) continue;
    if (TRY[m.id] && now - TRY[m.id] < 5 * 60000) continue;
    TRY[m.id] = now;
    try {
      const e = await nsAt(due);
      if (e) {
        m.bg2 = e; save(); render();
        if (now - due < 20 * 60000) say('Прошло ' + S.settings.delay / 60 + ' ч после приёма. Сахар ' + fmt(e.v) + ', ' + bgState(e.v) + '.');
      } else if (now > due + 40 * 60000) { m.bg2 = { v: null, ts: null, dir: '' }; save(); render(); }
    } catch (e) {}
  }
}

/* ===== облако (Supabase) ===== */
let CLOUDMSG = '', PUSHING = false;
const cloudOn = () => !!(S.cloud.url && S.cloud.key && S.cloud.session);
const cbase = () => S.cloud.url.replace(/\/+$/, '');
async function authCall(path, body) {
  const c = S.cloud;
  const r = await req('POST', cbase() + path, { apikey: c.key, 'Content-Type': 'application/json' }, JSON.stringify(body));
  let j = {}; try { j = r.body ? JSON.parse(r.body) : {}; } catch (e) {}
  if (r.status >= 300) throw new Error(j.error_description || j.msg || j.message || ('HTTP ' + r.status));
  return j;
}
function setSession(j) {
  if (!j.access_token) return false;
  S.cloud.session = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, uid: j.user && j.user.id };
  return true;
}
async function refreshSession() {
  const j = await authCall('/auth/v1/token?grant_type=refresh_token', { refresh_token: S.cloud.session.refresh });
  setSession(j); save();
}
async function cloudReq(method, path, body, extra) {
  const c = S.cloud;
  if (!c.session) throw new Error('не выполнен вход');
  if (c.session.exp - Date.now() < 60000) await refreshSession();
  const h = Object.assign({ apikey: c.key, Authorization: 'Bearer ' + c.session.access, 'Content-Type': 'application/json' }, extra || {});
  let r = await req(method, cbase() + path, h, body ? JSON.stringify(body) : '');
  if (r.status === 401) { await refreshSession(); h.Authorization = 'Bearer ' + c.session.access; r = await req(method, cbase() + path, h, body ? JSON.stringify(body) : ''); }
  if (r.status >= 300) throw new Error('HTTP ' + r.status + ' ' + String(r.body).slice(0, 150));
  return r.body ? JSON.parse(r.body) : null;
}
async function afterLogin(email) {
  const c = S.cloud;
  c.email = email;
  if (c.lastUid && c.lastUid !== c.session.uid) { S.settings = DEF().settings; S.su = 0; S.extra = null; S.meals = []; S.foods = []; S.dirty = {}; S.tomb = []; S.cur = null; S.mode = null; S.seeded = true; c.since = 0; initSig(); }
  else { c.since = 0; Object.keys(SIG).forEach(k => { S.dirty[k] = (S.dirty[k] || 0) + 1; }); }
  c.lastUid = c.session.uid;
  save();
  await syncNow();
}
async function otpSend(email) {
  if (!S.cloud.url || !S.cloud.key) throw new Error('не задан адрес Supabase');
  await authCall('/auth/v1/otp', { email, create_user: true });
}
async function otpVerify(email, code) {
  let payload;
  if (/^\d{4,10}$/.test(code)) payload = { type: 'email', email, token: code };
  else {
    let url;
    try { url = new URL(code); } catch (e) { throw Error('Введи код или вставь ссылку из письма Supabase.'); }
    const token = url.searchParams.get('token'), type = url.searchParams.get('type');
    if (url.origin !== new URL(cbase()).origin || url.pathname !== '/auth/v1/verify' || !token || !['email', 'magiclink', 'signup'].includes(type)) throw Error('Нужна исходная ссылка из письма для этого дневника.');
    payload = { type, token_hash: token };
  }
  const j = await authCall('/auth/v1/verify', payload);
  if (!j.user || String(j.user.email).toLowerCase() !== email.toLowerCase()) throw Error('Письмо относится к другому адресу.');
  if (!setSession(j)) throw new Error('Не удалось войти по коду');
  await afterLogin(email);
}
function cloudLogout() { S.cloud.session = null; save(); CLOUDMSG = 'Вышел. Данные на телефоне остались.'; }
function applyRemote(x) {
  const k = x.kind + ':' + x.id;
  if (x.kind === 'settings') {
    if (x.updated_at > (S.su || 0)) { S.settings = mergeDef(DEF().settings, x.data); S.su = x.updated_at; SIG['settings:main'] = JSON.stringify(S.settings); delete S.dirty[k]; }
    return;
  }
  const arr = x.kind === 'meal' ? S.meals : x.kind === 'food' ? S.foods : null;
  if (!arr) return;
  const i = arr.findIndex(o => String(o.id) === String(x.id)), loc = i >= 0 ? arr[i] : null;
  if (loc && (loc.u || 0) >= x.updated_at) return;
  if (x.deleted) { if (i >= 0) arr.splice(i, 1); delete SIG[k]; delete S.dirty[k]; S.tomb = S.tomb.filter(t => t.k !== k); return; }
  const o = Object.assign({}, x.data, { u: x.updated_at });
  if (i >= 0) arr[i] = o; else arr.push(o);
  SIG[k] = sigOf(o); delete S.dirty[k]; S.tomb = S.tomb.filter(t => t.k !== k);
}
async function pull() {
  for (let guard = 0; guard < 20; guard++) {
    const since = S.cloud.since;
    const r = await cloudReq('GET', '/rest/v1/records?select=kind,id,data,updated_at,deleted&updated_at=gte.' + since + '&order=updated_at.asc&limit=1000');
    let max = since;
    for (const x of r || []) { max = Math.max(max, x.updated_at); applyRemote(x); }
    S.cloud.since = max;
    if (!r || r.length < 1000 || max === since) break;
  }
  save();
}
async function push() {
  if (!cloudOn() || PUSHING) return;
  const snap = Object.assign({}, S.dirty), keys = Object.keys(snap);
  if (!keys.length) return;
  PUSHING = true;
  try {
    const rows = keys.map(k => {
      const kind = k.split(':')[0], id = k.slice(kind.length + 1);
      const t = S.tomb.find(x => x.k === k);
      if (t) return { kind, id, data: null, updated_at: t.u, deleted: true };
      if (kind === 'settings') return { kind, id: 'main', data: S.settings, updated_at: S.su || Date.now(), deleted: false };
      const o = (kind === 'meal' ? S.meals : S.foods).find(x => String(x.id) === id);
      if (!o) return null;
      const d = Object.assign({}, o); delete d.u;
      return { kind, id, data: d, updated_at: o.u || Date.now(), deleted: false };
    }).filter(Boolean);
    for (let i = 0; i < rows.length; i += 200) await cloudReq('POST', '/rest/v1/records?on_conflict=user_id,kind,id', rows.slice(i, i + 200), { Prefer: 'resolution=merge-duplicates,return=minimal' });
    keys.forEach(k => { if (S.dirty[k] === snap[k]) delete S.dirty[k]; });
    S.tomb = S.tomb.filter(t => S.dirty[t.k]);
    try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {}
  } finally { PUSHING = false; }
}
async function syncNow() {
  if (!cloudOn()) return;
  try { await pull(); await push(); CLOUDMSG = 'Синхронизировано ' + tstr(Date.now()); }
  catch (e) { CLOUDMSG = 'Ошибка синхронизации: ' + e.message; }
  if (typeof render === 'function') render();
}

/* ===== голос / вывод ===== */
let LAST = '', listening = false, ttsAfter = false, P = null, QUIET = false, DICT = null, dictTimer = null;
function say(text, ask, spoken) {
  LAST = text; $('#say').textContent = text; $('#say').scrollTop = 0;
  render();
  if (!QUIET) speak((spoken || text).replace(/[—→↗↑⇈↘↓⇊]/g, ' ').replace(/\s+/g, ' '), !!ask);
}
function speak(t, after) {
  ttsAfter = !!after;
  if (window.Android && Android.speak) Android.speak(t);
  else if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
    const u = new SpeechSynthesisUtterance(t); u.lang = 'ru-RU'; u.onend = () => window.onTtsDone();
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } else window.onTtsDone();
}
window.onTtsDone = () => { if (ttsAfter) { ttsAfter = false; setTimeout(startMic, 300); } };
const CMD_RE = /(?:не доел|недоел|не съел|несъел|оставил|подкол|укол|ввел|инсулин|единиц|(?:^| )ед(?: |$)|углевод[а-я]*\s+на\s+100|^(?:найди|найти|поиск|искать|покажи|история)|сахар|предыдущ|прошл|^(?:все|готово|хватит|конец|отмена))/;
const micState = () => $('#mic').classList.toggle('on', !!DICT || listening);
function nativeListen() {
  if (!DICT) return;
  if (window.Android && Android.startListening) Android.startListening();
  else if (window.webkitSpeechRecognition) {
    const r = new webkitSpeechRecognition(); r.lang = 'ru-RU'; r.interimResults = true;
    r.onstart = () => window.onSpeechState('listening'); r.onend = () => window.onSpeechState('idle');
    r.onresult = e => { const x = e.results[e.results.length - 1]; window.onSpeech(x[0].transcript, x.isFinal); };
    r.start();
  } else { DICT = null; micState(); $('#say').textContent = 'Распознавание речи недоступно. Пиши команду текстом.'; }
}
function startMic() {
  if (DICT) return;
  DICT = { buf: [], part: '', fails: 0 }; micState();
  $('#say').textContent = 'Слушаю… Диктуй весь список. Закончишь — скажи «всё» или нажми микрофон.';
  nativeListen();
}
function micPress() { if (DICT) finishDict(); else startMic(); }
function armTimer() { clearTimeout(dictTimer); dictTimer = setTimeout(finishDict, (S.settings.dictSilence || 5) * 1000); }
function showDict() { if (DICT) $('#say').textContent = '🎤 ' + DICT.buf.concat(DICT.part ? [DICT.part] : []).join(', '); }
function groupSegs(segs) {
  const out = [];
  for (const s of segs) {
    const cmd = CMD_RE.test(norm(s));
    if (!cmd && out.length && !out[out.length - 1].cmd) out[out.length - 1].t += ' и ' + s; else out.push({ t: s, cmd });
  }
  return out.map(o => o.t);
}
async function runGroups(groups) {
  for (let i = 0; i < groups.length; i++) {
    QUIET = i < groups.length - 1;
    await handle(groups[i]);
    if (P && i < groups.length - 1) { QUIET = false; say(LAST + '\nНе обработано: ' + groups.slice(i + 1).join(' | '), true); break; }
  }
  QUIET = false;
}
function finishDict() {
  clearTimeout(dictTimer);
  if (!DICT) return;
  const segs = DICT.buf.slice();
  if (DICT.part && segs[segs.length - 1] !== DICT.part) segs.push(DICT.part);
  DICT = null; listening = false; micState();
  if (window.Android && Android.cancelListening) Android.cancelListening();
  if (!segs.length) { $('#say').textContent = 'Ничего не услышал.'; return; }
  runGroups(groupSegs(segs));
}
window.onSpeechState = s => { listening = s === 'listening'; micState(); };
window.onSpeech = (t, fin) => {
  if (!DICT) return;
  if (!fin) { clearTimeout(dictTimer); DICT.part = t; showDict(); return; }
  DICT.part = ''; DICT.fails = 0;
  const n = norm(t), stopRe = /(?:^|\s)(?:все|готово|хватит|конец)$/;
  if (stopRe.test(n)) {
    const rest = t.replace(/(?:^|\s)(?:вс[её]|готово|хватит|конец)[.!?\s]*$/i, '').trim();
    if (rest || DICT.buf.length) { if (rest) DICT.buf.push(rest); showDict(); finishDict(); return; }
  }
  DICT.buf.push(t); showDict();
  const last = norm(DICT.buf[DICT.buf.length - 1]), all = norm(DICT.buf.join(' '));
  const open = (S.mode === 'meal' && curMeal()) || (S.mode === 'extra' && S.extra);
  const trig = /приема? пищи|дневник диабетик/.test(all);
  const keep = !P && (trig || (open && !CMD_RE.test(last)));
  if (!keep) { finishDict(); return; }
  armTimer(); setTimeout(nativeListen, 150);
};
window.onSpeechError = m => {
  listening = false;
  const retry = /Не расслышал|\(8\)/.test(m);
  if (!DICT) { micState(); if (!retry) $('#say').textContent = m; return; }
  if (retry) {
    if (!DICT.buf.length && ++DICT.fails >= 2) { DICT = null; clearTimeout(dictTimer); micState(); $('#say').textContent = m; return; }
    setTimeout(nativeListen, 150); return;
  }
  $('#say').textContent = m;
  if (DICT.buf.length) finishDict(); else { DICT = null; clearTimeout(dictTimer); micState(); }
};
