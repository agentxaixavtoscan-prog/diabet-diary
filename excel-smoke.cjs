'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assets=path.join(__dirname,'app','src','main','assets');
const read=n=>fs.readFileSync(path.join(assets,n),'utf8');
const ui=read('ui.js'),start=ui.indexOf('function mealRow('),end=ui.indexOf('/* ===== события ===== */',start);
assert(start>=0&&end>start);
const saved=[];const Android={saveExcel:(name,b64)=>{saved.push({name,bytes:Buffer.from(b64,'base64')});return true;}};
const ctx=vm.createContext({window:{Android},Android,localStorage:{getItem:()=>null},document:{querySelector:()=>({})},render:()=>{},TextEncoder,btoa:s=>Buffer.from(s,'binary').toString('base64'),clearTimeout:()=>{},setTimeout:()=>0,console});
vm.runInContext(read('core.js')+'\n'+ui.slice(start,end)+'\n'+read('excel.js'),ctx);
vm.runInContext("S.meals=[{ts:new Date(2026,11,22,10,35).getTime(),zone:'day',ratio:10,items:[{name:'Овсяная каша & чай <test>',grams:80,left:10,c100:15}],extras:[{kind:'food',items:[{name:'яблоко',grams:50,c100:10}]},{kind:'insulin',units:0.5}],given:1.25,givenTs:new Date(2026,11,22,10,33).getTime(),bg0:{v:6.2},bg2:{v:7.1}},{ts:new Date(2026,11,22,9,5).getTime(),zone:'morning',ratio:null,items:[],extras:[{kind:'insulin',units:0.5}],injectionOnly:true,given:null}]; exportExcel('meals'); S.meals=[];exportExcel('meals');",ctx);
assert.equal(saved.length,2);
const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (~c)>>>0;};
function unzip(b){const out={},e=b.length-22;assert.equal(b.readUInt32LE(e),0x06054b50);const entries=b.readUInt16LE(e+10),offset=b.readUInt32LE(e+16),size=b.readUInt32LE(e+12);assert.equal(offset+size,e);let p=offset;for(let i=0;i<entries;i++){assert.equal(b.readUInt32LE(p),0x02014b50);assert.equal(b.readUInt16LE(p+10),0);const l=b.readUInt16LE(p+28),x=b.readUInt16LE(p+30),c=b.readUInt16LE(p+32),target=b.readUInt32LE(p+42),name=b.toString('utf8',p+46,p+46+l),n=b.readUInt32LE(p+24);assert.equal(b.readUInt32LE(target),0x04034b50);const data=target+30+b.readUInt16LE(target+26)+b.readUInt16LE(target+28);const bytes=b.subarray(data,data+n);assert.equal(crc(bytes),b.readUInt32LE(p+16));out[name]=bytes.toString('utf8');p+=46+l+x+c;}assert.equal(p,e);return out;}
for(const s of saved)assert.match(s.name,/^diabet_meals_\d{4}-\d{2}-\d{2}\.xlsx$/);
const book=unzip(saved[0].bytes),empty=unzip(saved[1].bytes),sheet=book['xl/worksheets/sheet1.xml'];
for(const n of ['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/worksheets/sheet1.xml','xl/styles.xml'])assert(book[n]);
assert.match(book['xl/workbook.xml'],/name="Приёмы"/);assert.match(sheet,/autoFilter ref="A1:Q3"/);assert.match(sheet,/topLeftCell="A2"/);assert.match(sheet,/Подколка/);assert.match(sheet,/Овсяная каша &amp; чай &lt;test&gt; 80\(−10\) г/);assert.match(sheet,/<c r="E3" s="0"><v>10\.5<\/v>/);assert.match(sheet,/<c r="F3" s="0"><v>12<\/v>/);assert.match(sheet,/<c r="J3" s="0"><v>1\.25<\/v>/);assert.match(sheet,/<c r="N2" s="0"><v>0\.5<\/v>/);assert.match(sheet,/<c r="M3" s="0"><v>5<\/v>/);assert.match(sheet,/<c r="N3" s="0"><v>0\.5<\/v>/);assert.match(sheet,/<c r="Q3" s="0"><v>0\.9<\/v>/);assert.match(empty['xl/worksheets/sheet1.xml'],/autoFilter ref="A1:Q1"/);
console.log('Excel export smoke passed: native bridge, ZIP CRC, typed workbook cells, escaping, chronology, empty diary');
