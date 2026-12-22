'use strict';
let PAST = false;
const expandedPanels = new Map();
function compactPanel(key, title, total, body, openByDefault = false) {
  const open = expandedPanels.has(key) ? expandedPanels.get(key) : openByDefault;
  return '<details class="card compact" data-panel="' + esc(key) + '"' + (open ? ' open' : '') +
    '><summary><span>' + esc(title) + '</span>' +
    (total ? '<span class="panel-total">' + esc(total) + '</span>' : '') +
    '</summary><div class="panel-content">' + body + '</div></details>';
}
function rememberPanels(scope) {
  scope.querySelectorAll('details[data-panel]').forEach(p => expandedPanels.set(p.dataset.panel, p.open));
}
document.addEventListener('toggle', e => {
  if (e.target.isConnected && e.target.matches('details[data-panel]')) {
    expandedPanels.set(e.target.dataset.panel, e.target.open);
  }
}, true);
function compactTotal(carbs, insulin) {
  return fmtg(carbs) + ' г угл.' + (insulin ? ' · ' + unitsText(insulin) + ' ед введено' : '');
}
let UPD = null, UPDMSG = '';
const appVer = () => (window.Android && Android.appVersion) ? Android.appVersion() : 'веб';
window.onUpdate = (code, url) => { UPD = { code, url }; UPDMSG = 'Доступна версия ' + code; render(); };
window.onUpdateMsg = m => { UPDMSG = m; $('#say').textContent = m; render(); };
function renderUpd() {
  const u = $('#upd'); if (!u) return;
  if (UPD) { u.style.display = 'block'; u.innerHTML = 'Доступна новая версия (' + UPD.code + '). <button class="btn" data-act="doupd">Обновить</button>'; }
  else u.style.display = 'none';
}
function checkUpdate(manual) {
  if (window.Android && Android.checkUpdate) Android.checkUpdate(!!manual, false);
  else if (manual) { UPDMSG = 'Обновление работает только в приложении'; render(); }
}
function updateNow() {
  if (window.Android && Android.checkUpdate) { UPDMSG = 'Проверяю обновление…'; $('#say').textContent = UPDMSG; Android.checkUpdate(true, true); }
  else $('#say').textContent = 'Обновление работает только в приложении';
}
function setupHint() {
  const miss = [];
  if (!S.settings.url) miss.push('адрес и токен Nightscout');
  if (!ZORDER.some(z => S.settings.ratio[z] > 0)) miss.push('коэффициенты (г на 1 ед)');
  return miss.length ? '<div class="card"><h3>Нужна настройка</h3><div>Открой ⚙ и укажи: ' + miss.join(', ') + '. Без этого доза и сахар не считаются.</div></div>' : '';
}

