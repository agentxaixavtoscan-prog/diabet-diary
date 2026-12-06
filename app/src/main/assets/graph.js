'use strict';
const graphGap = 15 * 60000;
function glucoseAt(points, time) {
  const index = points.findIndex(p => p.ts >= time);
  if (index < 0) return null;
  const next = points[index];
  if (next.ts === time) return next.v;
  const prev = points[index-1];
  if (!prev || next.ts-prev.ts > graphGap) return null;
  return prev.v + (next.v-prev.v) * (time-prev.ts)/(next.ts-prev.ts);
}
function graphLimits(points, left, right) {
  const values = points.filter(p => p.ts >= left && p.ts <= right).map(p => p.v);
  for (const edge of [left,right]) {
    const v = glucoseAt(points, edge);
    if (v !== null) values.push(v);
  }
  if (!values.length) return [0,25];
  const clamp = v => Math.max(0, Math.min(25,v));
  const min = clamp(Math.min(...values)), max = clamp(Math.max(...values));
  const margin = Math.max(0.5,(max-min)*0.07);
  return [clamp(Math.floor(min-margin)),clamp(Math.ceil(max+margin))];
}
async function mountDayGraph(key) {
  const canvas = document.querySelector('#glucose-chart');
  const status = document.querySelector('#graph-status');
  const ctx = canvas.getContext('2d');
  const day = new Date(key + 'T00:00:00'), start = +day;
  day.setDate(day.getDate() + 1);
  const end = +day, duration = end - start;
  const events = dayData(key).rows;
  const symbols = {meal:'🍽️', xfood:'🍬', xins:'💉'};
  const titles = {meal:'Приём пищи', xfood:'Доп. еда', xins:'Подколка'};
  const selected = events.find(row => graphEventId(row) === graphFocus);
  let points = [], span = selected ? 3600000 : duration;
  let left = selected ? Math.max(start, Math.min(end-span, selected.ts-span/2)) : start;
  if (selected) document.querySelector('#graph-selection').textContent =
    symbols[selected.type] + ' ' + titles[selected.type] + ' · ' + tstr(selected.ts);
  const pad = 32;
  const width = () => canvas.clientWidth - pad - 10;
  function draw() {
    const w = canvas.clientWidth, scale = window.devicePixelRatio || 1;
    const x = t => pad + (t - left) / span * width();
    const [low,high] = graphLimits(points,left,left+span);
    const plotHeight = 235;
    const depth = v => (high-v)/(high-low)*plotHeight;
    const markers = [];
    let top = 24;
    for (const row of events) {
      if (row.ts < left || row.ts > left + span) continue;
      const cx = Math.max(pad+12,Math.min(w-14,x(row.ts)));
      const value = glucoseAt(points,row.ts);
      let offset = (value === null ? plotHeight : depth(Math.max(low,Math.min(high,value))))-14;
      while (markers.some(m => Math.abs(cx-m.cx)<25 && Math.abs(offset-m.offset)<25)) offset -= 26;
      markers.push({row,cx,offset});
      top = Math.max(top,32-offset);
    }
    const bottom = top+plotHeight, h = Math.ceil(bottom+10);
    canvas.style.height = h+'px';
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    ctx.scale(scale, scale);
    const y = v => top+depth(v);
    ctx.font = '12px sans-serif'; ctx.textAlign = 'right';
    const tick = high-low > 12 ? 5 : high-low > 6 ? 2 : 1;
    const ticks = [low,high];
    for (let v=Math.ceil(low/tick)*tick; v<high; v+=tick) {
      if (y(low)-y(v)>14 && y(v)-y(high)>14) ticks.push(v);
    }
    for (const v of ticks) {
      ctx.fillStyle = '#42585c'; ctx.fillText(String(v).replace('.', ','),pad-4,y(v)+4);
      ctx.fillStyle = '#dce6e3'; ctx.fillRect(pad,y(v),width(),1);
    }
    const step = [0.25,0.5,1,2,3,6,12].map(h => h*3600000).find(s => span/s <= width()/42) || duration;
    for (let t=start+Math.ceil((left-start)/step)*step;t<=left+span;t+=step) {
      ctx.textAlign = 'center'; ctx.fillStyle = '#42585c';
      ctx.fillText(t===end?'24:00':tstr(t), Math.max(pad,Math.min(w-18,x(t))),14);
    }
    ctx.save(); ctx.beginPath(); ctx.rect(pad,top,width(),bottom-top); ctx.clip();
    const gradient = ctx.createLinearGradient(0,y(25),0,y(0));
    for (const [pos,color] of [[0,'#d19a00'],[(25-10)/25,'#d19a00'],[(25-10)/25,'#167467'],[(25-3.9)/25,'#167467'],[(25-3.9)/25,'#ce3434'],[1,'#ce3434']]) gradient.addColorStop(pos,color);
    ctx.strokeStyle=gradient; ctx.fillStyle=gradient; ctx.lineWidth=2;
    let prev=null;
    for (const p of points) {
      if (prev && p.ts-prev.ts <= graphGap) {
        ctx.beginPath(); ctx.moveTo(x(prev.ts),y(prev.v)); ctx.lineTo(x(p.ts),y(p.v)); ctx.stroke();
      }
      ctx.fillRect(x(p.ts)-1,y(p.v)-1,2,2); prev=p;
    }
    ctx.restore();
    ctx.font = '17px sans-serif'; ctx.textAlign = 'center';
    for (const {row,cx,offset} of markers) {
      const cy = top+offset;
      ctx.beginPath(); ctx.arc(cx,cy,11,0,Math.PI*2);
      ctx.fillStyle = row===selected ? '#ffdf91' : '#e5efee'; ctx.fill();
      if (row===selected) {ctx.strokeStyle='#7a5200'; ctx.lineWidth=2; ctx.stroke();}
      ctx.fillStyle='#153535'; ctx.fillText(symbols[row.type],cx,cy+6);
    }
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
