'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assets=path.join(__dirname,'app','src','main','assets');
const read=n=>fs.readFileSync(path.join(assets,n),'utf8');
const ui=read('ui.js'),start=ui.indexOf('function mealRow('),end=ui.indexOf('/* ===== события ===== */',start);
assert(start>=0&&end>start);
// Check the real Kotlin bridge filename contract, not an unconstrained mock.
// Build 21 rejected the history file here although its XLSX was fine.
const bridgeSource=fs.readFileSync(path.join(__dirname,'app','src','main','java','ru','diabetdiary','MainActivity.kt'),'utf8');
const bridgePattern=bridgeSource.match(/name\.matches\(Regex\("""([^"]+)"""\)\)/);
assert(bridgePattern,'Native saveExcel filename allowlist missing');
const bridgeName=new RegExp('^(?:'+bridgePattern[1]+')$');
const saved=[];const Android={saveExcel:(name,b64)=>{
  assert(bridgeName.test(name),'Android bridge rejects '+name);
  saved.push({name,bytes:Buffer.from(b64,'base64')});return 'ok';
}};
const ctx=vm.createContext({window:{Android},Android,localStorage:{getItem:()=>null},document:{querySelector:()=>({})},render:()=>{},TextEncoder,btoa:s=>Buffer.from(s,'binary').toString('base64'),clearTimeout:()=>{},setTimeout:()=>0,console});
vm.runInContext(read('core.js')+'\n'+ui.slice(start,end)+'\n'+read('excel.js'),ctx);
vm.runInContext("S.meals=[{ts:new Date(2026,11,22,10,35).getTime(),zone:'day',ratio:10,items:[{name:'Овсяная каша & чай <test>',grams:80,left:10,c100:15}],extras:[{kind:'food',items:[{name:'яблоко',grams:50,c100:10}]},{kind:'insulin',units:0.5}],given:1.25,givenTs:new Date(2026,11,22,10,33).getTime(),bg0:{v:9.9},injectionBg:{v:6.2,ts:new Date(2026,11,22,10,31).getTime(),at:new Date(2026,11,22,10,33).getTime()},bg2:{v:7.1}},{ts:new Date(2026,11,22,9,5).getTime(),zone:'morning',ratio:null,items:[],extras:[{kind:'insulin',units:0.5,ts:new Date(2026,11,22,9,5).getTime(),injectionBg:{v:5.5,at:new Date(2026,11,22,9,5).getTime(),ts:new Date(2026,11,22,9,5).getTime()}}],injectionOnly:true,given:null}]; exportExcel('meals'); S.meals=[];exportExcel('meals');",ctx);
assert.equal(saved.length,2);
const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (~c)>>>0;};
function unzip(b){const out={},e=b.length-22;assert.equal(b.readUInt32LE(e),0x06054b50);const entries=b.readUInt16LE(e+10),offset=b.readUInt32LE(e+16),size=b.readUInt32LE(e+12);assert.equal(offset+size,e);let p=offset;for(let i=0;i<entries;i++){assert.equal(b.readUInt32LE(p),0x02014b50);assert.equal(b.readUInt16LE(p+10),0);const l=b.readUInt16LE(p+28),x=b.readUInt16LE(p+30),c=b.readUInt16LE(p+32),target=b.readUInt32LE(p+42),name=b.toString('utf8',p+46,p+46+l),n=b.readUInt32LE(p+24);assert.equal(b.readUInt32LE(target),0x04034b50);const data=target+30+b.readUInt16LE(target+26)+b.readUInt16LE(target+28);const bytes=b.subarray(data,data+n);assert.equal(crc(bytes),b.readUInt32LE(p+16));out[name]=bytes.toString('utf8');p+=46+l+x+c;}assert.equal(p,e);return out;}
for(const s of saved)assert.match(s.name,/^diabet_meals_\d{4}-\d{2}-\d{2}\.xlsx$/);
const book=unzip(saved[0].bytes),empty=unzip(saved[1].bytes),sheet=book['xl/worksheets/sheet1.xml'];
for(const n of ['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/worksheets/sheet1.xml','xl/styles.xml'])assert(book[n]);
assert.match(book['xl/workbook.xml'],/name="Приёмы"/);assert.match(sheet,/autoFilter ref="A1:S3"/);assert.match(sheet,/topLeftCell="A2"/);assert.match(sheet,/Подколка/);assert.match(sheet,/Овсяная каша &amp; чай &lt;test&gt; 80\(−10\) г/);assert.match(sheet,/<c r="E3" s="0"><v>10\.5<\/v>/);assert.match(sheet,/<c r="F3" s="0"><v>12<\/v>/);assert.match(sheet,/<c r="J3" s="0"><v>1\.25<\/v>/);assert.match(sheet,/<c r="N2" s="0"><v>0\.5<\/v>/);assert.match(sheet,/<c r="M3" s="0"><v>5<\/v>/);assert.match(sheet,/<c r="N3" s="0"><v>0\.5<\/v>/);assert.match(sheet,/<c r="Q3" s="0"><v>0\.9<\/v>/);assert.match(empty['xl/worksheets/sheet1.xml'],/autoFilter ref="A1:S1"/);
assert.match(sheet,/Сахар при основном уколе/);assert.match(sheet,/<c r="O3" s="0"><v>6\.2<\/v>/);assert.match(sheet,/<c r="S3" s="0"><v>9\.9<\/v>/);assert.match(sheet,/09:05 \/ 0,5 ед \/ 5,5/);
console.log('Excel export smoke passed: native bridge, ZIP CRC, typed workbook cells, escaping, chronology, empty diary');