/* ===== карточка приёма ===== */
function extraEditor(m, e) {
  return '<div class="ex"><div class="row injection">💉 Подколка<input type="datetime-local" aria-label="Дата и время подколки" id="et-' + m.id + '-' + e.id + '" value="' + dtLocal(e.ts) + '"><input aria-label="Доза подколки в единицах" id="eu-' + m.id + '-' + e.id + '" inputmode="decimal" value="' + unitsText(e.units) + '" style="max-width:70px"><button class="btn g" style="flex:0 0 auto" data-act="saveex" data-id="' + m.id + '" data-k="' + e.id + '" aria-label="Сохранить подколку">Сохранить</button><button class="x" data-act="delex" data-id="' + m.id + '" data-k="' + e.id + '">✕</button></div><div class="muted">Сахар при подколке: ' + bgTxt(extraBg(e)) + '</div></div>';
}
function followUpLabel(m) {
  const due = followUpAt(m);
  if (due == null) return 'Отсчёт начнётся после записи основного укола.';
  return 'Контроль через ' + S.settings.delay/60 + ' ч после укола · ' +
    (dkey(due) === dkey(m.ts) ? '' : dstr(due) + ' ') + tstr(due);
}
function mealCard(m, edit, latest = false) {
  if (m.injectionOnly) return '<div class="card"><h3>Подколки</h3>' + m.extras.map(e => extraEditor(m, e)).join('') + '</div>';
  const T = totals(m);
  const rows = m.items.map((i, k) => '<tr><td>' + esc(cap(i.name)) + tailPencil(m, i, k) + '</td><td class="n">' + (i.left > 0 ? fmtg(i.grams) + '→' + fmtg(i.grams - i.left) : fmtg(i.grams)) + ' г</td><td class="n">' + fmt(itemEaten(i)) + (i.left > 0 ? ' <s class="muted">' + fmt(itemPlan(i)) + '</s>' : '') + '</td>' + (edit ? '<td class="n"><button class="x" data-act="delitem" data-id="' + m.id + '" data-k="' + k + '">✕</button></td>' : '') + '</tr>').join('');
  let h = '<div class="card"><h3>' + dstr(m.ts) + ' ' + tstr(m.ts) + ' · ' + (m.injectionOnly ? 'Инсулин' : ZN[m.zone]) + '</h3>';
  h += '<div class="scroll"><table><tr><th>Продукт</th><th class="n">Вес</th><th class="n">Углев., г</th>' + (edit ? '<th></th>' : '') + '</tr>' + (rows || '<tr><td colspan="4" class="muted">пока пусто</td></tr>') + '</table></div>';
  h += '<div class="dose"><div>Углеводов в приёме: <span class="big">' + fmt(T.eat) + '</span> г' + (T.eat !== T.plan ? ' <span class="muted">(план ' + fmt(T.plan) + ')</span>' : '') + '</div>';
  h += '<div>Инсулин по расчёту: <span class="big">' + fmt(T.dosePlan) + '</span> ед ' + (ratioOf(m) ? '<span class="muted">(1 ед на ' + ratioOf(m) + ' г)</span>' : '<span class="lo">задай коэффициент в ⚙</span>') + '</div>';
  if (T.eat !== T.plan) h += '<div>По съеденному: <b>' + fmt(T.doseEat) + '</b> ед</div>';
  if (m.given != null) h += '<div>Введено: <b>' + unitsText(m.given) + '</b> ед' + (m.givenTs ? ' <span class="muted">в ' + tstr(m.givenTs) + '</span>' : '') + '</div>';
  h += '</div>';
  if (latest) {
    const key = 'meal-details-' + m.id;
    const hint = m.given != null ? unitsText(m.given) + ' ед' + (m.givenTs ? ' · ' + tstr(m.givenTs) : '') : 'Не записан';
    h += '<details class="latest-details" data-panel="' + key + '"' + (expandedPanels.get(key) ? ' open' : '') +
      '><summary><span>Основной укол</span><span class="latest-details-hint">' + hint + '</span></summary>' +
      '<div class="latest-detail-body"><div class="latest-fields"><label>Введено, ед<input id="gu-' + m.id +
      '" inputmode="decimal" placeholder="Ед." value="' + (m.given != null ? unitsText(m.given) : '') +
      '"></label><label>Время укола (пусто — сейчас)<input type="datetime-local" id="gt-' + m.id + '" value="' +
      (m.givenTs ? dtLocal(m.givenTs) : '') + '"></label></div>' +
      '<button class="btn latest-save" type="button" data-act="savegiven" data-id="' + m.id + '">Сохранить укол</button>';
  } else if (!m.injectionOnly && (edit || m.given != null)) h += '<label>Основной укол · пустое время — сейчас</label><div class="row time-edit" style="align-items:center"><input id="gu-' + m.id + '" inputmode="decimal" placeholder="введено, ед" value="' + (m.given != null ? unitsText(m.given) : '') + '" style="max-width:90px"><input type="datetime-local" id="gt-' + m.id + '" value="' + (m.givenTs ? dtLocal(m.givenTs) : '') + '"><button class="btn g" style="flex:0 0 auto" data-act="savegiven" data-id="' + m.id + '">💉 Сохранить</button></div>';
  m.extras.forEach(e => {
    if (e.kind === 'food' && e.items.length) {
      const items = e.items.map((item, index) =>
        '<li><span>' + esc(cap(item.name)) + ' · ' + fmtg(item.grams) + ' г' +
        (item.left > 0 ? ' (съедено ' + fmtg(item.grams - item.left) + ' г)' : '') +
        tailPencil(m, item, index, e.id) + '</span><button class="remove-food" data-act="delexfood" data-id="' + m.id +
        '" data-k="' + e.id + '" data-index="' + index + '">Удалить</button></li>');
      h += '<div class="ex"><b>Доп. еда · ' + tstr(e.ts) + '</b><ul class="extra-food">' +
        items.join('') + '</ul>Углеводы · ' + fmt(evCarbs(e)) + ' г</div>';
    }
    if (e.kind === 'insulin') h += extraEditor(m, e);
  });
  if (m.extras.length) h += '<div>Всего углеводов с добавками: <b>' + fmt(T.total) + '</b> г</div>';
  const b0 = primaryBg(m), b2 = m.bg2;
  h += '<div style="margin-top:6px">Сахар при основном уколе: <b class="' + (b0 && b0.v != null ? bgCls(b0.v) : '') + '">' + bgTxt(b0) + '</b></div>';
  if (m.bg0 && m.bg0.v != null) h += '<div class="muted">Старый замер при еде: ' + fmt(m.bg0.v) + '</div>';
  const due = followUpAt(m);
  if (due != null || b2) {
    const historical = b2 && (due == null || (b2.ts && Math.abs(b2.ts-due) > 20*60000));
    const title = historical ? 'Сохранённый замер' : followUpLabel(m);
    const value = b2 ? bgTxt(b2) : due > Date.now() ? 'ожидается' : 'нет показаний';
    h += '<div>' + title + ' · <b class="' + (b2 && b2.v != null ? bgCls(b2.v) : '') + '">' + value + '</b>' +
      (b0 && b2 && b0.v != null && b2.v != null ? ' · Δ ' + (b2.v >= b0.v ? '+' : '') + fmt(b2.v - b0.v) : '') + '</div>';
  } else h += '<div class="muted">' + followUpLabel(m) + '</div>';
  if (latest) {
    h += '<div class="latest-time"><label>Дата и время приёма<input type="datetime-local" id="tm-' + m.id +
      '" value="' + dtLocal(m.ts) + '"></label>' +
      '<button class="btn latest-secondary" type="button" data-act="settime" data-id="' + m.id + '">Сменить время</button></div>' +
      '<div class="latest-actions"><button class="btn latest-secondary" type="button" data-act="finish">Завершить приём</button>' +
      '<button class="btn latest-danger" type="button" data-act="delmeal" data-id="' + m.id + '">Удалить приём</button></div></div></details>';
  } else if (edit && !m.injectionOnly) {
    h += '<div class="row time-edit" style="margin-top:6px"><input type="datetime-local" id="tm-' + m.id + '" value="' + dtLocal(m.ts) + '"><button class="btn g" style="flex:0 0 auto" data-act="settime" data-id="' + m.id + '">Сменить время</button></div>';
    h += '<div><button class="btn g" data-act="finish">Завершить приём</button><button class="btn g" data-act="delmeal" data-id="' + m.id + '">Удалить приём</button></div>';
  }
  return h + '</div>';
}
function pastForm() {
  return '<div class="card"><h3>Приём за прошлое время</h3><label>Дата и время</label><input type="datetime-local" id="pm-dt" value="' + dtLocal(Date.now() - 3600000) + '">' +
    '<label>Что ел (по строке или через запятую): картошка 100 г</label><textarea id="pm-food" rows="3"></textarea>' +
    '<div class="row"><div><label>Введено инсулина, ед (если помнишь)</label><input id="pm-ins" inputmode="decimal"></div><div><label>Сахар при уколе (если нет в Nightscout)</label><input id="pm-bg0" inputmode="decimal"></div></div>' +
    '<label>Время основного укола (пусто — время прошлого приёма)</label><input id="pm-injection" type="datetime-local">' +
    '<label>Сахар через ' + S.settings.delay / 60 + ' ч после укола (если нет в Nightscout)</label><input id="pm-bg2" inputmode="decimal">' +
    '<div id="pm-err" class="lo"></div><button class="btn" data-act="pastsave">Сохранить приём</button></div>';
}
function zoneBanner() {
  const z = lastCompletedZone(), A = analyze(z);
  if (!A.total) return '';
  return compactPanel('zone-summary', 'Итог части суток: ' + ZN[z], 'Приёмов: ' + A.total,
    '<div class="muted">' + esc(A.text) + '</div><button class="btn g" data-act="tab" data-id="an">Анализ</button>');
}
function viewMeal() {
  const m = curMeal() || lastMeal();
  let h = '<button class="btn g" data-act="pasttoggle">' + (PAST ? '✕ Закрыть' : '＋ Приём за прошлое время') + '</button>';
  if (PAST) h += pastForm();
  h += setupHint();
  h += zoneBanner();
  if (!m) return h;
  const T = totals(m);
  const title = S.mode === 'extra' ? 'Добавка к предыдущему приёму' : S.mode === 'meal' ? 'Текущий приём' : 'Последний приём';
  const caption = '<p class="muted meal-caption">Расчёт дозы — по заданным в настройках коэффициентам. Сверяй с рекомендациями врача.</p>';
  const total = compactTotal(T.total, (m.given || 0) + T.exI);
  if (!S.mode) {
    return h + '<section class="card latest-meal" aria-labelledby="latest-meal-title"><div class="latest-meal-heading">' +
      '<h2 id="latest-meal-title">Последний приём</h2><span class="panel-total">' + total + '</span></div>' +
      mealCard(m, true, true) + caption + '</section>';
  }
  return h + compactPanel('meal-' + m.id, title, total, mealCard(m, true) + caption, true);
}

