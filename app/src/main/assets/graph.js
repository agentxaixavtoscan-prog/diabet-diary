'use strict';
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
    const lanes = [], markers = [];
    for (const row of events) {
      if (row.ts < left || row.ts > left + span) continue;
      const cx = Math.max(pad+12, Math.min(w-14, x(row.ts)));
      let lane = lanes.findIndex(last => cx-last >= 26);
      if (lane === -1) lane = lanes.length;
      lanes[lane] = cx;
      markers.push({row, cx, cy:32+lane*26});
    }
    const top = 25 + lanes.length*26, h = top+245;
    canvas.style.height = h+'px';
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    ctx.scale(scale, scale);
    const bottom = h - 10;
    const y = v => top + (25-v)/25 * (bottom-top);
    ctx.font = '12px sans-serif'; ctx.textAlign = 'right';
    for (const v of [0,3.9,10,15,20,25]) {
      ctx.fillStyle = '#42585c'; ctx.fillText(String(v).replace('.', ','),pad-4,y(v)+4);
      ctx.fillStyle = '#dce6e3'; ctx.fillRect(pad,y(v),width(),1);
    }
    const step = [(25-10)/25,0.5,1,2,3,6,12].map(h => h*3600000).find(s => span/s <= width()/42) || duration;
    for (let t=start+Math.ceil((left-start)/step)*step;t<=left+span;t+=step) {
      ctx.textAlign = 'center'; ctx.fillStyle = '#42585c';
      ctx.fillText(t===end?'24:00':tstr(t), Math.max(pad,Math.min(w-18,x(t))),14);
    }
    ctx.font = '17px sans-serif'; ctx.textAlign = 'center';
    for (const {row,cx,cy} of markers) {
      ctx.beginPath(); ctx.arc(cx,cy,11,0,Math.PI*2);
      ctx.fillStyle = row===selected ? '#ffdf91' : '#e5efee'; ctx.fill();
      if (row===selected) {ctx.strokeStyle='#7a5200'; ctx.lineWidth=2; ctx.stroke();}
      ctx.fillStyle='#153535'; ctx.fillText(symbols[row.type],cx,cy+6);
    }
    ctx.save(); ctx.beginPath(); ctx.rect(pad,top,width(),bottom-top); ctx.clip();
    const gradient = ctx.createLinearGradient(0,top,0,bottom);
    for (const [pos,color] of [[0,'#d19a00'],[(25-10)/25,'#d19a00'],[(25-10)/25,'#167467'],[(25-3.9)/25,'#167467'],[(25-3.9)/25,'#ce3434'],[1,'#ce3434']]) gradient.addColorStop(pos,color);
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