// Distinct dated events, including an injection before food, a next-day correction,
// an old injection without its recorded time, and an independent correction.
vm.runInContext(read('cmd.js'),ctx);
vm.runInContext(`S.q='несуществующий фильтр'; S.settings.token='PRIVATE_TEST_TOKEN';
const at=(day,h,min)=>new Date(2026,11,day,h,min).getTime();
S.meals=[
 {ts:at(22,10,35),zone:'day',ratio:10,items:[{name:'Каша & чай <test>',grams:80,left:10,c100:15}],
  extras:[{kind:'food',ts:at(22,11,0),items:[{name:'яблоко',grams:50,c100:10}]},
          {kind:'insulin',ts:at(23,0,10),units:0.5,injectionBg:{v:8.8,at:at(23,0,10),ts:at(23,0,8)}}],
  given:1.25,givenTs:at(22,10,33),injectionBg:{v:6.2,at:at(22,10,33),ts:at(22,10,31)},bg0:{v:9.9},bg2:{v:7.1,ts:at(22,12,33)}},
 {ts:at(22,9,5),zone:'morning',ratio:null,items:[],extras:[{kind:'insulin',units:0.5,ts:at(22,9,5)}],injectionOnly:true,given:null},
 {ts:at(22,8,1),zone:'morning',ratio:null,items:[{name:'хлеб',grams:30,c100:40}],extras:[],given:2}
]; exportExcel('history');`,ctx);
const history=unzip(saved[2].bytes), hs=history['xl/worksheets/sheet1.xml'];
assert.match(saved[2].name,/^diabet_history_\d{4}-\d{2}-\d{2}\.xlsx$/);
assert.match(history['xl/workbook.xml'],/name="История"/);
assert.match(hs,/autoFilter ref="A1:R8"/);
assert.doesNotMatch(hs,/PRIVATE_TEST_TOKEN|несуществующий фильтр/);
assert.match(hs,/Каша &amp; чай &lt;test&gt; 70 г/);
const report=vm.runInContext('JSON.stringify(excelReport("history"))',ctx), hr=JSON.parse(report);
const rr=hr.rows;
assert.deepEqual(rr.map(r=>r[2]),['Приём пищи','Основной укол','Подколка','Основной укол','Приём пищи','Доп. еда','Подколка']);
assert.equal(rr[1][0],null);assert.equal(rr[1][1],null);assert.equal(rr[1][8],2);
assert.equal(rr[2][9],null);assert.equal(rr[2][16],null);
assert.equal(rr[3][8],1.25);assert.equal(rr[3][9],6.2);assert.equal(rr[3][12],7.1);
assert.equal(rr[4][4],70);assert.equal(rr[4][5],10.5);assert.equal(rr[4][6],12);assert.equal(rr[4][15],9.9);assert.equal(rr[4][9],null);
assert.equal(rr[5][5],5);assert.equal(rr[6][8],0.5);assert.equal(rr[6][9],8.8);assert.equal(rr[6][0],rr[6][16]+1);
assert.equal(rr.reduce((s,r)=>s+(r[8]||0),0),4.25);
assert.equal(rr.reduce((s,r)=>s+(r[5]||0),0),27.5);
vm.runInContext("handle('экспорт истории');handle('история в эксель');S.meals=[];exportExcel('history')",ctx);
assert.equal(saved.length,6);for(const r of saved.slice(2))assert.match(r.name,/^diabet_history_/);
assert.match(unzip(saved[5].bytes)['xl/worksheets/sheet1.xml'],/autoFilter ref="A1:R1"/);
if (process.env.HISTORY_TEST_XLSX) fs.writeFileSync(process.env.HISTORY_TEST_XLSX,saved[2].bytes);
console.log('History export passed: event chronology across midnight, measured/legacy glucose, sums, blank unknown time, full unfiltered history, voice commands and empty diary.');

for(const kind of ['meals','days','foods','history']) {
  vm.runInContext('exportExcel('+JSON.stringify(kind)+')',ctx);
  assert.match(saved.at(-1).name,new RegExp('^diabet_'+kind+'_'));
  assert(unzip(saved.at(-1).bytes)['xl/worksheets/sheet1.xml']);
}
for(const bad of ['../diabet_history_2026-12-22.xlsx','diabet_history_2026-12-22.xls','diabet_unknown_2026-12-22.xlsx','diabet_history_2026-12-22.xlsx.exe'])assert(!bridgeName.test(bad));
const messages=[];
ctx.captureMessage=s=>messages.push(s);
vm.runInContext("say=(s)=>captureMessage(s)",ctx);
for(const [status,expected] of [
 ['invalid_name',/имя файла/],['invalid_file',/сформировать/],['storage_error',/папку Загрузки/],
 ['storage_denied',/не разрешил/],['no_space',/недостаточно места/],[false,/Не удалось сохранить/],['ok',/Файл сохранён/],[true,/Файл сохранён/]
]){
 Android.saveExcel=()=>status;
 vm.runInContext("exportExcel('history')",ctx);
 assert.match(messages.at(-1),expected);
 if(status!=='no_space')assert.doesNotMatch(messages.at(-1),/места/);
}
console.log('Actual Android filename contract validated for all four exports and error statuses are distinct.');
