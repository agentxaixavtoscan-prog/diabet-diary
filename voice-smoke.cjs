const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const core = fs.readFileSync('app/src/main/assets/core.js', 'utf8');
const grammar = core.slice(core.indexOf('const ONES ='),core.indexOf('const UNIT ='));
const src = core.slice(core.indexOf('/* ===== голос / вывод ===== */'));
function fixture(approve = true, choose, manual = false) {
  function element() {
    return {textContent:'',value:'',children:[],classList:{toggle(){}},
      appendChild(x){this.children.push(x);}, replaceChildren(){this.children=[];},
      setAttribute(){},addEventListener(k,fn){this['on'+k]=fn;},onclick:null};
  }
  const nodes = Object.fromEntries(['#say','#cmd','#mic','#voice-review','#voice-review-form',
    '#voice-review-rows','#voice-review-cancel','#voice-review-error'].map(x=>[x,element()]));
  const log=[], calls=[], confirms=[];
  const cancel=()=>nodes['#voice-review-cancel'].onclick();
  const submit=()=>nodes['#voice-review-form'].onsubmit({preventDefault(){}});
  const dialog=nodes['#voice-review'];
  dialog.open=false;
  dialog.close=function(){this.open=false;};
  dialog.showModal=function(){
    this.open=true;
    const entries=nodes['#voice-review-rows'].children;
    confirms.push(entries.map(e=>e.children[0].value+' '+e.children[1].textContent).join('\n'));
    if (manual) return;
    if (!approve || choose===null) return cancel();
    if (choose) {
      const ix=Number(choose.match(/(\d+)$/)?.[1]||1)-1;
      entries[0].children.at(-1).children[ix].onclick();
      confirms[confirms.length-1]=entries[0].children[0].value+' '+entries[0].children[1].textContent;
    }
    submit();
  };
  const sandbox={
    window:{},S:{settings:{dictSilence:5},mode:null},curMeal:()=>null,
    document:{createElement:element},render(){}, $:s=>nodes[s],console,
    setTimeout,clearTimeout,handle:async s=>{log.push(s)},
    Android:{startListening:engine=>calls.push('start:'+engine),cancelListening:()=>calls.push('cancel'),stopListening:()=>calls.push('stop'),speak:()=>calls.push('speak')}
  };
  Object.assign(sandbox.window,{Android:sandbox.Android,
    confirm:()=>{throw new Error('Unexpected browser confirm')},prompt:()=>{throw new Error('Unexpected browser prompt')}});
  const ctx=vm.createContext(sandbox);
  vm.runInContext(grammar+'\n'+src,ctx);
  const evalJs=s=>vm.runInContext(s,ctx);
  return {nodes,log,calls,confirms,evalJs,w:sandbox.window,submit,cancel,dialog};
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
 await new Promise(r=>setTimeout(r,0)); assert.deepEqual(f.log,['прием пищи и яблоко 100 г']);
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
 assert.equal(f.log.length,0); assert.match(f.nodes['#say'].textContent,/Ничего не записано/);
 f=fixture(); f.evalJs("S.settings.voiceEngine='vosk'; startMic()");
 assert.ok(f.calls.includes('start:vosk')); f.evalJs("discardDict('done')");
 // Exact user report: equivalent spellings are one option, one application review.
 f=fixture(true,undefined,true); f.evalJs('startMic()');
 f.w.onSpeech('овсяная каша 80г',true,['овсяная каша 80г','овсянаякаша 80грамм']);
 assert.equal(f.dialog.open,true); assert.equal(f.log.length,0);
 assert.equal(f.nodes['#voice-review-rows'].children.length,1);
 const row=f.nodes['#voice-review-rows'].children[0];
 assert.equal(row.children[0].value,'овсяная каша 80 г');
 assert.equal(row.children.length,2,'equivalent spellings must not be presented twice');
 f.evalJs('startMic()'); assert.equal(f.calls.filter(x=>x.startsWith('start:')).length,1);
 f.submit(); assert.deepEqual(f.log,['овсяная каша 80 г']); assert.equal(f.dialog.open,false);
 // Different quantities remain separate choices and require a positive confirmation.
 f=fixture(true,undefined,true); f.evalJs('startMic()');
 f.w.onSpeech('овсяная каша 80г',true,['овсяная каша 8 грамм','овсяная каша 80г']);
 const differing=f.nodes['#voice-review-rows'].children[0];
 assert.equal(differing.children.at(-1).children.length,2);
 differing.children.at(-1).children[1].onclick(); assert.equal(f.log.length,0);
 f.submit(); assert.deepEqual(f.log,['овсяная каша 8 г']);
 // Cancel via Android Back writes nothing, old native callbacks do not re-open review.
 f=fixture(true,undefined,true); f.evalJs('startMic()'); f.w.onSpeech('овсяная каша 80г',true);
 f.dialog.oncancel({preventDefault(){}}); f.w.onSpeech('овсяная каша 8г',true);
 assert.equal(f.log.length,0); assert.equal(f.dialog.open,false);
 // Multiple phrases are reviewed together exactly once.
 f=fixture(true,undefined,true); f.evalJs('startMic()');
 f.w.onSpeech('прием пищи',true); f.w.onSpeech('овсяная каша 80г',true,['овсянаякаша 80 грамм']);
 f.w.onSpeech('все',true);
 assert.equal(f.confirms.length,1); assert.equal(f.nodes['#voice-review-rows'].children.length,2);
 f.submit(); assert.deepEqual(f.log,['прием пищи и овсяная каша 80 г']);
 // A blank edited field must not be submitted; then corrected text can be submitted.
 f=fixture(true,undefined,true); f.evalJs('startMic()'); f.w.onSpeech('овсяная каша 80г',true);
 const editable=f.nodes['#voice-review-rows'].children[0].children[0];
 editable.value=''; f.submit(); assert.equal(f.log.length,0); assert.ok(f.nodes['#voice-review-error'].textContent);
 editable.value='овсяная каша 75 г'; f.submit(); assert.deepEqual(f.log,['овсяная каша 75 г']);
 assert.notEqual(f.evalJs("voiceChoiceKey('подколола 1 5 единиц')"),f.evalJs("voiceChoiceKey('подколола 15 единиц')"));
 const cmd=fs.readFileSync('app/src/main/assets/cmd.js','utf8');
 const response=[], writes=[];
 const cmdContext=vm.createContext({P:null,S:{mode:'meal'},$:()=>({value:''}),say:x=>response.push(x),save:()=>writes.push('save')});
 vm.runInContext(grammar+'\n'+cmd,cmdContext);
 await vm.runInContext("handle('подколола по уединиться')",cmdContext);
 assert.match(response.at(-1),/не добавлена/); assert.equal(writes.length,0);
 await vm.runInContext("handle('подколола две пять единиц')",cmdContext);
 assert.match(response.at(-1),/не добавлена/); assert.equal(writes.length,0);
 console.log('Voice state, app-native review, Russian numbers, food spelling, cancellation and safety scenarios OK');
})().catch(e=>{console.error(e);process.exit(1)});
