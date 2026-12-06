'use strict';
async function mountDayGraph(key) {
  const canvas = document.querySelector('#glucose-chart');
  const status = document.querySelector('#graph-status');
  const ctx = canvas.getContext('2d');
  const day = new Date(key + 'T00:00:00'), start = +day;
  day.setDate(day.getDate() + 1);
  const end = +day, duration = end - start;
  const meals = dayData(key).rows.filter(r => r.type === 'meal' || r.type === 'xfood');
  let points = [], left = start, span = duration;
  const pad = 32, top = 38;
  const width = () => canvas.clientWidth - pad - 10;
  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight, scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    ctx.scale(scale, scale);
    const bottom = h - 10;
    const x = t => pad + (t - left) / span * width();
    const y = v => top + (20 - v) / 40 * (bottom - top);
    ctx.font = '12px sans-serif'; ctx.textAlign = 'right';
    for (const v of [-20,-10,0,3.9,10,20]) {
      ctx.fillStyle = '#42585c'; ctx.fillText(String(v).replace('.', ','),pad-4,y(v)+4);
      ctx.fillStyle = '#dce6e3'; ctx.fillRect(pad,y(v),width(),1);
    }
    const step = [0.25,0.5,1,2,3,6,12].map(h => h*3600000).find(s => span/s <= width()/42) || duration;
    for (let t=start+Math.ceil((left-start)/step)*step;t<=left+span;t+=step) {
      ctx.textAlign = 'center'; ctx.fillStyle = '#42585c';
      ctx.fillText(t===end?'24:00':tstr(t), Math.max(pad,Math.min(w-18,x(t))),14);
    }
    ctx.save(); ctx.beginPath(); ctx.rect(pad,18,width(),bottom-18); ctx.clip();
    for (const m of meals) {
      ctx.fillStyle='#755399'; ctx.fillRect(x(m.ts),32,1,bottom-32);
      ctx.textAlign='center'; ctx.fillText('◆',x(m.ts),31);
    }
    const gradient = ctx.createLinearGradient(0,top,0,bottom);
    for (const [pos,color] of [[0,'#d19a00'],[0.25,'#d19a00'],[0.25,'#167467'],[0.4025,'#167467'],[0.4025,'#ce3434'],[1,'#ce3434']]) gradient.addColorStop(pos,color);
    ctx.strokeStyle=gradient; ctx.fillStyle=gradient; ctx.lineWidth=2;
    let prev=null;
    for (const p of points) {
      if (prev && p.ts-prev.ts <= 15*60000) {
        ctx.beginPath(); ctx.moveTo(x(prev.ts),y(prev.v)); ctx.lineTo(x(p.ts),y(p.v)); ctx.stroke();
      }
      ctx.fillRect(x(p.ts)-1,y(p.v)-1,2,2); prev=p;
    }
    ctx.restore();
  }
  const fingers = new Map();
  function gesture() {
    const [a,b] = fingers.values();
    return {mid:b===undefined?a:(a+b)/2, distance:b===undefined?0:Math.abs(a-b)};
  }
  canvas.onpointerdown = e => {canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId,e.clientX);};
  canvas.onpointermove = e => {
    if (!fingers.has(e.pointerId)) return;
    const old=gesture(); fingers.set(e.pointerId,e.clientX); const next=gesture();
    const origin=canvas.getBoundingClientRect().left+pad;
    const anchor=left+(old.mid-origin)*span/width();
    if (old.distance && next.distance) span=Math.max(3600000,Math.min(duration,span*old.distance/next.distance));
    left=Math.max(start,Math.min(end-span,anchor-(next.mid-origin)*span/width()));
    draw();
  };
  canvas.onlostpointercapture = e => fingers.delete(e.pointerId);
  const resize=new ResizeObserver(()=>{if(canvas.isConnected) draw(); else resize.disconnect();});
  resize.observe(canvas); draw();
  if (!S.settings.url) {status.textContent='Укажи адрес Nightscout в настройках.'; return;}
  status.textContent='Загружаю показания…';
  try {
    const data=await nsGet('/api/v1/entries/sgv.json?find[date][$gte]='+start+'&find[date][$lt]='+end+'&count=2000');
    if (!canvas.isConnected) return;
    points=data.filter(e=>e.date>=start && e.date<end && e.sgv>0 && Number.isFinite(Number(e.sgv))).map(conv).sort((a,b)=>a.ts-b.ts);
    status.textContent=points.length?'':'За эти сутки в Nightscout нет показаний.';
    draw();
  } catch (e) {status.textContent='Не удалось загрузить показания Nightscout. Проверь подключение и настройки.';}
}