/* ===== сутки ===== */
let dayGraph = false, graphFocus = null;
function graphEventId(row) {
  return row.type + '-' + row.m.id + (row.e ? '-' + row.e.id : '');
}
function graphTimeLink(row) {
  return '<button class="graph-link" data-act="graphevent" data-id="' + esc(graphEventId(row)) +
    '" aria-label="Показать на графике в ' + tstr(row.ts) + '">' + tstr(row.ts) + ' ↗</button>';
}
function viewDay() {
  const key = S.day || dkey(Date.now()), D = dayData(key);
  let h = '<div class="row" style="align-items:center"><button class="btn g" style="flex:0 0 48px" data-act="dayshift" data-id="-1">‹</button><input type="date" id="dayin" value="' + key + '"><button class="btn g" style="flex:0 0 48px" data-act="dayshift" data-id="1">›</button></div>';
  h += '<div class="periods day-tabs"><button data-act="dayview" data-id="summary" aria-pressed="' + !dayGraph + '">Сводка</button><button data-act="dayview" data-id="graph" aria-pressed="' + dayGraph + '">График за сутки</button></div>';
  if (dayGraph) return h + '<section class="card"><h3>Глюкоза · ммоль/л</h3><div id="graph-selection"></div><canvas id="glucose-chart" aria-label="График глюкозы за сутки"></canvas><div class="muted">🍽️ Приём пищи · 💉 Подколка · 🍬 Доп. еда<br> жёлтый выше 10 · красный ниже 3,9</div><p class="muted">Меняй масштаб двумя пальцами. Сдвигай график одним.</p><div id="graph-status" role="status"></div></section>';
  h += '<div class="card"><h3>Итого за сутки</h3><div class="dose"><div>Углеводов: <span class="big">' + fmt(D.carbs) + '</span> г (приёмов: ' + D.n + ')</div>' +
    '<div>Инсулин введено: <span class="big">' + unitsText(D.insRec + D.exIns) + '</span> ед' + (D.exIns ? ' <span class="muted">(в т.ч. доп. ' + unitsText(D.exIns) + ')</span>' : '') + '</div>' +
    (D.insPlanOnly ? '<div class="muted">Без записи «введено»: по расчёту ' + fmt(D.insPlanOnly) + ' ед</div>' : '') +
    '<div>Средний сахар: <b>' + fmt(D.avgBg) + '</b></div></div>' +
    '<table><tr><th>Часть суток</th><th class="n">Углев.</th><th class="n">Инсулин</th></tr>' + ZORDER.map(z => '<tr><td>' + ZN[z] + '</td><td class="n">' + fmt(D.zones[z].carbs) + '</td><td class="n">' + unitsText(D.zones[z].ins) + '</td></tr>').join('') + '</table></div>';
  h += '<div class="card"><h3>Хронология</h3><div><table class="timeline"><tr><th>Время</th><th>Что</th><th class="n">Углев.</th><th class="n">Инсулин, ед</th><th class="n">Сахар</th></tr>';
  if (!D.rows.length) h += '<tr><td colspan="5" class="muted">В этот день записей нет</td></tr>';
  D.rows.forEach(r => {
    if (r.type === 'meal') {
      const m = r.m;
      h += '<tr><td>' + graphTimeLink(r) + '</td><td>🍽 ' + esc(m.items.map(i => cap(i.name) + ' ' + fmtg(i.grams - (i.left || 0)) + ' г').join(', ')) + '<br><button class="remove-meal" data-act="delmeal" data-id="' + esc(m.id) + '" aria-label="Удалить приём пищи в ' + tstr(m.ts) + '">Удалить</button></td><td class="n">' + fmt(r.T.eat) + '</td><td class="n">' + (m.given != null ? '💉 ' + unitsText(m.given) + (m.givenTs ? '<br><span class="muted">' + tstr(m.givenTs) + '</span>' : '') : '<span class="muted">расч. ' + fmt(r.T.doseEat) + '</span>') + '</td><td class="n">' + fmt(primaryBg(m)?.v) + '→' + fmt(m.bg2 && m.bg2.v) + '</td></tr>';
    } else if (r.type === 'xfood') h += '<tr><td>' + graphTimeLink(r) + '</td><td>➕ доп. еда: ' + esc(r.e.items.map(i => cap(i.name) + ' ' + fmtg(i.grams) + ' г').join(', ')) + '</td><td class="n">' + fmt(r.c) + '</td><td></td><td></td></tr>';
    else h += '<tr><td>' + graphTimeLink(r) + '</td><td>💉 доп. инсулин</td><td></td><td class="n">' + unitsText(r.e.units) + '</td><td class="n">' + fmt(extraBg(r.e)?.v) + '</td></tr>';
  });
  h += '</table></div></div>';
  const days = allDays().map(key => ({ key, data: dayData(key) }));
  const allCarbs = days.reduce((sum, d) => sum + d.data.carbs, 0);
  const allIns = days.reduce((sum, d) => sum + d.data.insRec + d.data.exIns, 0);
  const allBody = '<div class="scroll"><table><tr><th>День</th><th class="n">Приёмов</th><th class="n">Углев.</th><th class="n">Инсулин</th></tr>' +
    days.map(({ key: k, data: d }) => { return '<tr data-act="goday" data-id="' + k + '"><td>' + k.split('-').reverse().join('.') + '</td><td class="n">' + d.n + '</td><td class="n">' + fmt(d.carbs) + '</td><td class="n">' + unitsText(d.insRec + d.exIns) + '</td></tr>'; }).join('') +
    '</table></div><button class="btn" data-act="exp" data-id="meals">Приёмы в Excel</button><button class="btn g" data-act="exp" data-id="days">По дням в Excel</button>';
  return h + compactPanel('all-days', 'Все дни', 'Дней: ' + days.length + ' · ' + compactTotal(allCarbs, allIns), allBody);
}

