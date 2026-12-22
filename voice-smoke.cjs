const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const core = fs.readFileSync('app/src/main/assets/core.js', 'utf8');
const grammar = core.slice(core.indexOf('const ONES ='),core.indexOf('const UNIT ='));
const src = core.slice(core.indexOf('/* ===== голос / вывод ===== */'));
function fixture(approve = true, choose) {
  const nodes = {'#say':{textContent:''}, '#cmd':{value:''}, '#mic':{classList:{toggle(){}}}};
  const log=[], calls=[], confirms=[];
  const sandbox = {
    window:{}, S:{settings:{dictSilence:5},mode:null}, curMeal:()=>null,
    render(){}, $:s=>nodes[s], console,
    setTimeout, clearTimeout,
    handle:async s=>{log.push(s)},
    Android:{startListening:engine=>calls.push('start:'+engine),cancelListening:()=>calls.push('cancel'),stopListening:()=>calls.push('stop'),speak:()=>calls.push('speak')}
  };
  Object.assign(sandbox.window,{Android:sandbox.Android,confirm:s=>{confirms.push(s);return approve;}});
  if (choose !== undefined) sandbox.window.prompt=()=>choose;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(grammar+'\n'+src,ctx);
  const evalJs=s=>vm.runInContext(s,ctx);
  return {nodes,log,calls,confirms,evalJs,w:sandbox.window};
}
(async()=>{
 let f=fixture();
 f.evalJs('startMic()'); f.w.onSpeech('история',true);
 assert.deepEqual(f.log,['история']); assert.equal(f.confirms.length,0);
 f=fixture(false); f.evalJs('startMic()'); f.w.onSpeech('подколола 1,5 единицы',true);
 assert.equal(f.log.length,0); assert.match(f.nodes['#cmd'].value,/1,5/); assert.equal(f.confirms.length,1);
 f=fixture(); f.evalJs('startMic()'); f.w.onSpeech('подколола 1,5 единицы',true);
 assert.deepEqual(f.log,['подколола 1,5 единицы']); assert.equal(f.confirms.length,1);
 f=fixture(); f.evalJs('startMic()'); f.w.onSpeech('подколола 10',false); f.evalJs('micPress()');
 assert.ok(f.calls.includes('stop')); assert.equal(f.log.length,0);
 f.w.onSpeech('подколола 1 единицу',true);
 assert.deepEqual(f.log,['подколола 1 единицу']);
 f=fixture(); f.evalJs('startMic()'); f.w.onSpeech('подколола 10',false); f.w.onSpeechError('Нет сети');
 assert.equal(f.log.length,0); assert.match(f.nodes['#cmd'].value,/10/);
 f=fixture(); f.evalJs('startMic()'); f.w.onSpeech('подколола 10',false); f.evalJs('finishDict()');
 assert.equal(f.log.length,0); assert.match(f.nodes['#cmd'].value,/10/);
 f=fixture(); f.evalJs('startMic()'); f.w.onSpeech('история',true); await new Promise(r=>setTimeout(r,0)); f.w.onSpeechError('старый callback');
 assert.deepEqual(f.log,['история']); assert.doesNotMatch(f.nodes['#say'].textContent,/старый/);
 f=fixture(); f.evalJs('startMic()'); f.w.onSpeechError('Не расслышал');
 await new Promise(r=>setTimeout(r,300)); assert.equal(f.calls.filter(x=>x==='start:auto').length,2);
 f.w.onSpeechError('Не расслышал'); assert.match(f.nodes['#say'].textContent,/Не расслышал/);
 f=fixture(); f.evalJs('startMic()'); f.w.onSpeech('прием пищи',true); f.w.onSpeech('яблоко 100 грамм',false); f.w.onSpeech('яблоко 100 грамм',true); f.w.onSpeech('все',true);
 await new Promise(r=>setTimeout(r,0)); assert.deepEqual(f.log,['прием пищи и яблоко 100 грамм']);
 f=fixture(); f.evalJs("say('Уточнение',true)"); f.w.onTtsDone(); await new Promise(r=>setTimeout(r,350)); assert.ok(f.calls.includes('start:auto'));f.evalJs("discardDict('done')");
 // Actual Russian parser, not a stub.
 f=fixture();
 for (const [input,want] of [
  ['подколола полторы единицы','подколола 1.5 единицы'],
  ['подколол полтора','подколол 1.5'],
  ['пол единицы','0.5 единицы'],
  ['одна целая пять десятых','1.5'],
  ['две целых двадцать пять сотых','2.25'],
  ['два с половиной','2.5'],
  ['сто двадцать пять граммов','125 граммов'],
  ['двенадцать тридцать','12 30'],
  ['две пять','2 5'],
  ['два ноль','2 0'],
  ['одна целая пятнадцать десятых','1 целая 15 десятых']
 ]) assert.equal(f.evalJs('norm('+JSON.stringify(input)+')'),want,input);
 f=fixture(true,'вариант 2'); f.evalJs('startMic()');
 f.w.onSpeech('подколола пять единиц',true,['подколола пять единиц','подколола пол единицы']);
 assert.deepEqual(f.log,['подколола пол единицы']); assert.match(f.confirms[0],/0\.5/);
 f=fixture(true,null); f.evalJs('startMic()');
 f.w.onSpeech('подколола пять единиц',true,['подколола пять единиц','подколола пол единицы']);
 assert.equal(f.log.length,0); assert.match(f.nodes['#say'].textContent,/отменена/);
 f=fixture(); f.evalJs("S.settings.voiceEngine='vosk'; startMic()");
 assert.ok(f.calls.includes('start:vosk')); f.evalJs("discardDict('done')");
 const cmd=fs.readFileSync('app/src/main/assets/cmd.js','utf8');
 const response=[], writes=[];
 const cmdContext=vm.createContext({P:null,S:{mode:'meal'},$:()=>({value:''}),say:x=>response.push(x),save:()=>writes.push('save')});
 vm.runInContext(grammar+'\n'+cmd,cmdContext);
 await vm.runInContext("handle('подколола по уединиться')",cmdContext);
 assert.match(response.at(-1),/не добавлена/); assert.equal(writes.length,0);
 await vm.runInContext("handle('подколола две пять единиц')",cmdContext);
 assert.match(response.at(-1),/не добавлена/); assert.equal(writes.length,0);
 console.log('26 voice state, alternative selection, Russian number and safety scenarios OK');
})().catch(e=>{console.error(e);process.exit(1)});
