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
    low: 4, high: 9, zones: { m: 6, d: 10, e: 18 }, delay: 120, anDays: 14, anMin: 5, dictSilence: 5, voiceEngine: 'auto', secret: '', alerts: { low: '', high: '', rapid: false }
  },
  foods: [], meals: [], cur: null, mode: null, extra: null, tab: 'meal', q: '', day: '',
  seeded: false
});
function mergeDef(d, s) {
  if (!s || typeof s !== 'object') return d;
  for (const k of Object.keys(d)) {
    if (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) d[k] = mergeDef(d[k], s[k]);
    else if (s[k] !== undefined) d[k] = s[k];
  }
  return d;
}
const nativeDiary = window.Android && Android.readDiary;
function writeDiary(state) {
  const json = JSON.stringify(state);
  if (nativeDiary) {
    if (!Android.writeDiary(json)) throw Error('Не удалось сохранить дневник. Проверь свободное место на телефоне.');
  } else localStorage.setItem(LS, json);
}
function load() {
  const local = nativeDiary ? Android.readDiary() : '';
  if (local === null) throw Error('Не удалось прочитать файл дневника.');
  const raw = local || localStorage.getItem(LS);
  if (!raw) return DEF();
  const old = JSON.parse(raw), state = DEF();
  state.settings = mergeDef(state.settings, old.settings);
  for (const k of Object.keys(state)) if (k !== 'settings' && Object.prototype.hasOwnProperty.call(old, k)) state[k] = old[k];
  if (nativeDiary && !local) {
    writeDiary(state);
    localStorage.removeItem(LS);
  }
  return state;
}
let S = load();
function save() {
  try { writeDiary(S); }
  catch (err) { alert('Ошибка сохранения. ' + err.message); throw err; }
}