/* ===== история и поиск ===== */
function prodStats(words) {
  const hits = S.meals.filter(m => mealHas(m, words));
  if (!hits.length) return '';
  const match = i => words.every(a => norm(i.name).split(' ').some(b => wmatch(a, b)));
  const g = [], c = [], d = [], b0 = [], b2 = [], dl = [];
  hits.forEach(m => {
    m.items.filter(match).forEach(i => { g.push(i.grams - (i.left || 0)); c.push(itemEaten(i)); });
    { const dv = m.given != null ? m.given : totals(m).dosePlan; if (dv != null) d.push(dv); }
    const initial = primaryBg(m); if (initial) b0.push(initial.v); if (m.bg2 && m.bg2.v != null) b2.push(m.bg2.v);
    if (initial && m.bg2 && m.bg2.v != null) dl.push(m.bg2.v - initial.v);
  });
  return '<div class="card"><h3>Статистика: «' + esc(words.join(' ')) + '»</h3><div>Приёмов: <b>' + hits.length + '</b></div><div>Средний вес: <b>' + fmtg(avg(g)) + ' г</b>, углеводов: <b>' + fmt(avg(c)) + '</b></div><div>Средняя доза за приём: <b>' + fmt(avg(d)) + ' ед</b></div><div>Сахар при уколе → через ' + S.settings.delay / 60 + ' ч: <b>' + fmt(avg(b0)) + ' → ' + fmt(avg(b2)) + '</b>' + (dl.length ? ' (Δ ' + (avg(dl) >= 0 ? '+' : '') + fmt(avg(dl)) + ')' : '') + '</div></div>';
}
function histList() {
  const w = norm(S.q || '').split(' ').filter(Boolean);
  const a = S.meals.slice().sort((x, y) => y.ts - x.ts).filter(m => !w.length || mealHas(m, w));
  const groups = new Map();
  a.forEach(m => {
    const key = dkey(m.ts);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  });
  const panels = Array.from(groups, ([key, meals]) => {
    let carbs = 0, insulin = 0;
    const body = meals.map(m => {
      const T = totals(m);
      carbs += T.total;
      insulin += (m.given || 0) + T.exI;
      return mealCard(m, false) + '<div class="history-actions"><button class="btn g" data-act="goday" data-id="' + key +
        '">День</button><button class="btn g" data-act="delmeal" data-id="' + esc(m.id) + '">Удалить</button></div>';
    }).join('');
    return compactPanel((w.length ? 'search-day-' : 'history-day-') + key, key.split('-').reverse().join('.'),
      'Приёмов: ' + meals.filter(m => !m.injectionOnly).length + ' · ' + compactTotal(carbs, insulin), body, !!w.length);
  });
  return (w.length ? prodStats(w) : '') + (panels.length ? panels.join('') : '<p class="muted">Ничего нет.</p>');
}
function viewHist() { return '<button class="btn" type="button" data-act="exp" data-id="history">Вся история в Excel</button><div class="muted">Все записи за все дни, независимо от поиска.</div><input id="hq" placeholder="Поиск по продукту, например: булочка" value="' + esc(S.q || '') + '"><div id="hlist">' + histList() + '</div>'; }

/* ===== продукты ===== */
function tailDuration(minutes) {
  return minutes == null ? '' : pad(Math.floor(minutes/60)) + ':' + pad(minutes%60);
}
function parseTailDuration(text) {
  if (!text.trim()) return null;
  const match = text.trim().match(/^(\d+):([0-5]\d)$/);
  const minutes = match && Number(match[1])*60 + Number(match[2]);
  if (!minutes || minutes*60000 > MAX_TAIL_DELAY) throw Error('Укажи интервал в часах и минутах, например 02:30.');
  return minutes;
}
function foodsList() {
  const f = norm($('#ff') ? $('#ff').value : '');
  const a = S.foods.map((x, k) => ({ x, k })).filter(o => !f || foodNames(o.x).some(n => norm(n).includes(f)));
  const rows = a.map(({x,k}) => {
    const aliases = (x.alias || []).length ? '<br><span class="muted">' + esc(x.alias.join(', ')) + '</span>' : '';
    const cells = [x.c100,x.p100,x.f100].map(value =>
      '<td class="n">' + (value == null ? '—' : String(value).replace('.', ',')) + '</td>').join('');
    return '<tr data-act="foodpick" data-k="' + k + '"><td>' + esc(cap(x.name)) + aliases + '</td>' + cells +
      '<td class="n">' + (tailDuration(x.tailMinutes) || '—') + '</td>' +
      '<td><button class="x" data-act="fooddel" data-k="' + k + '" aria-label="Удалить продукт">✕</button></td></tr>';
  });
  return '<table class="nutrients"><tr><th>Продукт</th><th>Углев.</th><th>Белки</th><th>Жиры</th><th>Хвост</th><th></th></tr>' +
    rows.join('') + '</table>' + (rows.length ? '' : '<p class="muted">Пусто.</p>');
}
function nutrient(text, required = false) {
  if (!text.trim() && !required) return null;
  if (!/^\d+(?:[.,]\d+)?$/.test(text.trim())) throw Error('Укажи число от 0 до 100.');
  const value = Number(text.trim().replace(',', '.'));
  if (value > 100) throw Error('Укажи число от 0 до 100.');
  return value;
}
function parseFoodLine(line) {
  const fields = line.split(/[;\t]/).map(s => s.trim());
  if (fields.length === 1) {
    const match = line.match(/^(.+?)[\s:]+(\d+(?:[.,]\d+)?)$/);
    if (!match) throw Error('Укажи название и углеводы.');
    fields.splice(0,1,match[1],match[2]);
  }
  if (!norm(fields[0]) || fields.length > 5) throw Error('Проверь формат строки.');
  const food = {name:fields[0].toLowerCase(), c100:nutrient(fields[1],true)};
  if (fields.length >= 3) food.p100 = nutrient(fields[2]);
  if (fields.length >= 4) food.f100 = nutrient(fields[3]);
  if (fields.length === 5) food.tailMinutes = parseTailDuration(fields[4]);
  return food;
}
function viewFoods() {
  return '<div class="card"><h3>Добавить / изменить</h3><input id="fn" placeholder="Название"><label>Состав на 100 г продукта</label><div class="row"><label>Углеводы, г<input id="fc" inputmode="decimal" required></label><label>Белки, г<input id="fp" inputmode="decimal"></label><label>Жиры, г<input id="ffat" inputmode="decimal"></label></div><label>Хвост после еды, ч:мин<input id="ftail" placeholder="Например, 02:30"></label><div id="food-error" class="lo" role="alert"></div><input id="fa" placeholder="Другие названия через запятую (гречка, пюре)"><button class="btn" data-act="foodsave">Сохранить</button></div>' +
    compactPanel('foods-list', 'Список продуктов', 'Продуктов: ' + S.foods.length,
      '<button class="btn g" data-act="exp" data-id="foods">Продукты в Excel</button><input id="ff" placeholder="Фильтр"><div class="muted">Граммы на 100 г продукта</div><div class="scroll" id="flist">' + foodsList() + '</div>') +
    compactPanel('foods-bulk', 'Вставить список', '',
      '<label for="fbulk">Название; углеводы; белки; жиры; хвост (ч:мин)</label><textarea id="fbulk" rows="4" placeholder="Продукт;18;2;0,5;02:30"></textarea><div id="bulk-error" class="lo" role="alert"></div><button class="btn g" data-act="foodbulk">Загрузить список</button>');
}

