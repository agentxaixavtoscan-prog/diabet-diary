'use strict';
const HELP = 'Команды:\n• «приём пищи» — начать\n• «картошка 100 грамм» — добавить еду\n• «всё» — закончить приём\n• «приём пищи вчера в 18 30» — за прошлое время\n• «не доел 50 грамм картошки» / «30 процентов каши»\n• «добавь в предыдущий приём» + еда — если сахар упал\n• «подколол 3 единицы» / «подколола 2 единицы в 12 30» / «подколол ещё 1,5 единицы»\n• «исправь время подколки на 12:35»\n• «запиши углеводы на 100 грамм»\n• «найди булочка» — история по продукту\n• «сахар», «сутки», «история», «продукты», «анализ»\n• «экспорт», «экспорт по дням», «экспорт продуктов» — Excel\n• «отмена» — отменить уточнение\n• «помощь» — услышать команды';
function acknowledge(text) { say(text, false, 'Хорошо.'); }
const WHENRE = /(?:^| )в \d{1,2}(?: \d{2})?(?= |$)/;

async function handle(raw) {
  const t = norm(raw); if (!t) return;
  $('#cmd').value = '';
  if (/^(отмена|отмени|стоп|забудь)$/.test(t)) { P = null; return say('Отменено.'); }
  if (P) return pending(t);
  if (/^(помощь|что умеешь|справка)$/.test(t)) return say(HELP);
  if (/углевод[а-я]*\s+на\s+100/.test(t)) return tableCmd(t);
  if (/(?:^| )(?:не доел[а-я]*|недоел[а-я]*|не съел[а-я]*|несъел[а-я]*|остал[а-я]* недоед[а-я]*|оставил[а-я]*)(?: |$)/.test(t)) return leftCmd(t);
  if (/^(?:найди|найти|поиск|искать|покажи историю|история|покажи когда|когда)(?: |$)/.test(t)) return searchCmd(t);
  if (/приема? пищи/.test(t) && (/(?:вчера|позавчера)/.test(t) || WHENRE.test(t))) return newMealCmd(t);
  if (/сахар[а-я]*\s+(?:упал|падает|низк[а-я]*|снизил[а-я]*|резко)/.test(t) || (/(?:добавь|добавить|дополни[а-я]*|внеси|запиши)/.test(t) && /(?:предыдущ|прошл|последн)/.test(t))) return extraCmd(t);
  if (/(?:время|времени)\s+(?:последн[а-я]*\s+)?(?:укол[а-я]*|подкол[а-я]*|инсулин[а-я]*)/.test(t)) return insTimeCmd(raw);
  if (/(?:подкол[а-я]*|укол[а-я]*|доколол[а-я]*|ввел[а-я]*|инсулин[а-я]*|единиц[а-я]*|(?:^| )ед(?: |$))/.test(t)) {
    if (/\d/.test(t)) return insulinCmd(raw);
    return say('Не распознал количество единиц. Запись об уколе не добавлена. Повтори фактическую дозу или введи её вручную.');
  }
  if (/(?:приема? пищи|новый прием|начина[а-я]+ (?:есть|кушать)|(?:^| )(?:завтрак|обед|ужин|перекус)(?: |$))/.test(t)) return newMealCmd(t);
  if (/^(?:все|готово|хватит|закончил[а-я]*|закончили|конец|заверш[а-я]*|поел|поели|покушал[а-я]*)$/.test(t)) return finishCmd();
  if (/^(?:какой )?сахар$|(?:покажи|измерь|узнай) сахар/.test(t)) return sugarCmd();
  if (/экспорт[а-я]*|выгруз[а-я]*|скача[а-я]*/.test(t)) return exportExcel(/продукт/.test(t) ? 'foods' : /по дням|сутк/.test(t) ? 'days' : 'meals');
  if (/(?:^| )(?:итог[а-я]*|сутки|суток|день)(?: |$)/.test(t)) { S.tab = 'day'; save(); return say('Сутки.'); }
  if (/анализ[а-я]*/.test(t)) { S.tab = 'an'; save(); return say('Анализ по частям суток.'); }
  if (/(?:^| )истори[а-я]*/.test(t)) { S.tab = 'hist'; S.q = ''; save(); return say('История приёмов пищи.'); }
  if (/(?:^| )продукт[а-я]*|таблиц[а-я]* углевод[а-я]*/.test(t)) { S.tab = 'foods'; save(); return say('Таблица продуктов.'); }
  if (S.mode === 'meal' && curMeal()) return addFromText(raw, { mealId: S.cur, kind: 'meal' });
  if (S.mode === 'extra' && S.extra) return addFromText(raw, { mealId: S.extra.mealId, kind: 'extra', evId: S.extra.evId });
  say('Не понял. Скажи «приём пищи» или «помощь».');
}