/* ===== утилиты ===== */
const $ = s => document.querySelector(s);
const r1 = x => Math.round((x + 1e-9) * 10) / 10;
const fmt = x => (x == null || isNaN(x)) ? '—' : r1(x).toFixed(1).replace('.', ',');
const fmtg = x => (x == null || isNaN(x)) ? '—' : String(r1(x)).replace('.', ',');
const unitsText = n => n == null ? '—' : String(Math.round(n * 1000) / 1000).replace('.', ',');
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
  const out = []; let acc = null, last = null;
  const flush = () => { if (acc !== null) out.push(String(acc)); acc = null; last = null; };
  for (const w of t.split(' ')) {
    if (!Object.prototype.hasOwnProperty.call(ONES, w)) { flush(); out.push(w); continue; }
    const n = ONES[w];
    // Only well-formed Russian cardinals combine: сто двадцать пять. Adjacent
    // independent numbers must stay separate, especially time or dose values.
    const combines = last !== null && n > 0 &&
      ((last >= 100 && n < 100) || (last >= 20 && last < 100 && last % 10 === 0 && n < 10));
    if (acc !== null && !combines) flush();
    acc = (acc ?? 0) + n; last = n;
  }
  flush(); return out.join(' ');
}
function norm(t) {
  t = String(t).toLowerCase().replace(/ё/g, 'е')
    .replace(/(^|[^а-я])полтор[аы](?=$|[^а-я])/g, (_,p) => p + '1.5')
    .replace(/(^|[^а-я])пол[ -]+единиц(?=[а-я]*($|[^а-я]))/g, (_,p) => p + '0.5 единиц')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/(\d)([а-я%])/g, '$1 $2').replace(/([а-я])(\d)/g, '$1 $2')
    .replace(/[^a-zа-я0-9.%]+/g, ' ')
    .replace(/(^|\s)\.+/g, ' ').replace(/\.+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return wordsToDigits(t)
    .replace(/(^| )(\d+) цел(?:ая|ых|ое|ую) (\d+) (десят(?:ая|ых|ую)|сот(?:ая|ых|ую))(?= |$)/g,
      (match,p,whole,num,den) => {
        const scale = den.startsWith('десят') ? 1 : 2;
        if (Number(num) >= 10 ** scale) return match; // malformed fraction: don't guess
        return p + whole + '.' + num.padStart(scale,'0');
      })
    .replace(/(^| )(\d+) с половиной(?= |$)/g, (_,p,n) => p + n + '.5');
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
  // Speech engines occasionally join adjacent Cyrillic words. Only use exact
  // compact-name matches here; ambiguous matches still go through the chooser.
  if (/^[а-я ]+$/.test(n)) {
    const compact = n.replace(/ /g, '');
    const joined = S.foods.filter(f => foodNames(f).some(x => norm(x).replace(/ /g, '') === compact));
    if (joined.length) return joined;
  }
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
  const m = { id: ts, ts, zone: z, ratio: S.settings.ratio[z], items: [], extras: [], given: null, givenTs: null, bg0: null, injectionBg: null, bg2: null };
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
  rows.forEach(r => { if (r.type === 'meal') { const b = primaryBg(r.m); if (b) bgs.push(b.v); if (r.m.bg2 && r.m.bg2.v != null) bgs.push(r.m.bg2.v); } else if (r.type === 'xins') { const b = extraBg(r.e); if (b) bgs.push(b.v); } });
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
  const deltas = ms.filter(m => primaryBg(m)).map(m => m.bg2.v - primaryBg(m).v);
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
function followUpAt(m) {
  if (m.injectionOnly || !(m.given > 0) || !m.givenTs) return null;
  return m.givenTs + S.settings.delay * 60000;
}
const followUpAttempts = new WeakMap();
async function fetchFollowUp(m, manual = false) {
  const due = followUpAt(m), now = Date.now();
  if (!S.settings.url || due == null || m.bg2 || now < due) return;
  if (!manual && now > due + 72 * 3600000) return;
  const previous = followUpAttempts.get(m);
  if (previous?.due === due && now-previous.at < 5*60000) return;
  const request = {due,at:now};
  followUpAttempts.set(m,request);
  try {
    const reading = await nsAt(due);
    if (followUpAttempts.get(m) !== request || followUpAt(m) !== due || m.bg2 || !S.meals.includes(m)) return;
    if (!reading && now <= due + 40*60000) return;
    m.bg2 = reading || {v:null, ts:null, dir:''};
    save(); render();
    if (reading && !manual && now-due < 20*60000) {
      say('Прошло ' + S.settings.delay/60 + ' ч после основного укола. Сахар ' + fmt(reading.v) + ', ' + bgState(reading.v) + '.');
    }
  } catch (error) { /* Retry on the next scheduled check. */ }
}
// Keep historical meal readings separate: they must never be relabelled as injection readings.
function validInjectionBg(b, ts) {
  return Number.isFinite(ts) && b && b.at === ts && Number.isFinite(b.v) && b.v > 0 &&
    Number.isFinite(b.ts) && b.ts <= ts && ts - b.ts <= 15*60000 ? b : null;
}
function primaryBg(m) { return m.given > 0 ? validInjectionBg(m.injectionBg,m.givenTs) : null; }
function extraBg(e) { return e.kind === 'insulin' ? validInjectionBg(e.injectionBg,e.ts) : null; }
const injectionBgAttempts = new WeakMap();
async function fetchInjectionBg(m, event = null, manual = false) {
  const owner = event || m;
  const at = event ? event.ts : m.givenTs, now = Date.now();
  const valid = () => S.meals.includes(m) && (event ?
    m.extras.includes(event) && event.kind === 'insulin' && event.units > 0 && event.ts === at :
    m.given > 0 && m.givenTs === at);
  if (!S.settings.url || !Number.isFinite(at) || at > now || !valid() || validInjectionBg(owner.injectionBg,at)) return;
  // Do not automatically rewrite old entries. New/edited entries retry for 72 hours.
  if (!manual && (!Object.prototype.hasOwnProperty.call(owner,'injectionBg') || now-at > 72*3600000)) return;
  const prev = injectionBgAttempts.get(owner);
  if (prev?.at === at && (prev.pending || (!manual && now-prev.started < 5*60000))) return;
  const request = {at,started:now,pending:true};
  injectionBgAttempts.set(owner,request);
  const url = S.settings.url, token = S.settings.token, secret = S.settings.secret;
  try {
    const rows = await nsGet('/api/v1/entries/sgv.json?find[date][$gte]='+(at-15*60000)+'&find[date][$lte]='+at+'&count=40');
    const reading = Array.isArray(rows) ? rows.filter(e => Number.isFinite(e.date) && e.date <= at && e.date >= at-15*60000 &&
      Number.isFinite(e.sgv) && e.sgv > 0).sort((a,b)=>b.date-a.date)[0] : null;
    if (!reading || injectionBgAttempts.get(owner) !== request || !valid() || validInjectionBg(owner.injectionBg,at) ||
        url !== S.settings.url || token !== S.settings.token || secret !== S.settings.secret) return;
    const measured = {...conv(reading), at};
    if (!validInjectionBg(measured,at)) return;
    owner.injectionBg = measured;
    save(); render();
  } catch (error) { /* No fabricated value; retry on the next check. */ }
  finally { request.pending = false; }
}
const bgTxt = b => (b && b.v != null) ? fmt(b.v) + (ARR[b.dir] ? ' ' + ARR[b.dir] : '') + ' (' + tstr(b.ts) + ')' : '—';
function bgState(v) { const s = S.settings; return v < s.low ? 'ниже цели' : v > s.high ? 'выше цели' : 'в цели'; }
function bgCls(v) { const s = S.settings; return v < s.low ? 'lo' : v > s.high ? 'hi' : 'ok'; }
async function check2h() {
  if (!S.settings.url) return;
  for (const m of S.meals) {
    await fetchInjectionBg(m);
    for (const e of m.extras) if (e.kind === 'insulin') await fetchInjectionBg(m,e);
    await fetchFollowUp(m);
  }
}

const undoSteps = [];
function rememberStep(label, valid, revert) {
  undoSteps.push({label,valid,revert});
  if (undoSteps.length > 30) undoSteps.shift();
}
function lastStep() {
  while (undoSteps.length && !undoSteps[undoSteps.length-1].valid()) undoSteps.pop();
  return undoSteps[undoSteps.length-1];
}
function undoEntry() {
  if (P) {
    P = null;
    ttsAfter = false; clearTimeout(ttsRestart);
    return say('Уточнение отменено.');
  }
  const step = lastStep();
  if (!step) return;
  undoSteps.pop();
  step.revert();
  save();
  say('Отменено · ' + step.label, false, 'Отменено.');
}
function recordPrimary(m, units, ts) {
  if (m.given === units && m.givenTs === ts) {
    if (units > 0 && !primaryBg(m)) { m.injectionBg = null; fetchInjectionBg(m,null,true); }
    return;
  }
  const before = {given:m.given, givenTs:m.givenTs, bg2:m.bg2, injectionBg:m.injectionBg};
  const shifted = ts !== m.givenTs;
  rememberStep(units == null ? 'Удаление укола' : 'Укол ' + unitsText(units) + ' ед · ' + tstr(ts),
    () => S.meals.includes(m), () => {
      followUpAttempts.delete(m);
      m.given = before.given;
      m.givenTs = before.givenTs;
      if (shifted) { m.bg2 = before.bg2; m.injectionBg = before.injectionBg; }
      injectionBgAttempts.delete(m);
      fetchInjectionBg(m,null,true);
      fetchFollowUp(m,true);
    });
  m.given = units;
  m.givenTs = ts;
  if (shifted) {
    followUpAttempts.delete(m);
    m.bg2 = null;
    m.injectionBg = null;
    injectionBgAttempts.delete(m);
    fetchFollowUp(m,true);
  }
  if (units > 0 && !primaryBg(m)) { m.injectionBg = null; fetchInjectionBg(m,null,true); }
}
function editExtraInsulin(m, event, units, ts) {
  if (event.units === units && event.ts === ts) {
    if (!extraBg(event)) { event.injectionBg = null; fetchInjectionBg(m,event,true); }
    return;
  }
  const before = {units:event.units, ts:event.ts, injectionBg:event.injectionBg};
  rememberStep('Правка подколки · ' + tstr(ts), () => S.meals.includes(m) && m.extras.includes(event),
    () => { injectionBgAttempts.delete(event); Object.assign(event,before); fetchInjectionBg(m,event,true); });
  if (event.ts !== ts) { injectionBgAttempts.delete(event); event.injectionBg = null; }
  Object.assign(event,{units,ts});
  if (!extraBg(event)) { event.injectionBg = null; fetchInjectionBg(m,event,true); }
}
function rememberFoods() {
  const before = S.foods.map(f => ({...f}));
  const current = S.foods;
  rememberStep('Изменение справочника', () => S.foods === current, () => {
    current.splice(0,current.length,...before);
  });
}

/* ===== голос / вывод ===== */
let LAST = '', listening = false, ttsAfter = false, P = null, QUIET = false, DICT = null, dictTimer = null, micRestart = null, ttsRestart = null, dictBusy = false, voiceReview = null;
function say(text, ask, spoken) {
  LAST = text; $('#say').textContent = text; $('#say').scrollTop = 0;
  render();
  if (!QUIET) speak((spoken || text).replace(/[—→↗↑⇈↘↓⇊]/g, ' ').replace(/\s+/g, ' '), !!ask);
}
function speak(t, after) {
  clearTimeout(ttsRestart);
  ttsAfter = !!after;
  if (window.Android && Android.speak) Android.speak(t);
  else if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
    const u = new SpeechSynthesisUtterance(t); u.lang = 'ru-RU'; u.onend = () => window.onTtsDone();
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } else window.onTtsDone();
}
window.onTtsDone = () => { if (ttsAfter) { ttsAfter = false; clearTimeout(ttsRestart); ttsRestart = setTimeout(startMic, 300); } };
const CMD_RE = /(?:не доел|недоел|не съел|несъел|оставил|подкол|укол|ввел|инсулин|единиц|(?:^| )ед(?: |$)|углевод[а-я]*\s+на\s+100|^(?:найди|найти|поиск|искать|покажи|история)|сахар|предыдущ|прошл|^(?:все|готово|хватит|конец|отмена))/;
const micState = () => $('#mic').classList.toggle('on', !!DICT || listening);
function nativeListen() {
  if (!DICT) return;
  if (window.Android && Android.startListening) Android.startListening(S.settings.voiceEngine === 'vosk' ? 'vosk' : 'auto');
  else if (window.webkitSpeechRecognition) {
    const r = new webkitSpeechRecognition(); r.lang = 'ru-RU'; r.interimResults = true; r.maxAlternatives = 5;
    r.onstart = () => window.onSpeechState('listening'); r.onend = () => window.onSpeechState('idle');
    r.onresult = e => { const x = e.results[e.results.length - 1]; window.onSpeech(x[0].transcript, x.isFinal, Array.from(x,a=>a.transcript)); };
    r.start();
  } else { DICT = null; micState(); $('#say').textContent = 'Распознавание речи недоступно. Пиши команду текстом.'; }
}
function startMic() {
  if (DICT || dictBusy || voiceReview) return;
  DICT = { buf: [], choices: [], part: '', fails: 0, stopping: false }; micState();
  $('#say').textContent = 'Слушаю… Диктуй весь список. Закончишь — скажи «всё» или нажми микрофон.';
  nativeListen();
}
function micPress() {
  ttsAfter = false; clearTimeout(ttsRestart);
  if (!DICT) { startMic(); return; }
  if (DICT.part || listening) {
    // Request final text instead of treating a mutable partial hypothesis as a record.
    if (DICT.stopping) return;
    DICT.stopping = true;
    clearTimeout(dictTimer); clearTimeout(micRestart);
    if (window.Android && Android.stopListening) {
      Android.stopListening();
      const session = DICT;
      dictTimer = setTimeout(() => {
        if (DICT === session) discardDict('Не получен окончательный текст. Повтори команду или введи её вручную.');
      }, 13000);
      return;
    }
  }
  finishDict();
}
function restartMic() {
  clearTimeout(micRestart);
  const session = DICT;
  micRestart = setTimeout(() => {
    if (DICT === session && session && !session.stopping) nativeListen();
  }, 250);
}
function discardDict(msg) {
  clearTimeout(dictTimer); clearTimeout(micRestart);
  if (DICT && (DICT.buf.length || DICT.part)) {
    $('#cmd').value = DICT.buf.concat(DICT.part ? [DICT.part] : []).join(' ');
  }
  DICT = null; listening = false; micState();
  if (window.Android && Android.cancelListening) Android.cancelListening();
  $('#say').textContent = msg;
}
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
  dictBusy = true;
  try {
    for (let i = 0; i < groups.length; i++) {
      QUIET = i < groups.length - 1;
      await handle(groups[i]);
      if (P && i < groups.length - 1) { QUIET = false; say(LAST + '\nНе обработано: ' + groups.slice(i + 1).join(' | '), true); break; }
    }
  } catch (error) {
    QUIET = false;
    ttsAfter = false;
    $('#say').textContent = 'Не удалось обработать голосовую команду. Проверь дневник перед повтором.';
  } finally {
    QUIET = false;
    dictBusy = false;
  }
}
function finishDict() {
  clearTimeout(dictTimer); clearTimeout(micRestart);
  if (!DICT) return;
  if (DICT.part) {
    discardDict('Речь не завершилась окончательным результатом. Проверь текст и отправь вручную.');
    return;
  }
  const segs = DICT.buf.slice(), choices = DICT.choices.slice();
  DICT = null; listening = false; micState();
  if (window.Android && Android.cancelListening) Android.cancelListening();
  if (!segs.length) { $('#say').textContent = 'Ничего не услышал.'; return; }
  // Numbers may be misheard; use one editable app-native review, not JS
  // alert/prompt/confirm (Android WebView shows the file:// origin).
  const transcript = segs.join(' | ');
  if (P || /\d|инсулин|укол|подкол|единиц/.test(norm(transcript)) ||
      choices.some(a => a.length > 1)) {
    showVoiceReview(segs, choices);
  } else runGroups(groupSegs(segs));
}
function voiceChoiceKey(text) {
  const n = norm(text).replace(/(\d(?:\.\d+)?) (?:г|гр|грамм|грамма|граммов|грам|граммы)(?= |$)/g, '$1 г');
  // In simple food + grams phrases ignore joined letters and unit spelling,
  // never merge consecutive digits or distinct quantities/commands.
  const food = !CMD_RE.test(n) && n.match(/^([а-я ]+) (\d+(?:\.\d+)?) г$/);
  return food ? food[1].replace(/ /g,'') + ' ' + food[2] + ' г' : n;
}
function voiceChoices(first, alternatives) {
  const values = [first,...(Array.isArray(alternatives) ? alternatives : [])];
  const byKey = new Map();
  for (const x of values) {
    if (typeof x !== 'string' || !x.trim()) continue;
    const k=voiceChoiceKey(x);
    if (!byKey.has(k)) byKey.set(k,x.trim());
    else if (k.endsWith(' г') && x.trim().split(/\s+/).length > byKey.get(k).split(/\s+/).length) byKey.set(k,x.trim());
  }
  return [...byKey.values()].slice(0,5);
}
function prettyVoiceText(t) {
  return t.trim().replace(/(\d)\s*(?:граммов|граммы|грамма|грамм|грам|гр|г)(?![а-я])/gi,'$1 г');
}
function showVoiceReview(segs, choices) {
  const dialog = $('#voice-review'), form = $('#voice-review-form'), rows = $('#voice-review-rows');
  const inputs = [];
  const review = {segs, inputs};
  voiceReview = review;
  rows.replaceChildren();
  const close = () => {
    if (voiceReview !== review) return false;
    voiceReview = null;
    form.onsubmit = null;
    dialog.oncancel = null;
    dialog.onclose = null;
    $('#voice-review-cancel').onclick = null;
    if (dialog.open) dialog.close();
    return true;
  };
  const cancel = () => {
    if (!close()) return;
    $('#cmd').value = inputs.map(x=>x.value).join(' ');
    $('#say').textContent = 'Ничего не записано. Проверь текст или начни заново.';
  };
  segs.forEach((seg,i) => {
    const entry = document.createElement('div');
    entry.className='voice-entry';
    const input = document.createElement('input');
    input.type='text'; input.autocomplete='off'; input.value=prettyVoiceText(seg);
    input.setAttribute('aria-label','Распознанная команда ' + (i+1));
    inputs.push(input); entry.appendChild(input);
    const hint = document.createElement('small');
    hint.className='voice-hint'; entry.appendChild(hint);
    const refresh = () => {
      const a=norm(input.value);
      hint.textContent=/\d/.test(a) && !/\d/.test(input.value) ? 'Распознано числами: ' + a : '';
    };
    input.addEventListener('input',refresh); refresh();
    const alternatives = choices[i] || [];
    if (alternatives.length > 1) {
      const label=document.createElement('small'); label.textContent='Другие варианты:';
      entry.appendChild(label);
      const opts=document.createElement('div'); opts.className='voice-options';
      alternatives.forEach(t=>{
        const btn=document.createElement('button');
        btn.type='button'; btn.textContent=prettyVoiceText(t);
        btn.onclick=()=>{ if(voiceReview===review){ input.value=prettyVoiceText(t); refresh(); }};
        opts.appendChild(btn);
      });
      entry.appendChild(opts);
    }
    rows.appendChild(entry);
  });
  $('#voice-review-error').textContent='';
  form.onsubmit = event => {
    event.preventDefault();
    if (voiceReview !== review) return;
    const confirmed = inputs.map(x=>x.value.trim());
    if (confirmed.some(x=>!norm(x))) {
      $('#voice-review-error').textContent='Заполни текст команды или нажми «Отмена».';
      return;
    }
    if (close()) runGroups(groupSegs(confirmed));
  };
  $('#voice-review-cancel').onclick=cancel;
  dialog.oncancel=e=>{e.preventDefault();cancel();};
  dialog.onclose=cancel;
  $('#say').textContent='Проверь распознанную команду.';
  try { dialog.showModal(); } catch(e) { cancel(); }
}
window.onSpeechState = s => {
  listening = !!DICT && s === 'listening'; micState();
  if (DICT && s === 'loading') $('#say').textContent = 'Подготовка локального русского распознавания…';
  if (DICT && s === 'listening' && !DICT.buf.length && !DICT.part) $('#say').textContent = 'Слушаю…';
};
window.onSpeech = (t, fin, alternatives) => {
  if (!DICT) return;
  if (!fin) { clearTimeout(dictTimer); DICT.part = t; showDict(); return; }
  DICT.part = ''; DICT.fails = 0;
  if (!t.trim()) { discardDict('Не получен окончательный текст. Повтори команду.'); return; }
  const unique = voiceChoices(t, alternatives);
  t = unique[0] || t;
  const n = norm(t), stopRe = /(?:^|\s)(?:все|готово|хватит|конец)$/;
  if (stopRe.test(n)) {
    const rest = t.replace(/(?:^|\s)(?:вс[её]|готово|хватит|конец)[.!?\s]*$/i, '').trim();
    if (rest || DICT.buf.length) {
      if (rest) {
        DICT.buf.push(rest);
        DICT.choices.push(voiceChoices(rest,unique.map(x=>x.replace(/(?:^|\s)(?:вс[её]|готово|хватит|конец)[.!?\s]*$/i,'').trim())));
      }
      showDict(); finishDict(); return;
    }
  }
  DICT.buf.push(t); DICT.choices.push(unique); showDict();
  const last = norm(DICT.buf[DICT.buf.length - 1]), all = norm(DICT.buf.join(' '));
  const open = (S.mode === 'meal' && curMeal()) || (S.mode === 'extra' && S.extra);
  const trig = /приема? пищи|дневник диабетик/.test(all);
  const keep = !P && (trig || (open && !CMD_RE.test(last)));
  if (!keep || DICT.stopping) { finishDict(); return; }
  armTimer(); restartMic();
};
window.onSpeechError = m => {
  listening = false;
  if (!DICT) { micState(); return; }
  if (DICT.part || DICT.stopping) {
    discardDict(m + ' Проверь текст перед отправкой.');
    return;
  }
  const retry = /Не расслышал|микрофон занят/i.test(m);
  if (retry && DICT.buf.length) {
    finishDict();
    return;
  }
  if (retry && ++DICT.fails < 2) { restartMic(); return; }
  discardDict(m);
};