/* ===== анализ ===== */
function viewAn() {
  const st = S.settings;
  const periods = [[1, '1 день'], [3, '3 дня'], [7, 'Неделя'], [30, 'Месяц']];
  const buttons = periods.map(([days, label]) => '<button data-act="period" data-id="' + days +
    '" aria-pressed="' + (days === st.anDays) + '">' + label + '</button>').join('');
  let h = '<div class="card"><h3>Период анализа</h3><div class="periods">' + buttons + '</div><div class="muted">Оценка по приёмам за последние ' + st.anDays + ' дн. Берутся приёмы с сахаром через ' + st.delay / 60 + ' ч, без доп. еды и доп. инсулина. Целевой сахар ' + st.low + '–' + st.high + '. Это статистическая подсказка, а не назначение: любые изменения коэффициентов согласуй с врачом и вноси вручную в настройках.</div></div>';
  ZORDER.forEach(z => {
    const A = analyze(z);
    h += '<div class="card"><h3>' + cap(ZN[z]) + ' · сейчас 1 ед на ' + fmtg(A.cur) + ' г</h3>';
    h += '<div>Приёмов в выборке: <b>' + A.n + '</b> из ' + A.total + (A.n ? ' · в цели ' + A.ok + ', ниже ' + A.lo + ', выше ' + A.hi : '') + '</div>';
    if (A.avgDelta != null) h += '<div>Средний сдвиг сахара за ' + st.delay / 60 + ' ч: <b>' + (A.avgDelta >= 0 ? '+' : '') + fmt(A.avgDelta) + '</b></div>';
    if (A.med != null) h += '<div>В цели были приёмы с ~<b>' + fmtg(A.med) + ' г</b> на 1 ед (медиана)</div>';
    h += '<div class="dose">' + esc(A.text) + '</div></div>';
  });
  return h;
}

/* ===== настройки ===== */
function decodeBackup(text) {
  const file = JSON.parse(text);
  if (!file || file.format !== 'diabet-diary' || file.version !== 1) throw Error('Выбери JSON-копию, сохранённую в дневнике.');
  const d = file.data;
  const number = Number.isFinite, optional = n => n == null || number(n);
  const tailIds = new Set();
  const items = a => Array.isArray(a) && a.every(i => {
    if (!i || typeof i.name !== 'string' || !number(i.grams) || !number(i.c100) || !optional(i.left)) return false;
    if (i.tailReminder == null) return true;
    if (!validTailReminder(i.tailReminder) || tailIds.has(i.tailReminder.id)) return false;
    tailIds.add(i.tailReminder.id);
    if (i.tailReminder.at <= Date.now()) delete i.tailReminder;
    return true;
  });
  const bg = b => b == null || (typeof b === 'object' && optional(b.v) && optional(b.ts) &&
    (b.dir == null || typeof b.dir === 'string'));
  const event = e => e && Number.isSafeInteger(e.id) && number(e.ts) &&
    (e.kind === 'insulin' ? number(e.units) && bg(e.injectionBg) && optional(e.injectionBg?.at) : e.kind === 'food' && items(e.items));
  const meal = m => m && Number.isSafeInteger(m.id) && number(m.ts) && ZORDER.includes(m.zone) &&
    optional(m.ratio) && optional(m.given) && optional(m.givenTs) && bg(m.bg0) && bg(m.bg2) && bg(m.injectionBg) && optional(m.injectionBg?.at) &&
    items(m.items) && Array.isArray(m.extras) && m.extras.every(event);
  const food = f => f && typeof f.id === 'string' && typeof f.name === 'string' && number(f.c100) && optional(f.p100) && optional(f.f100) &&
    (f.tailMinutes == null || (Number.isInteger(f.tailMinutes) && f.tailMinutes > 0 && f.tailMinutes*60000 <= MAX_TAIL_DELAY)) &&
    (f.alias == null || (Array.isArray(f.alias) && f.alias.every(a => typeof a === 'string')));
  const state = DEF();
  if (!d || !Array.isArray(d.meals) || !d.meals.every(meal) ||
      !Array.isArray(d.foods) || !d.foods.every(food) || !d.settings ||
      !d.settings.ratio || !d.settings.zones) throw Error('Файл содержит повреждённые записи.');
  const settings = mergeDef(state.settings, d.settings);
  if (typeof settings.alerts.low !== 'string' || typeof settings.alerts.high !== 'string' ||
      typeof settings.alerts.rapid !== 'boolean') throw Error('Повреждены настройки уведомлений.');
  for (const [k,v] of Object.entries(DEF().settings)) {
    if (typeof v === 'string' && typeof settings[k] !== 'string') throw Error('Повреждены настройки.');
    if (typeof v === 'number' && !number(settings[k])) throw Error('Повреждены настройки.');
  }
  if (!ZORDER.every(z => optional(settings.ratio[z])) ||
      !['m','d','e'].every(z => number(settings.zones[z]))) throw Error('Повреждены настройки времени или коэффициенты.');
  state.meals = d.meals; state.foods = d.foods; state.seeded = true;
  if (state.meals.some(m => m.id === d.cur)) {
    state.cur = d.cur;
    if (d.mode === 'meal') state.mode = 'meal';
    if (d.mode === 'extra' && d.extra && d.extra.mealId === d.cur && Number.isSafeInteger(d.extra.evId)) {
      state.mode = 'extra'; state.extra = {mealId:d.cur, evId:d.extra.evId};
    }
  }
  state.tab = 'set';
  return state;
}
window.restoreDiary = text => {
  try {
    const restored = decodeBackup(text);
    const message = 'Заменить текущий дневник данными из файла? Записей в копии: ' +
      restored.meals.length + ', продуктов: ' + restored.foods.length + '. Будут восстановлены настройки Nightscout и будущие напоминания. Мониторинг сахара будет остановлен.';
    if (!confirm(message)) return;
    if (window.Android?.configureGlucoseAlerts) Android.configureGlucoseAlerts(JSON.stringify({enabled:false}));
    writeDiary(restored);
    undoSteps.length = 0;
    S = restored;
    alert('Дневник восстановлен.');
    location.reload();
  } catch (e) { alert('Не удалось восстановить копию. ' + e.message); }
};

