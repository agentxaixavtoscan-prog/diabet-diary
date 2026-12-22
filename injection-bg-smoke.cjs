'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const assets='app/src/main/assets/';
const ctx=vm.createContext({window:{},localStorage:{getItem:()=>null,setItem(){}},document:{querySelector:()=>({value:'',textContent:''})},render(){},console,clearTimeout(){},setTimeout(){return 0;}});
vm.runInContext(fs.readFileSync(assets+'core.js','utf8')+'\n'+fs.readFileSync(assets+'cmd.js','utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
const wait=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
 run("say=()=>{}; S.settings.url='https://synthetic.invalid'; var calls=[], replies=[], setReply=rows=>replies.push(rows); nsGet=async path=>{calls.push(path);return replies.shift()||[]}; var near=Date.now()-60*60000; var sample=(ts,v)=>({date:ts,sgv:v*18.018});");
 await run("handle('прием пищи')");
 assert.equal(run("calls.length"),0); assert.equal(run("curMeal().bg0"),null); assert.equal(run("primaryBg(curMeal())"),null);
 run("var m=curMeal(); m.ts=near-30*60000; m.items=[{name:'каша',grams:80,left:0,c100:15}]; m.bg0={v:11.1,ts:m.ts}; setReply([sample(near-16*60000,9),sample(near+1000,30),sample(near-5*60000,6.2),sample(near-8*60000,7.8),sample(near-1000,-1)]); recordPrimary(m,1.25,near);");
 await wait();
 assert.equal(run("primaryBg(m).v"),6.2); assert.equal(run("primaryBg(m).at"),run("near"));
 assert.equal(run("m.bg0.v"),11.1); assert.ok(run("calls[0].includes('[$lte]='+near)"));
 // Saving dose at the same timestamp and editing the meal must not change its reading.
 run("m.ts-=60000; recordPrimary(m,1.5,near)");assert.equal(run("primaryBg(m).v"),6.2); assert.equal(run("calls.length"),1);
 // Editing timestamp: old result immediately ceases to be current, new result uses new time.
 run("var shifted=near+600000; setReply([sample(shifted-120000,7.4)]); recordPrimary(m,1.5,shifted)");
 assert.equal(run("primaryBg(m)"),null);await wait();assert.equal(run("primaryBg(m).v"),7.4); assert.equal(run("primaryBg(m).at"),run("shifted"));
 run("undoEntry()");await wait();assert.equal(run("primaryBg(m).v"),6.2);assert.equal(run("m.givenTs"),run("near"));
 // Extra insulin: actual voice dispatch; no change to main reading.
 run("setReply([sample(Date.now()-1000,8.3)]); handle('подколола 0,5 единицы')");await wait();
 assert.equal(run("m.extras.length"),1);assert.equal(run("extraBg(m.extras[0]).v"),8.3);assert.equal(run("primaryBg(m).v"),6.2);
 run("var e=m.extras[0]; var t2=near+1200000; setReply([sample(t2-1000,5.9)]); editExtraInsulin(m,e,0.5,t2)");
 assert.equal(run("extraBg(e)"),null);await wait();assert.equal(run("extraBg(e).v"),5.9);
 run("undoEntry()");await wait();assert.equal(run("extraBg(e).v"),8.3);
 // In-flight result for changed/removed injection cannot overwrite it.
 run("var resolveOld; nsGet=()=>new Promise(r=>{resolveOld=r}); var old=near+1000; recordPrimary(m,2,old); var oldResolver=resolveOld; recordPrimary(m,null,null); oldResolver([sample(old,12)]);");await wait();assert.equal(run("primaryBg(m)"),null);assert.equal(run("m.injectionBg"),null);
 // No data / future / stale data => blank, not guessed.
 run("nsGet=async()=>[sample(near-16*60000,9),sample(near+1,10)]; recordPrimary(m,2,near)");await wait();assert.equal(run("primaryBg(m)"),null);
 // Existing legacy values cannot become injection values.
 run("delete m.injectionBg");assert.equal(run("primaryBg(m)"),null);assert.equal(run("m.bg0.v"),11.1);
 console.log('Injection glucose regression passed: real meal/insulin commands, past timestamp, fresh reading only, time edits/undo, extra insulin, legacy and stale result protection.');
})().catch(e=>{console.error(e);process.exitCode=1;});
