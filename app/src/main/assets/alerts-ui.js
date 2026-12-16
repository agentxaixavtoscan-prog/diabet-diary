'use strict';

const MAX_TAIL_DELAY = 366 * 24 * 60 * 60_000;
const NATIVE_ALERTS = {
  tail: 'tailReminderStatus',
  glucose: 'glucoseAlertsStatus'
};
function nativeAlertStatus(kind) {
  try {
    const method = NATIVE_ALERTS[kind];
    if (window.Android && typeof Android[method] === 'function') return JSON.parse(Android[method]()) || {};
  } catch (_) {}
  return {};
}
function validTailReminder(value) {
  return !!value && typeof value.id === 'string' && /^[a-z0-9-]{8,80}$/.test(value.id) &&
    Number.isSafeInteger(value.at) && value.at > 0 && value.at <= 8640000000000000 &&
    Number.isFinite(value.units) && value.units > 0 && Number.isSafeInteger(value.units * 2);
}
function tailId() {
  const values = crypto.getRandomValues(new Uint32Array(4));
  return 'tail-' + Array.from(values, n => n.toString(16).padStart(8, '0')).join('');
}
function tailPencil(meal, item, index, eventId = '') {
  const tail = validTailReminder(item.tailReminder) ? item.tailReminder : null;
  const label = 'Настроить напоминание: ' + item.name;
  return '<button class="tail-pencil" type="button" aria-label="' + esc(label) +
    '" title="' + esc(label) + '" data-tail-meal="' + esc(meal.id) + '" data-tail-event="' +
    esc(eventId) + '" data-tail-index="' + index + '">✎</button>' +
    (tail ? '<small class="tail-label">' + (tail.at > Date.now() ? 'Напоминание' : 'Запланировано') + ': ' +
      dstr(tail.at) + ' ' + tstr(tail.at) + ' · ' + unitsText(tail.units) + ' ед</small>' : '');
}
function tailItem(data) {
  const meal = S.meals.find(x => String(x.id) === data.tailMeal);
  const event = data.tailEvent && meal?.extras.find(x => x.kind === 'food' && String(x.id) === data.tailEvent);
  return (data.tailEvent ? event?.items : meal?.items)?.[Number(data.tailIndex)];
}
function tailDeliveryStatus() {
  const x = nativeAlertStatus('tail');
  if (typeof x.notificationsAllowed !== 'boolean') return 'Уведомления работают только в Android-приложении.';
  if (!x.notificationsAllowed) return 'Уведомления отключены в Android. Напоминание может не прийти.';
  if (!x.exactAllowed) return 'Точное время не разрешено в Android. Напоминание может опоздать или не прийти.';
  return '';
}
function openTailEditor(button) {
  const data = {...button.dataset};
  const item = tailItem(data);
  if (!item) return;
  const tail = validTailReminder(item.tailReminder) ? item.tailReminder : null;
  const dialog = $('#tail-dialog');
  if (!dialog || dialog.open) return;
  const form = $('#tail-form');
  $('#tail-name').textContent = cap(item.name);
  const meal = S.meals.find(m => String(m.id) === data.tailMeal);
  const event = data.tailEvent && meal.extras.find(e => String(e.id) === data.tailEvent);
  const food = S.foods.find(f => norm(f.name) === norm(item.name));
  const suggested = food?.tailMinutes ? (event || meal).ts + food.tailMinutes*60000 : null;
  $('#tail-at').value = tail ? dtLocal(tail.at) : suggested ? dtLocal(suggested) : '';
  $('#tail-at').max = dtLocal(Date.now() + MAX_TAIL_DELAY);
  $('#tail-units').value = tail ? String(tail.units) : '';
  $('#tail-remove').hidden = !tail;
  $('#tail-error').textContent = '';
  $('#tail-status').textContent = tailDeliveryStatus();
  form.onsubmit = e => {
    e.preventDefault();
    const current = tailItem(data);
    if (!current || current !== item) { dialog.close(); return; }
    const error = $('#tail-error');
    const before = current.tailReminder;
    if (e.submitter?.id === 'tail-remove') delete current.tailReminder;
    else {
      const field = $('#tail-units'), units = Number(field.value);
      const at = new Date($('#tail-at').value).getTime();
      if (!Number.isSafeInteger(at) || at <= Date.now()) {
        error.textContent = 'Укажи будущую дату и время.'; return;
      }
      if (at > Date.now() + MAX_TAIL_DELAY) {
        error.textContent = 'Выбери дату не дальше чем через 366 дней.'; return;
      }
      if (!field.value || !Number.isSafeInteger(units * 2) || units <= 0) {
        error.textContent = 'Укажи положительное число единиц с шагом 0,5.'; return;
      }
      current.tailReminder = { id: tail?.id || tailId(), at, units };
    }
    try { save(); }
    catch (_) {
      if (before == null) delete current.tailReminder;
      else current.tailReminder = before;
      error.textContent = 'Изменение не сохранено.';
      return;
    }
    dialog.close();
    render();
  };
  dialog.showModal();
}
const GLUCOSE_STATE_LABELS = {
  off: 'Мониторинг выключен.', starting: 'Ожидаю свежий замер Nightscout.',
  ok: 'Мониторинг включён.', stale: 'Нет свежих данных Nightscout.',
  network: 'Нет связи с Nightscout.', auth: 'Nightscout не принял ключ или токен.',
  invalid: 'Проверь адрес Nightscout и настройки оповещений.',
  paused: 'Мониторинг приостановлен. Проверь разрешения Android.',
  stopped: 'Фоновая проверка остановилась. Запусти её снова при необходимости.'
};
function alertPanel() {
  const config = S.settings.alerts;
  return '<section class="card" id="alerts-panel"><h3>Уведомления</h3>' +
    '<p class="muted">Чтобы запланировать «хвост», нажми ✎ рядом с продуктом в приёме и укажи время и свои единицы.</p>' +
    '<p class="muted" id="alerts-tail-status">' + esc(tailDeliveryStatus()) + '</p>' +
    '<div class="alert-buttons"><button class="btn g" type="button" data-alert-setting="notification">Разрешить уведомления</button>' +
    '<button class="btn g" type="button" data-alert-setting="exact">Точные напоминания</button>' +
    '<button class="btn g" type="button" data-alert-setting="tailChannel">Канал напоминаний</button>' +
    '<button class="btn g" type="button" data-alert-setting="channel">Канал сигналов сахара</button></div>' +
    '<p class="muted">Звук и вибрацию определяет Android. В беззвучном режиме или «Не беспокоить» звук не гарантирован.</p>' +
    '<h4>Сахар из Nightscout</h4>' + (S.settings.url ? '' :
      '<button class="btn g" type="button" data-act="tab" data-id="set">Настроить Nightscout</button>') +
    '<form id="alert-monitor-form" novalidate><div class="row"><div>' +
    '<label for="alert-low">Низкий: ниже, ммоль/л</label><input id="alert-low" inputmode="decimal" placeholder="Не задано" value="' +
    esc(config.low) + '"></div><div><label for="alert-high">Высокий: выше, ммоль/л</label>' +
    '<input id="alert-high" inputmode="decimal" placeholder="Не задано" value="' + esc(config.high) + '"></div></div>' +
    '<label class="alert-check"><input id="alert-rapid" type="checkbox"' + (config.rapid ? ' checked' : '') +
    '> Падение на 0,3 ммоль/л или больше за 5 минут</label>' +
    '<p class="muted">Пороги задаются вручную; пустое поле выключает соответствующий сигнал. ' +
    'Сигнал можно отложить из уведомления на 1, 2 или 3 часа.</p>' +
    '<div id="alerts-glucose-status" role="status"></div><div class="muted" id="alerts-snoozes"></div><div id="alerts-error" class="lo" role="alert"></div>' +
    '<button class="btn" type="submit">Включить / применить</button>' +
    '<button class="btn g" type="button" id="alerts-stop">Выключить мониторинг</button></form>' +
    '<p class="muted">Нужны свежие показания Nightscout, интернет и разрешения телефона. ' +
    'Сигналы не заменяют предупреждения датчика или основного приложения CGM.</p></section>';
}
function refreshAlertPanel() {
  if (!$('#alerts-panel')) return;
  $('#alerts-tail-status').textContent = tailDeliveryStatus();
  const status = nativeAlertStatus('glucose');
  const label = !window.Android?.glucoseAlertsStatus ? 'Доступно только в Android-приложении.' :
    (GLUCOSE_STATE_LABELS[status.state] || 'Статус мониторинга не получен.');
  const ts = Number(status.lastReadingAt);
  $('#alerts-glucose-status').textContent = label +
    (ts > 0 && Number.isFinite(ts) ? ' Последний полученный замер: ' + dstr(ts) + ' ' + tstr(ts) + '.' : '') +
    (S.settings.alerts.rapid && status.state === 'ok' && status.fallEvaluated === false ?
      ' Пока нет подходящей пары замеров для проверки падения.' : '') +
    (status.notificationsAllowed === false ? ' Уведомления отключены в Android.' : '');
  const labels = {low:'Низкий', high:'Высокий', rapid:'Падение', fall:'Падение'};
  const now = Date.now();
  $('#alerts-snoozes').textContent = Object.entries(status.snoozes || {})
    .filter(([kind, until]) => labels[kind] && Number.isFinite(until) && until > now)
    .map(([kind, until]) => labels[kind] + ': отложено до ' + dstr(until) + ' ' + tstr(until))
    .join(' · ');
}
function setGlucoseMonitoring(enabled) {
  const err = $('#alerts-error');
  if (err) err.textContent = '';
  const apply = window.Android && Android.configureGlucoseAlerts;
  if (!apply) { if (err) err.textContent = 'Доступно только в Android-приложении.'; return; }
  const s = S.settings;
  const payload = {enabled, url:s.url, token:s.token, secret:s.secret, low:null, high:null, rapid:false};
  if (enabled) {
    const readThreshold = name => {
      const raw = $(name).value.trim();
      if (!raw) return null;
      const number = numv(raw);
      if (!Number.isFinite(number) || number <= 0) throw Error('Введи положительные значения порогов или оставь поля пустыми.');
      return number;
    };
    try {
      payload.low = readThreshold('#alert-low');
      payload.high = readThreshold('#alert-high');
      payload.rapid = $('#alert-rapid').checked;
      if (payload.low != null && payload.high != null && payload.low >= payload.high)
        throw Error('Порог низкого сахара должен быть меньше порога высокого.');
      if (payload.low == null && payload.high == null && !payload.rapid)
        throw Error('Задай хотя бы один порог или включи сигнал падения.');
      let address;
      try { address = new URL(s.url); } catch (_) {}
      if (!address || address.protocol !== 'https:' || address.username || address.password || address.search || address.hash)
        throw Error('Для фоновых сигналов укажи обычный HTTPS-адрес Nightscout без логина, пароля и параметров.');
      const old = s.alerts;
      s.alerts = {low:payload.low == null ? '' : String(payload.low), high:payload.high == null ? '' : String(payload.high), rapid:payload.rapid};
      try { save(); } catch (_) { s.alerts = old; return; }
    } catch (e) { if (err) err.textContent = s.url ? e.message : 'Укажи HTTPS-адрес Nightscout.'; return; }
  }
  try {
    Android.configureGlucoseAlerts(JSON.stringify(payload));
    refreshAlertPanel();
  } catch (_) {
    if (err) err.textContent = 'Не удалось изменить мониторинг.';
  }
}
document.addEventListener('click', e => {
  const target = e.target.closest('[data-tail-meal], [data-alert-setting], #tail-cancel, #alerts-stop');
  if (!target) return;
  if (target.hasAttribute('data-tail-meal')) openTailEditor(target);
  else if (target.hasAttribute('data-alert-setting')) {
    if (window.Android?.openAlertSetting) Android.openAlertSetting(target.dataset.alertSetting);
  } else if (target.id === 'tail-cancel') $('#tail-dialog').close();
  else if (target.id === 'alerts-stop') setGlucoseMonitoring(false);
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'alert-monitor-form') return;
  e.preventDefault();
  setGlucoseMonitoring(true);
});
window.onAlertStatusChanged = refreshAlertPanel;
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAlertPanel(); });
setInterval(() => { if (!document.hidden) refreshAlertPanel(); }, 5000);