function viewSet() {
  const s = S.settings;
  const f = (k, l, v, t) => '<label>' + l + '</label><input data-set="' + k + '"' + (t ? ' type="' + t + '"' : '') + ' value="' + esc(v == null ? '' : v) + '">';
  let h = '<div class="card"><h3>Nightscout</h3>' + f('url', 'Адрес своего сервера (https://…)', s.url, 'url') + f('token', 'Токен доступа Nightscout', s.token, 'password') + f('secret', 'или API-ключ (API_SECRET)', s.secret, 'password') + '<button class="btn" data-act="nstest">Проверить</button></div>';
  h += '<div class="card"><button class="btn g" data-act="tab" data-id="alerts">Открыть уведомления</button></div>';
  h += '<div class="card"><h3>Инсулин: граммов углеводов на 1 ед</h3><div class="row"><div>' + f('ratio.morning', 'Утро', s.ratio.morning) + '</div><div>' + f('ratio.day', 'День', s.ratio.day) + '</div></div><div class="row"><div>' + f('ratio.evening', 'Вечер', s.ratio.evening) + '</div><div>' + f('ratio.night', 'Ночь', s.ratio.night) + '</div></div></div>';
  h += '<div class="card"><h3>Части суток (час начала)</h3><div class="row"><div>' + f('zones.m', 'Утро с', s.zones.m) + '</div><div>' + f('zones.d', 'День с', s.zones.d) + '</div><div>' + f('zones.e', 'Вечер с', s.zones.e) + '</div></div><div class="muted">Ночь — от конца вечера до начала утра.</div></div>';
  h += '<div class="card"><h3>Целевой сахар, ммоль/л</h3><div class="row"><div>' + f('low', 'От', s.low) + '</div><div>' + f('high', 'До', s.high) + '</div></div>' + f('delay', 'Проверка после основного укола, минут', s.delay) + f('dictSilence', 'Диктовка: ждать после последнего слова, сек', s.dictSilence) + '</div>';
  h += '<div class="card"><h3>Голосовые команды</h3><label for="voice-engine">Движок распознавания русского языка</label><select id="voice-engine" data-set="voiceEngine"><option value="auto"' + (s.voiceEngine !== 'vosk' ? ' selected' : '') + '>Авто (Android с локальным резервом)</option><option value="vosk"' + (s.voiceEngine === 'vosk' ? ' selected' : '') + '>Vosk (полностью офлайн)</option></select><p class="muted">Варианты распознавания и числа требуют проверки; Vosk не передаёт голос в интернет.</p></div>';
  h += '<div class="card"><h3>Анализ</h3><div class="row"><div>' + f('anDays', 'За сколько дней', s.anDays) + '</div><div>' + f('anMin', 'Минимум приёмов', s.anMin) + '</div></div></div>';
  h += '<div class="card"><h3>Резервная копия дневника</h3><p>История хранится на этом телефоне. Копия содержит записи, продукты, настройки и ключ Nightscout.</p><button class="btn" data-act="backup">Сохранить копию</button><button class="btn g" data-act="restore">Восстановить из файла</button></div>';
  h += '<div class="card"><h3>Версия</h3><div>Установлена: <b>' + esc(appVer()) + '</b></div><button class="btn" data-act="updnow">⟳ Обновить сейчас</button><div class="muted" style="margin-top:6px">' + esc(UPDMSG) + '</div></div>';
  return h;
}
function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('a', b.dataset.id === S.tab));
  const v = { meal: viewMeal, day: viewDay, hist: viewHist, alerts: alertPanel, foods: viewFoods, an: viewAn, set: viewSet }[S.tab] || viewMeal;
  rememberPanels($('#view'));
  $('#view').innerHTML = v();
  const undo = $('#undo-entry'), step = lastStep();
  undo.disabled = !P && !step;
  undo.textContent = '↶ Шаг назад' + (P ? ' · Уточнение' : step ? ' · ' + step.label : '');
  renderUpd();
  if (S.tab === 'alerts') refreshAlertPanel();
  if (S.tab === 'day' && dayGraph) mountDayGraph(S.day || dkey(Date.now()));
}

