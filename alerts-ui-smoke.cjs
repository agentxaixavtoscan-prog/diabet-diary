const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME || '/usr/bin/chromium', args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:320,height:760},isMobile:true,hasTouch:true});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.configs = [];
      window.settingClicks = [];
      let active = false;
      window.Android = {
        readDiary: () => localStorage.getItem('mockDiary') || '',
        writeDiary: s => { localStorage.setItem('mockDiary',s); return true; },
        tailReminderStatus: () => JSON.stringify({notificationsAllowed:true,exactAllowed:false}),
        glucoseAlertsStatus: () => JSON.stringify({state:active ? 'starting' : 'off',enabled:active,notificationsAllowed:true}),
        configureGlucoseAlerts: s => { const x=JSON.parse(s); configs.push(x); active=x.enabled; return Android.glucoseAlertsStatus(); },
        openAlertSetting: key => settingClicks.push(key),
        checkUpdate() {}, appVersion: () => 'test',
        httpReq: id => setTimeout(() => window.onHttp(id,true,JSON.stringify({status:200,body:'[]'})),0)
      };
    });
    await page.goto(pathToFileURL(path.resolve(process.argv[2] || 'app/src/main/assets','index.html')).href);
    const scenario = await page.evaluate(() => {
      const now = Date.now();
      const m = mkMeal(now);
      m.items = [{name:'картошка',grams:70,c100:18,left:0},{name:'рис',grams:60,c100:24,left:0}];
      m.extras = [{id:110,kind:'food',ts:now,items:[{name:'гречка',grams:30,c100:18,left:0}]}];
      S.meals=[m]; S.cur=m.id; S.mode='meal'; S.tab='meal';
      save(); render();
      return {first:dtLocal(now + 3600000), second:dtLocal(now+7200000), past:dtLocal(now-7200000)};
    });
    const first = page.getByRole('button',{name:'Настроить напоминание: картошка'});
    const form = page.locator('#tail-dialog');
    const save = form.getByRole('button',{ name:'Сохранить',exact:true });
    await first.click();
    assert.match(await form.locator('#tail-status').innerText(),/Точное время не разрешено/);
    await form.getByLabel('Дата и время').fill(scenario.first);
    await form.getByLabel('Единицы').fill('0.2');
    await save.click();
    assert.match(await form.locator('#tail-error').innerText(),/шагом 0,5/);
    await form.getByLabel('Единицы').fill('1.5');
    await form.getByLabel('Дата и время').fill(scenario.past);
    await save.click();
    assert.match(await form.locator('#tail-error').innerText(),/будущую/);
    await form.getByLabel('Дата и время').fill(scenario.first);
    await save.click();
    assert.equal(await form.isVisible(),false);
    const initial = await page.evaluate(() => S.meals[0].items[0].tailReminder);
    assert.equal(initial.units,1.5);
    assert.ok(initial.id.startsWith('tail-'));
    assert.equal(await page.evaluate(() => S.meals[0].given),null);
    await first.click();
    await form.getByLabel('Дата и время').fill(scenario.second);
    await form.getByLabel('Единицы').fill('2');
    await save.click();
    assert.deepEqual(await page.evaluate(() => S.meals[0].items[0].tailReminder), {
      id:initial.id,at:await page.evaluate(() => new Date(document.querySelector('#tail-at').value).getTime()),units:2
    });
    await page.getByRole('button', {name:'Настроить напоминание: гречка'}).click();
    await form.getByLabel('Дата и время').fill(scenario.first);
    await form.getByLabel('Единицы').fill('0.5');
    await save.click();
    assert.equal(await page.evaluate(() => S.meals[0].extras[0].items[0].tailReminder.units),0.5);
    await page.evaluate(() => {S.mode=null; save(); render();});
    assert.equal(await page.getByRole('heading',{name:'Последний приём'}).isVisible(),true);
    await page.reload();
    assert.equal(await page.evaluate(() => S.meals[0].items[0].tailReminder.id),initial.id);
    await first.click();
    await form.getByRole('button',{name:'Удалить напоминание'}).click();
    assert.equal(await page.evaluate(() => S.meals[0].items[0].tailReminder),undefined);
    assert.equal(await page.evaluate(() => {
      const data = JSON.parse(JSON.stringify(S));
      data.meals[0].extras[0].items[0].tailReminder.at = Date.now() - 1;
      return decodeBackup(JSON.stringify({format:'diabet-diary',version:1,data})).meals[0].extras[0].items[0].tailReminder;
    }),undefined);
    await page.getByRole('button',{name:'Уведомления',exact:true}).click();
    assert.equal(await page.locator('#alerts-panel').isVisible(),true);
    await page.getByRole('button',{name:'Настроить Nightscout',exact:true}).click();
    await page.locator('input[data-set="url"]').fill('https://cgm.example.test');
    await page.getByRole('button',{name:'Открыть уведомления',exact:true}).click();
    await page.getByRole('button',{name:'Разрешить уведомления'}).click();
    assert.deepEqual(await page.evaluate(() => settingClicks),['notification']);
    assert.equal(await page.locator('#alert-low').inputValue(),'');
    assert.equal(await page.locator('#alert-high').inputValue(),'');
    assert.equal(await page.locator('#alert-rapid').isChecked(),false);
    await page.locator('#alert-low').fill('7');
    await page.locator('#alert-high').fill('4');
    const enable = page.getByRole('button',{name:'Включить / применить'});
    await enable.click();
    assert.match(await page.locator('#alerts-error').innerText(),/должен быть меньше/);
    assert.deepEqual(await page.evaluate(() => configs),[]);
    await page.locator('#alert-low').fill('4,5');
    await page.locator('#alert-high').fill('8');
    await page.locator('#alert-rapid').check();
    await enable.click();
    assert.deepEqual(await page.evaluate(() => configs),[{enabled:true,url:'https://cgm.example.test',token:'',secret:'',low:4.5,high:8,rapid:true}]);
    assert.match(await page.locator('#alerts-glucose-status').innerText(),/Ожидаю свежий замер/);
    await page.getByRole('button',{name:'Выключить мониторинг'}).click();
    assert.equal(await page.evaluate(() => configs.at(-1).enabled),false);
    await page.reload();
    assert.equal(await page.locator('#alert-low').inputValue(),'4.5');
    assert.equal(await page.locator('#alert-high').inputValue(),'8');
    assert.equal(await page.locator('#alert-rapid').isChecked(),true);
    assert.deepEqual(await page.evaluate(() => configs),[],'monitor is not started on load');
    assert.deepEqual(errors,[]);
    console.log('Alert UI smoke passed: 320px, reminders, range validation, native bridge, backup and reload.');
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