function parseWhen(t) {
  let off = null;
  if (/позавчера/.test(t)) off = 2; else if (/вчера/.test(t)) off = 1; else if (/сегодня/.test(t)) off = 0;
  const m = t.match(/(?:^| )в (\d{1,2})(?: (\d{2}))?(?= |$)/);
  if (off == null && !m) return null;
  let rest = t.replace(/позавчера|вчера|сегодня/, ' ');
  if (m) rest = rest.replace(m[0], ' ');
  return { off: off || 0, h: m ? +m[1] : null, mi: m ? +(m[2] || 0) : 0, rest: rest.replace(/\s+/g, ' ').trim() };
}
function whenTs(w) { const d = new Date(); d.setDate(d.getDate() - w.off); d.setHours(w.h, w.mi, 0, 0); return Math.min(d.getTime(), Date.now()); }

async function newMealCmd(t) {
  const w = parseWhen(t);
  if (w && w.h == null) { P = { type: 'when', w, t }; return say('Во сколько был приём пищи? Например: 14 30', true); }
  return startMeal(t, w);
}
async function startMeal(t, w) {
  removeEmpty();
  const ts = w ? whenTs(w) : Date.now(), past = !!w && ts < Date.now() - 5 * 60000;
  const m = mkMeal(ts); S.cur = m.id; S.mode = 'meal'; S.extra = null; S.tab = 'meal'; save(); render();
  $('#say').textContent = 'Приём пищи ' + tstr(ts) + '. Запрашиваю сахар…';
  let line = (past ? 'Приём пищи за ' + dstr(ts) + ' ' + tstr(ts) : 'Приём пищи ' + tstr(ts)) + ' (' + ZN[m.zone] + (ratioOf(m) ? ', 1 ед на ' + ratioOf(m) + ' г' : ', коэффициент не задан в ⚙') + ').', err = false;
  try { if (past) await fillBg(m, false); else { const e = await nsLatest(); if (e) { m.bg0 = e; save(); } } } catch (e) { err = true; }
  if (m.bg0) {
    line += ' Сахар ' + fmt(m.bg0.v) + ', ' + bgState(m.bg0.v) + '.';
    if (!past && Date.now() - m.bg0.ts > 15 * 60000) line += ' Данные старше 15 минут.';
  } else line += err ? ' Nightscout недоступен.' : ' Сахар не получен.';
  const rest = (w ? w.rest : t).replace(/.*?(?:приема? пищи|новый прием)\s*/, '');
  if (/\d/.test(rest)) return addFromText(rest, { mealId: m.id, kind: 'meal' }, line);
  say(line + ' Что ел?', true, 'Что ел?');
}
function addFromText(raw, target, prefix) {
  const segs = splitSegs(raw);
  if (!segs.length) return say((prefix ? prefix + '\n' : '') + 'Не понял. Скажи продукт и вес, например «картошка 100 грамм».', true);
  processSegs(segs, target, prefix ? [prefix] : []);
}
function pushItem(target, item) {
  const m = S.meals.find(x => x.id === target.mealId);
  let group = m;
  if (target.kind === 'meal') m.items.push(item);
  else {
    let ev = m.extras.find(e => e.id === target.evId);
    if (!ev) { ev = { id: target.evId, kind: 'food', ts: Date.now(), items: [] }; m.extras.push(ev); }
    ev.items.push(item);
    group = ev;
  }
  rememberStep(cap(item.name) + ' · ' + fmtg(item.grams) + ' г',
    () => S.meals.includes(m) && (group === m || m.extras.includes(group)) && group.items.includes(item),
    () => {
      group.items.splice(group.items.indexOf(item),1);
      if (group !== m && !group.items.length) m.extras = m.extras.filter(e => e !== group);
    });
  save();
}
function processSegs(segs, target, lines) {
  lines = lines || [];
  while (segs.length) {
    const s = segs.shift();
    if (!s.name || s.grams == null) { lines.push('Не понял «' + (s.name || '?') + '»' + (s.grams == null ? ': нет веса' : '')); continue; }
    const c = findFoods(s.name); let item;
    if (s.carbs != null && s.grams > 0) item = { name: c.length === 1 ? c[0].name : s.name, grams: s.grams, c100: s.carbs * 100 / s.grams };
    else if (c.length === 1) item = { name: c[0].name, grams: s.grams, c100: c[0].c100 };
    else if (c.length > 1) {
      P = { type: 'choose', s, cands: c.slice(0, 5), rest: segs, target, lines };
      const question = 'Какой «' + s.name + '»? ' + P.cands.map((x, i) => (i + 1) + ' — ' + x.name).join(', ');
      return say(lines.concat(question).join('\n'), true, question);
    } else {
      P = { type: 'carbs', cur: s, rest: segs, target, lines };
      const question = '«' + cap(s.name) + '» нет в таблице. Сколько углеводов на 100 г?';
      return say(lines.concat(question).join('\n'), true, question);
    }
    pushItem(target, item);
    lines.push(cap(item.name) + ' ' + fmtg(item.grams) + ' г — ' + fmt(itemPlan(item)) + ' у');
  }
  const m = S.meals.find(x => x.id === target.mealId), T = totals(m);
  if (target.kind === 'meal') lines.push('Итого ' + fmt(T.plan) + ' у. Доза ' + fmt(T.dosePlan) + ' ед.');
  else lines.push('Всего за приём ' + fmt(T.total) + ' у (доп. ' + fmt(T.exC) + ' у).');
  say(lines.join('\n'), false, lines.filter(line => line.startsWith('Не понял «')).join(' ') || 'Хорошо.');
}
function pending(t) {
  if (P.type === 'when') {
    const m = t.match(/(\d{1,2})(?: (\d{2}))?/);
    if (!m) return say('Не понял время. Скажи, например: 14 30', true);
    const p = P; P = null; p.w.h = +m[1]; p.w.mi = +(m[2] || 0);
    return startMeal(p.t, p.w);
  }
  if (P.type === 'choose') {
    let k = null; const n = firstNum(t);
    if (n != null && n >= 1 && n <= P.cands.length) k = n - 1;
    else {
      for (const w of t.split(' ')) if (ORD[w]) { k = ORD[w] - 1; break; }
      if (k == null || k >= P.cands.length) {
        const q = t.split(' ').filter(Boolean);
        const hit = P.cands.filter(c => q.every(a => norm(c.name).split(' ').some(b => wmatch(a, b))));
        k = hit.length === 1 ? P.cands.indexOf(hit[0]) : null;
      }
    }
    if (k == null || k >= P.cands.length) return say('Не понял. Скажи номер: ' + P.cands.map((x, i) => (i + 1) + ' — ' + x.name).join(', '), true);
    const p = P; P = null; const f = p.cands[k];
    pushItem(p.target, { name: f.name, grams: p.s.grams, c100: f.c100 });
    p.lines.push(cap(f.name) + ' ' + fmtg(p.s.grams) + ' г — ' + fmt(r1(p.s.grams * f.c100 / 100)) + ' у');
    return processSegs(p.rest, p.target, p.lines);
  }
  if (P.type === 'carbs') {
    const n = firstNum(t);
    if (n == null) return say('Не понял число. Сколько углеводов на 100 г для «' + cap(P.cur.name) + '»?', true);
    const p = P; P = null;
    rememberFoods();
    S.foods.push({ id: slug(p.cur.name), name: p.cur.name, c100: n, alias: [] });
    pushItem(p.target, { name: p.cur.name, grams: p.cur.grams, c100: n });
    p.lines.push('В таблицу: ' + cap(p.cur.name) + ' — ' + fmt(n) + ' у/100 г');
    p.lines.push(cap(p.cur.name) + ' ' + fmtg(p.cur.grams) + ' г — ' + fmt(r1(p.cur.grams * n / 100)) + ' у');
    return processSegs(p.rest, p.target, p.lines);
  }
  if (P.type === 'tname') {
    const s = parseSeg(t);
    if (!s.name) return say('Как называется продукт?', true);
    const c = s.carbs != null ? s.carbs : s.grams;
    if (c != null) { P = null; return upsertFood(s.name, c); }
    P = { type: 'tcarbs', name: s.name };
    return say('Сколько углеводов на 100 г для «' + cap(s.name) + '»?', true);
  }
  if (P.type === 'tcarbs') {
    const n = firstNum(t);
    if (n == null) return say('Не понял число. Сколько углеводов на 100 г?', true);
    const name = P.name; P = null; return upsertFood(name, n);
  }
  if (P.type === 'leftamt') {
    const a = parseAmount(t);
    if (a.g == null && a.p == null) return say('Не понял. Скажи граммы или проценты, сколько не доел.', true);
    const p = P; P = null; return applyLeft(p.mealId, p.k, a);
  }
  P = null;
}
function upsertFood(name, c) {
  const n = norm(name); const f = S.foods.find(x => foodNames(x).some(y => norm(y) === n));
  rememberFoods();
  if (f) f.c100 = c; else S.foods.push({ id: slug(name), name: n, c100: c, alias: [] });
  S.foods.sort((a, b) => a.name.localeCompare(b.name, 'ru')); save();
  acknowledge((f ? 'Обновлено: ' : 'Записано: ') + cap(f ? f.name : n) + ' — ' + fmt(c) + ' у на 100 г.');
}
function tableCmd(t) {
  const rest = t.replace(/.*?углевод[а-я]*\s+на\s+100\s*(?:грамм[а-я]*|гр|г)?\s*/, '');
  const s = parseSeg(rest);
  const c = s.carbs != null ? s.carbs : s.grams;
  if (s.name && c != null) return upsertFood(s.name, c);
  if (s.name) { P = { type: 'tcarbs', name: s.name }; return say('Сколько углеводов на 100 г для «' + cap(s.name) + '»?', true); }
  P = { type: 'tname' }; say('Как называется продукт?', true);
}
const LEFT_STOP = new Set(['не','доел','доела','доели','недоел','недоела','недоели','съел','съела','осталось','оставил','оставила','ребенок','рома','он','она','вот','мало','остался','осталась']);
function leftCmd(t) {
  const m = targetMeal();
  if (!m || !m.items.length) return say('Нет приёма пищи для правки.');
  const rest = t.split(' ').filter(w => !LEFT_STOP.has(w)).join(' ');
  const a = parseAmount(rest);
  const names = rest.split(' ').filter(w => w && !/^\d/.test(w) && !UNIT.test(w) && w !== '%' && !/^процент/.test(w) &&
    !/^(?:половин[а-я]*|пол|треть|четверть|четверт[а-я]*|все|целиком|полностью|совсем|порции|порцию|от|около|недоед[а-я]*)$/.test(w) && !STOP.has(w));
  let k = -1;
  if (names.length) {
    for (let i = m.items.length - 1; i >= 0; i--) {
      const iw = norm(m.items[i].name).split(' ');
      if (names.every(a1 => iw.some(b => wmatch(a1, b)))) { k = i; break; }
    }
    if (k < 0) return say('Не нашёл «' + names.join(' ') + '» в этом приёме.');
  } else k = m.items.length - 1;
  if (a.g == null && a.p == null) { P = { type: 'leftamt', mealId: m.id, k }; return say('Сколько не доел из «' + cap(m.items[k].name) + '»? Граммы или проценты.', true); }
  applyLeft(m.id, k, a);
}
function applyLeft(mealId, k, a) {
  const m = S.meals.find(x => x.id === mealId), it = m.items[k];
  const left = a.p != null ? it.grams * a.p / 100 : a.g;
  const previous = it.left;
  rememberStep('Остаток · ' + it.name, () => S.meals.includes(m) && m.items.includes(it), () => { it.left = previous; });
  it.left = r1(Math.min(it.grams, (it.left || 0) + left)); save();
  const T = totals(m);
  const lines = ['Не доел ' + fmtg(it.left) + ' г «' + cap(it.name) + '». Съедено ' + fmtg(it.grams - it.left) + ' г = ' + fmt(itemEaten(it)) + ' у.',
    'Всего съедено ' + fmt(T.eat) + ' у (план ' + fmt(T.plan) + '). Доза по съеденному ' + fmt(T.doseEat) + ' ед, по плану ' + fmt(T.dosePlan) + '.'];
  if (m.given != null && T.doseEat != null) {
    const d = r1(m.given - T.doseEat);
    lines.push('Введено ' + fmt(m.given) + ' ед: ' + (d > 0 ? 'больше на ' + fmt(d) + ' ед' : d < 0 ? 'меньше на ' + fmt(-d) + ' ед' : 'совпадает') + '.');
  }
  acknowledge(lines.join('\n'));
}
function extraCmd(t) {
  const m = lastMeal();
  if (!m || !m.items.length) return say('Нет предыдущего приёма пищи.');
  removeEmpty();
  const evId = Date.now();
  S.mode = 'extra'; S.extra = { mealId: m.id, evId }; S.tab = 'meal'; S.cur = m.id; save();
  const rest = t.replace(/.*?(?:предыдущ[а-я]*|прошл[а-я]*|последн[а-я]*)(?: прием[а-я]*| приема? пищи)?/, '').replace(/сахар[а-я]*\s+(?:упал|падает|низк[а-я]*|снизил[а-я]*|резко)/, '');
  if (/\d/.test(rest)) return addFromText(rest, { mealId: m.id, kind: 'extra', evId });
  say('Добавляю в приём от ' + tstr(m.ts) + '. Что съел?', true, 'Что съел?');
}
function clockNumber(words) {
  const [a, b] = words;
  if (words.length === 1) return /^\d{1,2}$/.test(a) ? Number(a) : ONES[a];
  if (words.length === 2 && ONES[a] >= 20 && ONES[a] % 10 === 0 && ONES[b] >= 1 && ONES[b] <= 9) return ONES[a] + ONES[b];
  if (words.length === 2 && a === 'ноль' && ONES[b] < 10) return ONES[b];
}
function injectionTime(raw, originalTs) {
  const now = new Date();
  const phrase = raw.toLowerCase().replace(/ё/g, 'е').trim().replace(/[.!?]+$/, '');
  const day = phrase.match(/(?:^|\s)(позавчера|вчера|сегодня)(?=\s|$)/);
  const parts = (day ? phrase.replace(day[0], ' ') : phrase).trim().split(/\s+(?:в|на)\s+/);
  if (parts.length === 1 && originalTs == null && !day) return { ts: now.getTime(), dose: phrase };
  if (parts.length !== 2) throw Error('Укажи время, например «в 12:35».');
  const time = parts[1].trim().replace(/\s+час(?:а|ов)?(?=\s|$)/, ' ').replace(/\s+минут(?:а|ы|у)?$/, '').trim();
  const words = time.replace(/\s*[:.]\s*/g, ' ').split(/\s+/);
  const clocks = [];
  for (let split = 1; split < words.length; split++) {
    const h = clockNumber(words.slice(0, split)), mi = clockNumber(words.slice(split));
    if (h >= 0 && h < 24 && mi >= 0 && mi < 60) clocks.push([h, mi]);
  }
  const whole = clockNumber(words);
  const clock = whole >= 0 && whole < 24 ? [whole, 0] : clocks.length === 1 ? clocks[0] : null;
  if (!clock) throw Error('Не удалось разобрать время. Повтори часы и минуты.');
  const d = new Date(day || originalTs == null ? now.getTime() : originalTs);
  if (day) d.setDate(d.getDate() - ({ сегодня: 0, вчера: 1, позавчера: 2 }[day[1]]));
  d.setHours(clock[0], clock[1], 0, 0);
  if (d.getTime() > now.getTime()) throw Error('Указанное время ещё не наступило. Уточни день и время.');
  return { ts: d.getTime(), dose: parts[0] };
}
function insulinCmd(raw) {
  let entry;
  try { entry = injectionTime(raw); } catch (e) { return say(e.message); }
  const t = norm(entry.dose).replace(/пол единиц[а-я]*/, '0.5').replace(/(\d+) с половиной/, '$1.5');
  const amounts = t.match(/\d+(?:\.\d+)?/g) || [];
  if (amounts.length !== 1 || /[-−]|минус/.test(entry.dose) || /\d\.\d{4,}/.test(t) || !(Number(amounts[0]) > 0)) return say('Уточни дозу в единицах. Запись не добавлена.');
  const u = Number(amounts[0]), ts = entry.ts;
  let m = targetMeal();
  const extra = /подкол|докол|еще|доп|сверх/.test(t) || (m && m.given != null);
  if (!m) { m = mkMeal(ts); m.injectionOnly = true; }
  if (extra || m.injectionOnly) {
    let id = Date.now();
    while (m.extras.some(e => e.id === id)) id++;
    const event = {id,kind:'insulin',ts,units:u};
    m.extras.push(event);
    rememberStep('Подколка ' + unitsText(u) + ' ед · ' + tstr(ts),
      () => S.meals.includes(m) && m.extras.includes(event), () => {
        m.extras = m.extras.filter(e => e !== event);
        if (m.injectionOnly && !m.extras.length) S.meals = S.meals.filter(x => x !== m);
      });
  } else recordPrimary(m,u,ts);
  save();
  acknowledge('Записано: ' + unitsText(u) + ' ед., ' + dstr(ts) + ' в ' + tstr(ts) + '.');
}
function insTimeCmd(raw) {
  const m = targetMeal(), extra = /подкол/.test(raw.toLowerCase());
  const event = m && extra && m.extras.filter(e => e.kind === 'insulin').slice(-1)[0];
  if (!m || (extra ? !event : m.given == null)) return say('Такой записи нет. Выбери нужную запись в истории.');
  let entry;
  try { entry = injectionTime(raw, extra ? event.ts : (m.givenTs || m.ts)); } catch (e) { return say(e.message); }
  if (extra) editExtraInsulin(m,event,event.units,entry.ts);
  else recordPrimary(m,m.given,entry.ts);
  save();
  acknowledge('Время ' + (extra ? 'подколки' : 'укола') + ' исправлено: ' + dstr(entry.ts) + ' в ' + tstr(entry.ts) + '.');
}
function finishCmd() {
  const m = curMeal();
  if (!m) return say('Нет открытого приёма.');
  S.mode = null; S.extra = null; save();
  const T = totals(m);
  acknowledge('Приём завершён. Всего ' + fmt(T.total) + ' у. Доза ' + fmt(T.dosePlan) + ' ед. ' + followUpLabel(m));
}
async function sugarCmd() {
  try { const e = await nsLatest(); if (!e) return say('Нет данных.'); say('Сахар ' + fmt(e.v) + ' ' + (ARR[e.dir] || '') + ', ' + bgState(e.v) + ' (' + tstr(e.ts) + ').'); }
  catch (err) { say('Nightscout недоступен.'); }
}
const SEARCH_STOP = new Set(['найди','найти','поиск','искать','покажи','историю','история','по','когда','ел','ела','съел','съела','приемы','пищи','за','прием','еще','все','где']);
function searchCmd(t) {
  const words = t.split(' ').filter(w => w && !SEARCH_STOP.has(w) && !STOP.has(w));
  S.tab = 'hist'; S.q = words.join(' '); save();
  if (!words.length) return say('История приёмов пищи.');
  const hits = S.meals.filter(m => mealHas(m, words)).sort((a, b) => b.ts - a.ts);
  if (!hits.length) return say('«' + S.q + '» не встречалось.');
  const m = hits[0], T = totals(m);
  const it = m.items.concat(...m.extras.filter(e => e.items).map(e => e.items)).find(i => norm(i.name).split(' ').some(b => words.some(a => wmatch(a, b))));
  say('Нашёл ' + hits.length + ' раз. Последний: ' + dstr(m.ts) + ' ' + tstr(m.ts) + ', ' + (it ? fmtg(it.grams) + ' г, ' : '') + 'всего ' + fmt(T.total) + ' у, доза ' + fmt(m.given != null ? m.given : T.dosePlan) + ' ед. Сахар до ' + fmt(m.bg0 && m.bg0.v) + ', через ' + S.settings.delay / 60 + ' ч ' + fmt(m.bg2 && m.bg2.v) + '.');
}