/* ===== экспорт ===== */
function mealRow(m) {
  const T = totals(m);
  return { m, T, foods: m.items.map(i => i.name + ' ' + fmtg(i.grams) + (i.left > 0 ? '(−' + fmtg(i.left) + ')' : '') + ' г').join(', '),
    ex: m.extras.filter(e => e.kind === 'food' && e.items.length).map(e => e.items.map(i => i.name + ' ' + fmtg(i.grams) + ' г').join(', ')).join('; ') };
}
/* ===== события ===== */
const numv = s => { const v = String(s).trim().replace(',', '.'); return /^\d+(?:\.\d+)?$/.test(v) ? Number(v) : null; };
async function pastSave() {
  const err = $('#pm-err'), dt = $('#pm-dt').value;
  if (!dt) { err.textContent = 'Укажи дату и время.'; return; }
  const ts = new Date(dt).getTime();
  if (isNaN(ts) || ts > Date.now()) { err.textContent = 'Время должно быть в прошлом.'; return; }
  const r = resolveSegs(splitSegs($('#pm-food').value));
  if (r.errs.length) { err.innerHTML = r.errs.map(esc).join('<br>') + '<br>Добавь продукт на вкладке «Продукты» и повтори.'; return; }
  if (!r.items.length) { err.textContent = 'Напиши, что ел.'; return; }
  const ins = numv($('#pm-ins').value), injection = $('#pm-injection').value;
  const givenTs = injection ? new Date(injection).getTime() : ts;
  if (($('#pm-ins').value.trim() || injection) && (!(ins > 0) || !Number.isFinite(givenTs) || givenTs > Date.now())) {
    err.textContent = 'Проверь дозу и время основного укола.'; return;
  }
  const b0 = numv($('#pm-bg0').value), b2 = numv($('#pm-bg2').value);
  if (($('#pm-bg0').value.trim() && !(b0 > 0)) || ($('#pm-bg2').value.trim() && !(b2 > 0)) ||
      ((b0 != null || b2 != null) && !(ins > 0)) ||
      (b2 != null && givenTs + S.settings.delay*60000 > Date.now())) {
    err.textContent = 'Проверь сахар, дозу и время укола.'; return;
  }
  const m = mkMeal(ts); m.items = r.items;
  if (ins != null) { m.given = ins; m.givenTs = givenTs; }
  if (b0 != null) m.injectionBg = {v:b0, ts:givenTs, at:givenTs, dir:''};
  if (b2 != null) m.bg2 = {v:b2, ts:givenTs + S.settings.delay*60000, dir:''};
  const previous = {cur:S.cur,mode:S.mode,extra:S.extra};
  rememberStep('Прошлый приём · ' + tstr(ts), () => S.meals.includes(m), () => {
    S.meals = S.meals.filter(x => x !== m);
    if (S.cur === m.id) Object.assign(S,previous);
  });
  S.cur = m.id; S.mode = null; S.extra = null; PAST = false; save(); render();
  if (b0 == null) await fetchInjectionBg(m,null,true);
  await fetchFollowUp(m,true);
  render();
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, id = b.dataset.id, k = b.dataset.k;
  if (a === 'undoentry') return undoEntry();
  if (a === 'tab') { S.tab = id; save(); render(); }
  else if (a === 'finish') finishCmd();
  else if (a === 'pasttoggle') { PAST = !PAST; render(); }
  else if (a === 'pastsave') pastSave();
  else if (a === 'settime') {
    const m = S.meals.find(x => String(x.id) === id), v = $('#tm-' + id).value, ts = new Date(v).getTime();
    if (!m || isNaN(ts) || ts > Date.now()) return;
    m.ts = ts; m.zone = zoneOf(ts); m.ratio = S.settings.ratio[m.zone];
    save(); render();
  }
  else if (a === 'delitem') { const m = S.meals.find(x => String(x.id) === id); m.items.splice(+k, 1); save(); render(); }
  else if (a === 'delmeal') {
    const meal = S.meals.find(x => String(x.id) === id);
    if (!meal) return;
    const label = meal.injectionOnly ? 'запись об инсулине' : 'приём пищи';
    const linked = [];
    if (!meal.injectionOnly && meal.given != null) linked.push('основной укол');
    if (!meal.injectionOnly && meal.extras.some(x => x.kind === 'insulin')) linked.push('подколки');
    if (!meal.injectionOnly && meal.extras.some(x => x.kind === 'food')) linked.push('доп. еда');
    if (!confirm('Удалить ' + label + ' за ' + dstr(meal.ts) + ' в ' + tstr(meal.ts) + '?' +
      (linked.length ? '\nВместе с записью удалятся: ' + linked.join(', ') + '.' : ''))) return;
    S.meals = S.meals.filter(x => x !== meal);
    if (String(S.extra?.mealId) === id) { S.extra = null; S.mode = null; }
    if (String(S.cur) === id) { S.cur = null; S.mode = null; }
    save(); render();
  }
  else if (a === 'goday') { S.day = id; S.tab = 'day'; save(); render(); }
  else if (a === 'graphevent') { graphFocus = id; dayGraph = true; render(); $('#view').scrollTop = 0; }
  else if (a === 'dayview') { graphFocus = null; dayGraph = id === 'graph'; render(); }
  else if (a === 'dayshift') { const d = new Date((S.day || dkey(Date.now())) + 'T12:00:00'); d.setDate(d.getDate() + (+id)); S.day = dkey(d.getTime()); save(); render(); }
  else if (a === 'foodsave' || a === 'foodbulk') {
    const bulk = a === 'foodbulk';
    let lineNumber = 0;
    const changes = [];
    try {
      if (bulk) {
        for (const line of $('#fbulk').value.split(/\r?\n/)) {
          lineNumber++;
          if (line.trim()) changes.push(parseFoodLine(line.trim()));
        }
      } else {
        const name = $('#fn').value.trim().toLowerCase();
        if (!norm(name)) throw Error('Укажи название продукта.');
        changes.push({name, c100:nutrient($('#fc').value,true), p100:nutrient($('#fp').value),
          f100:nutrient($('#ffat').value), tailMinutes:parseTailDuration($('#ftail').value), alias:$('#fa').value.split(',').map(s => s.trim()).filter(Boolean)});
      }
    } catch (error) {
      $(bulk ? '#bulk-error' : '#food-error').textContent = (bulk ? 'Строка ' + lineNumber + '. ' : '') + error.message;
      return;
    }
    if (changes.length) rememberFoods();
    for (const change of changes) {
      const current = S.foods.find(x => norm(x.name) === norm(change.name));
      if (current) {
        if (!bulk && $('#fn').dataset.selected !== norm(change.name)) {
          for (const key of ['p100','f100','tailMinutes']) {
            if (change[key] == null) delete change[key];
          }
        }
        Object.assign(current, change);
      }
      else S.foods.push({id:slug(change.name),alias:[],...change});
    }
    S.foods.sort((x,y) => x.name.localeCompare(y.name,'ru'));
    save(); render();
  }
  else if (a === 'foodpick') {
    const f = S.foods[+k];
    $('#fn').value = f.name;
    $('#fn').dataset.selected = norm(f.name);
    $('#ftail').value = tailDuration(f.tailMinutes);
    for (const [selector,value] of [['#fc',f.c100],['#fp',f.p100],['#ffat',f.f100]]) {
      $(selector).value = value == null ? '' : String(value).replace('.', ',');
    }
    $('#fa').value = (f.alias || []).join(', ');
    $('#view').scrollTop = 0;
  }
  else if (a === 'fooddel') { rememberFoods(); S.foods.splice(+k, 1); save(); render(); }
  else if (a === 'exp') exportExcel(id);
  else if (a === 'chkupd') checkUpdate(true);
  else if (a === 'doupd') { updateNow(); }
  else if (a === 'updnow') updateNow();
  else if (a === 'savegiven') {
    const m = S.meals.find(x => String(x.id) === id), u = numv($('#gu-' + id).value);
    if (!m) return;
    const entered = $('#gt-' + id).value;
    let ts = entered ? new Date(entered).getTime() : Date.now();
    if (m.givenTs && dtLocal(m.givenTs) === entered) ts = m.givenTs;
    if (!$('#gu-' + id).value.trim()) recordPrimary(m,null,null);
    else {
      if (!Number.isFinite(u) || u <= 0 || Math.abs(u * 1000 - Math.round(u * 1000)) > 1e-8 || !Number.isFinite(ts) || ts > Date.now()) return say('Проверь дозу и время укола.');
      recordPrimary(m,u,ts);
    }
    save(); render();
  }
  else if (a === 'saveex') {
    const m = S.meals.find(x => String(x.id) === id), ev = m && m.extras.find(x => String(x.id) === k);
    if (!ev) return;
    const u = numv($('#eu-' + id + '-' + k).value), entered = $('#et-' + id + '-' + k).value;
    const ts = dtLocal(ev.ts) === entered ? ev.ts : new Date(entered).getTime();
    if (!Number.isFinite(u) || u <= 0 || Math.abs(u * 1000 - Math.round(u * 1000)) > 1e-8 || !Number.isFinite(ts) || ts > Date.now()) return say('Проверь дозу и время подколки.');
    editExtraInsulin(m,ev,u,ts);
    save(); render();
  }
  else if (a === 'delexfood') {
    const meal = S.meals.find(x => String(x.id) === id);
    const extra = meal && meal.extras.find(x => x.kind === 'food' && String(x.id) === k);
    const index = Number(b.dataset.index);
    if (!extra || !Number.isInteger(index) || !extra.items[index]) return;
    extra.items.splice(index, 1);
    if (!extra.items.length) meal.extras = meal.extras.filter(x => x !== extra);
    save(); render();
  }
  else if (a === 'period') { S.settings.anDays = Number(id); save(); render(); }
  else if (a === 'delex') { const m = S.meals.find(x => String(x.id) === id); if (m) { m.extras = m.extras.filter(x => String(x.id) !== k); if (m.injectionOnly && !m.extras.length) S.meals = S.meals.filter(x => x !== m); } save(); render(); }
  else if (a === 'backup') { save(); Android.chooseBackupFile(true); }
  else if (a === 'restore') Android.chooseBackupFile(false);
  else if (a === 'nstest') sugarCmd();
});
document.addEventListener('input', e => {
  if (e.target.id === 'hq') { rememberPanels($('#hlist')); S.q = e.target.value; save(); $('#hlist').innerHTML = histList(); }
  if (e.target.id === 'ff') $('#flist').innerHTML = foodsList();
});
document.addEventListener('change', e => {
  if (e.target.id === 'dayin') { if (e.target.value) { S.day = e.target.value; save(); render(); } return; }
  const k = e.target.dataset.set; if (!k) return;
  const v = e.target.value.trim();
  if (k === 'voiceEngine') { S.settings.voiceEngine = v === 'vosk' ? 'vosk' : 'auto'; save(); return; }
  if (k === 'url' || k === 'token' || k === 'secret') {
    if (v !== S.settings[k] && nativeAlertStatus('glucose').enabled === true) {
      setGlucoseMonitoring(false);
      if ($('#alerts-error')) $('#alerts-error').textContent = 'Настройки Nightscout изменились. Включи мониторинг заново.';
    }
    S.settings[k] = v;
  }
  else {
    const n = numv(v); if (n == null || n <= 0) { render(); return; }
    if (k.startsWith('ratio.')) S.settings.ratio[k.slice(6)] = n;
    else if (k.startsWith('zones.')) {
      const z = Object.assign({}, S.settings.zones); z[k.slice(6)] = Math.round(n);
      if (!(z.m < z.d && z.d < z.e && z.e <= 23)) { render(); return; }
      S.settings.zones = z;
    } else S.settings[k] = n;
  }
  save();
});
$('#mic').addEventListener('click', micPress);
const commandHelp = $('#command-help'), commandSheet = $('#command-sheet');
commandSheet.querySelector('ul').innerHTML = HELP.split('\n').slice(1)
  .map(line => '<li>' + esc(line.replace(/^• /, '')) + '</li>').join('');
commandHelp.addEventListener('click', () => {
  commandSheet.hidden = !commandSheet.hidden;
  commandHelp.setAttribute('aria-expanded', String(!commandSheet.hidden));
});
commandSheet.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !commandSheet.hidden) {
    commandHelp.click();
    commandHelp.focus();
  }
});
$('#send').addEventListener('click', () => handle($('#cmd').value));
$('#cmd').addEventListener('keydown', e => { if (e.key === 'Enter') handle($('#cmd').value); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { check2h(); checkUpdate(false); } });

/* ===== запуск ===== */
if (!S.seeded) {
  SEED.forEach(x => { if (!S.foods.some(f => f.id === slug(x[0]))) S.foods.push({ id: slug(x[0]), name: x[0], c100: x[1], alias: x[2] }); });
  S.seeded = true;
}
save();
render(); check2h(); checkUpdate(false);
setInterval(() => checkUpdate(false), 6 * 3600000);
setInterval(check2h, 60000);
