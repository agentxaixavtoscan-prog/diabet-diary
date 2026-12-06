const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
(async () => {
 const browser = await chromium.launch({executablePath:process.env.CHROME || '/usr/bin/chromium', args:['--no-sandbox']});
 try {
 for (const width of [320,360,430]) {
  const page = await browser.newPage({viewport:{width,height:720},isMobile:true,hasTouch:true});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const file=pathToFileURL(path.resolve(process.argv[2] || 'app/src/main/assets','index.html')).href;
  await page.goto(file);
  const tab = id => page.locator('#tabs [data-id="'+id+'"]').click();
  const panel = id => page.locator('[data-panel="'+id+'"]');
  const pin = async (id, open) => {
   assert.equal(await panel(id).evaluate(e => e.open),open,id);
  };
  const withoutOverflow = async () => assert.equal(await page.evaluate(() => {
   const main = document.querySelector('main');
   const action = document.querySelector('#mic');
   return main.scrollWidth <= main.clientWidth && action.getBoundingClientRect().right <= innerWidth;
  }),true);
  await page.evaluate(() => {
   const ts = +new Date('2026-12-03T11:00:00');
   S.meals = [];
   const m = mkMeal(ts); m.items=[{name:'тестовый-продукт-с-длинным-названием',grams:100,c100:20,left:0}]; m.given=2;
   m.extras = [{ id:101, kind:'food',ts: ts+60e3,items:[{name:'тест',grams:50,c100:10,left:0}] },
     { id:102, kind:'insulin',ts:ts+120e3,units:1 }];
   const m2=mkMeal(+new Date('2026-12-02T10:00:00')); m2.items=[{name:'груша',grams:100,c100:10,left:0}];
   S.cur=m.id; S.mode=null; S.day=dkey(ts); S.tab='meal';
   S.settings.url=''; S.settings.token='';
   S.extra=null;
   save(); render();
  });
  const commands=page.locator('#command-sheet');
  assert.equal(await commands.isVisible(),false);
  await page.locator('#command-help').click();
  assert.equal(await commands.isVisible(),true);
  assert.match(await commands.innerText(),/«приём пищи»/);
  assert.doesNotMatch(await commands.innerText(),/дневник диабетика/i);
  await page.locator('#command-help').click();
  assert.equal(await commands.isVisible(),false);
  assert.equal(await page.evaluate(async () => {
   const n = S.meals.length;
   await handle('дневник диабетика');
   return n === S.meals.length;
  }),true);
  const currentId = await page.evaluate(() => S.cur);
  await pin('meal-'+currentId,false);
  assert.match(await panel('meal-'+currentId).locator('summary').innerText(),/25 г угл.*3 ед введено/);
  await panel('meal-'+currentId).locator('summary').click();
  await pin('meal-'+currentId,true);
  await withoutOverflow();
  await tab('day'); assert.equal(await page.getByText('Хронология',{exact:true}).count(),1);
  await pin('all-days',false);
  assert.match(await panel('all-days').locator('summary').innerText(),/Дней: 2.*35 г угл/);
  await panel('all-days').locator('summary').click();
  await withoutOverflow();
  const delBtn = page.locator('.timeline .remove-meal');
  assert.equal(await delBtn.count(),1);
  let handled='';
  page.once('dialog',async d=>{handled=d.message();await d.dismiss();});
  await delBtn.click();
  assert.match(handled,/доп\. еда/);
  assert.equal(await delBtn.count(),1);
  await page.evaluate(() => {
   S.settings.url='https://nightscout.invalid';
   const ts=+new Date('2026-12-03T11:00:00');
   nsGet=async () => [{date:ts,sgv:110},{date:ts+5*60e3,sgv:140}];
  });
  for (const [prefix,name] of [['meal','Приём пищи'],['xfood','Доп. еда'],['xins','Подколка']]) {
   await page.locator('[data-act=graphevent][data-id^="'+prefix+'-"]').click();
   await page.locator('#glucose-chart').waitFor();
   assert.match(await page.locator('#graph-selection').innerText(),new RegExp(name));
   await page.waitForFunction(()=>document.querySelector('#graph-status').textContent==='');
   await withoutOverflow();
   await page.locator('[data-act=dayview][data-id=summary]').click();
  }
  await pin('all-days',true);
  await tab('hist');
  await pin('history-day-2026-12-03',false);
  await pin('history-day-2026-12-02',false);
  await panel('history-day-2026-12-03').locator('summary').click();
  await pin('history-day-2026-12-03',true);
  await pin('history-day-2026-12-02',false);
  await page.locator('#hq').fill('груша');
  assert.equal(await page.locator('[data-panel^=search-day-]').count(),1);
  await pin('search-day-2026-12-02',true);
  await page.locator('#hq').fill('');
  await pin('history-day-2026-12-03',true);
  await withoutOverflow();
  await tab('foods'); await pin('foods-list',false); await pin('foods-bulk',false);
  assert.deepEqual(await page.locator('details[data-panel]').evaluateAll(ls=>ls.map(e=>e.dataset.panel)), ['foods-list','foods-bulk']);
  await panel('foods-list').locator('summary').click();
  await page.locator('#ff').fill('яблоко');
  assert.equal(await page.locator('#flist td').first().innerText(),'Яблоко');
  await panel('foods-bulk').locator('summary').click();
  await page.locator('#fbulk').fill('Тестовый продукт;20');
  await page.locator('[data-act=foodbulk]').click();
  await pin('foods-bulk',true);
  assert.equal(await page.evaluate(()=>S.foods.some(f=>f.name==='тестовый продукт')),true);
  await withoutOverflow();
  await tab('day');
  page.once('dialog',d=>d.accept());
  await page.locator('.timeline .remove-meal').click();
  assert.equal(await page.locator('.timeline .remove-meal').count(),0);
  assert.equal(await page.evaluate(()=>S.meals.length),1);
  await page.reload();
  assert.equal(await page.evaluate(()=>S.meals.length),1);
  await tab('meal');
  await page.evaluate(async () => {S.settings.url=''; await handle('приём пищи');});
  assert.equal(await page.evaluate(()=>S.mode),'meal');
  await withoutOverflow();
  assert.deepEqual(errors,[]);
  console.log('UI PASS:',width);
  await page.close();
 }
 } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exit(1)});
