'use strict';
const {spawn}=require('node:child_process'), fs=require('node:fs'), os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'diadiary-review-'));
const exe=process.env.CHROME||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const p=spawn(exe,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{stdio:'ignore'});
(async()=>{
 let port;
 for(let i=0;i<100;i++){try{port=Number(fs.readFileSync(path.join(dir,'DevToolsActivePort'),'utf8').split('\n')[0]);if(port)break;}catch{} await wait(100);}
 assert(port,'headless debugging port unavailable');
 const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
 let seq=0;const pending=new Map(),errors=[],jsDialogs=[];
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const [r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(m.error):r(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);else if(m.method==='Page.javascriptDialogOpening'){jsDialogs.push(m.params.message);send('Page.handleJavaScriptDialog',{accept:false}).catch(()=>{});}};
 const send=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,[r,j]);ws.send(JSON.stringify({id,method,params}));});
 const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 await send('Page.enable');await send('Runtime.enable');
 await send('Page.navigate',{url:pathToFileURL(path.resolve(__dirname,'app','src','main','assets','index.html')).href});
 for(let i=0;i<80;i++){if(await evaluate("document.readyState==='complete' && typeof startMic==='function'"))break;await wait(100);}
 await evaluate("window.Android={startListening(){},cancelListening(){},speak(){}}; window.confirm=()=>{throw Error('native confirm')};window.prompt=()=>{throw Error('native prompt')}; S.settings.url='';S.settings.token='';S.settings.dictSilence=1;");
 for(const width of [320,360,430]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:720,deviceScaleFactor:1,mobile:true});
  const review=await evaluate("S.meals=[]; P=null; S.cur=mkMeal(Date.now()).id; S.mode='meal'; S.tab='meal'; render(); startMic(); onSpeech('Овсяная каша 80г',true,['Овсянаякаша 80грамм','Овсяная каша 80г']); finishDict(); ({open:$('#voice-review').open, options:document.querySelectorAll('.voice-options button').length, text:document.querySelector('.voice-entry input').value, count:curMeal().items.length, left:$('#voice-review').getBoundingClientRect().left,right:$('#voice-review').getBoundingClientRect().right,width:innerWidth})");
  assert(review.open); assert.equal(review.options,0); assert.equal(review.text,'Овсяная каша 80 г'); assert.equal(review.count,0); assert(review.left>=0&&review.right<=review.width,JSON.stringify(review));
  await evaluate("$('#voice-review button[type=submit]').click()");
  await wait(100);
  assert.deepEqual(await evaluate("curMeal().items.map(x=>[x.name,x.grams])"),[['овсяная каша',80]]);
  await evaluate("startMic(); onSpeech('овсяная каша 70г',true,['овсяная каша 7 грамм']); finishDict()");
  assert.equal(await evaluate("document.querySelectorAll('.voice-options button').length"),2);
  await evaluate("$('#voice-review-cancel').click()");
  assert.equal(await evaluate("curMeal().items.length"),1);
  console.log(width+' px: actual product entry, 80 g once; alternatives, cancel, no overflow');
 }
 // Actual save button, a delayed meal, and an independent voice correction.
 await evaluate("S.settings.url='https://synthetic.invalid'; nsGet=async p=>{const at=Number(p.match(/\\[\\$lte\\]=(\\d+)/)?.[1]);return [{date:at-60000,sgv:6.2*18.018}]}; S.cur=mkMeal(Date.now()-3600000).id; S.mode='meal'; curMeal().items=[{name:'овсяная каша',grams:80,c100:15}]; render();");
 await evaluate("$('#gu-'+S.cur).value='1.5'; document.querySelector('[data-act=savegiven][data-id=\"'+S.cur+'\"]').click();");
 await wait(100);
 assert.equal(await evaluate("primaryBg(curMeal())?.v"),6.2);
 assert.equal(await evaluate("primaryBg(curMeal())?.at===curMeal().givenTs"),true);
 assert.equal(await evaluate("curMeal().bg0"),null);
 assert.equal(await evaluate("document.body.innerText.includes('Сахар при основном уколе')"),true);
 await evaluate("handle('подколола 0,5 единицы')");
 await wait(100);
 assert.equal(await evaluate("extraBg(curMeal().extras[0])?.v"),6.2);
 assert.equal(await evaluate("extraBg(curMeal().extras[0])?.at===curMeal().extras[0].ts"),true);
 console.log('Actual main insulin save and correction: Nightscout time tied to injection, not food');
 // History export button uses the Android XLSX bridge even with a search filter.
 await evaluate("window.exported=[]; Android.saveExcel=(name,b64)=>{window.exported.push({name,zip:atob(b64).slice(0,2)});return true}; S.tab='hist'; S.q='несуществующий фильтр'; render()");
 for(const width of [320,360,430]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:720,deviceScaleFactor:1,mobile:true});
  const b=await evaluate("(()=>{const el=document.querySelector('[data-act=exp][data-id=history]');const r=el.getBoundingClientRect();el.click();return {left:r.left,right:r.right,width:innerWidth,text:el.textContent}})()");
  assert(b.left>=0&&b.right<=b.width);assert.equal(b.text,'Вся история в Excel');
 }
 const exported=await evaluate("window.exported");
 assert.equal(exported.length,3);for(const f of exported){assert.match(f.name,/^diabet_history_.*\.xlsx$/);assert.equal(f.zip,'PK');}
 console.log('History tab: Android Excel bridge, all history despite search, button fits 320/360/430 px');
 assert.deepEqual(jsDialogs,[]);assert.deepEqual(errors,[]);
 ws.close();console.log('UI PASS, no browser dialogs / uncaught exceptions');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{p.kill();setTimeout(()=>{try{fs.rmSync(dir,{recursive:true,force:true})}catch{}},200);});
