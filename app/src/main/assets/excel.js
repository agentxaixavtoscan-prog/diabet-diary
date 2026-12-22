'use strict';

// Build an uncompressed ZIP so the WebView can also export offline.
function workbookZip(files) {
  const encoder = new TextEncoder();
  const local = [], directory = [];
  let offset = 0, directorySize = 0;
  const crcTable = Uint32Array.from({length:256}, (_, value) => {
    for (let i=0; i<8; i++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    return value;
  });
  for (const [path,xml] of Object.entries(files)) {
    const name = encoder.encode(path), bytes = encoder.encode(xml);
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0,0x04034b50,true);
    header.setUint16(4,20,true);
    header.setUint16(12,33,true); // 1980-01-01
    header.setUint32(14,~crc,true);
    header.setUint32(18,bytes.length,true);
    header.setUint32(22,bytes.length,true);
    header.setUint16(26,name.length,true);
    const record = new DataView(new ArrayBuffer(46));
    record.setUint32(0,0x02014b50,true);
    record.setUint16(4,20,true);
    new Uint8Array(record.buffer).set(new Uint8Array(header.buffer,4),6);
    record.setUint32(42,offset,true);
    local.push(new Uint8Array(header.buffer),name,bytes);
    directory.push(new Uint8Array(record.buffer),name);
    offset += 30+name.length+bytes.length;
    directorySize += 46+name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,directory.length/2,true);
  end.setUint16(10,directory.length/2,true);
  end.setUint32(12,directorySize,true);
  end.setUint32(16,offset,true);
  const out = new Uint8Array(offset+directorySize+22);
  let pos = 0;
  for (const chunk of [...local,...directory,new Uint8Array(end.buffer)]) {
    out.set(chunk,pos);
    pos += chunk.length;
  }
  return out;
}

function excelReport(kind) {
  const date = key => Date.parse(key+'T00:00:00Z')/86400000+25569;
  const time = ts => (new Date(ts).getHours()*60+new Date(ts).getMinutes())/1440;
  const units = n => n == null ? null : Math.round(n*1000)/1000;
  if (kind === 'history') {
    // Use the actual timestamp of each event, not the containing meal's date.
    // An older injection without a known time keeps its date/time blank.
    const rows = [];
    const stamp = ts => Number.isFinite(ts) && ts > 0 ? [date(dkey(ts)),time(ts)] : [null,null];
    const foodsText = items => items.map(i => i.name+' '+fmtg(Math.max(0,i.grams-(i.left||0)))+' г'+
      (i.left > 0 ? ' (не съедено '+fmtg(i.left)+' г)' : '')).join(', ');
    const push = (m, ts, type, fields = {}) => {
      const link = m.injectionOnly ? [null,null] : stamp(m.ts);
      const bg = fields.bg, after = fields.after;
      rows.push({sort: Number.isFinite(ts) && ts > 0 ? ts : m.ts, row:[
        ...stamp(ts),type,fields.foods,fields.grams,fields.carbs,fields.plan,fields.calc,units(fields.ins),
        bg?.v,...stamp(bg?.ts),after?.v,...stamp(after?.ts),fields.legacy,...link
      ]});
    };
    for (const m of S.meals) {
      const T = totals(m);
      if (!m.injectionOnly && (m.items.length || m.given != null || m.bg0 || m.extras.length)) {
        push(m,m.ts,'Приём пищи',{
          foods:foodsText(m.items),grams:m.items.length ? r1(m.items.reduce((sum,i)=>sum+Math.max(0,i.grams-(i.left||0)),0)) : null,
          carbs:m.items.length ? T.eat : null,plan:m.items.length ? T.plan : null,calc:m.items.length ? T.doseEat : null,
          legacy:m.bg0?.v
        });
      }
      if (m.given != null) {
        push(m,m.givenTs,'Основной укол',{ins:m.given,bg:primaryBg(m),after:m.bg2,legacy:m.injectionOnly ? m.bg0?.v : null});
      }
      for (const e of m.extras) {
        if (e.kind==='food' && e.items.length) {
          push(m,e.ts,'Доп. еда',{foods:foodsText(e.items),grams:r1(e.items.reduce((sum,i)=>sum+Math.max(0,i.grams-(i.left||0)),0)),
            carbs:evCarbs(e),plan:r1(e.items.reduce((sum,i)=>sum+itemPlan(i),0))});
        } else if (e.kind==='insulin') {
          push(m,e.ts,'Подколка',{ins:e.units,bg:extraBg(e)});
        }
      }
    }
    return {
      title:'История', widths:[16,12,20,50,20,20,20,22,20,20,16,15,22,16,15,22,16,15],
      styles:{0:2,1:3,10:2,11:3,13:2,14:3,16:2,17:3},
      headers:['Дата события','Время события','Событие','Продукты','Съедено, г','Углеводы съедено, г','Углеводы по плану, г','Доза по съеденному, расчёт, ед','Инсулин введено, ед','Сахар при уколе, ммоль/л','Дата замера','Время замера','Сахар после основного укола, ммоль/л','Дата замера после укола','Время замера после укола','Старый замер при еде','Дата связанного приёма','Время связанного приёма'],
      rows:rows.sort((a,b)=>a.sort-b.sort).map(x=>x.row)
    };
  }
  if (kind === 'foods') return {
    title:'Продукты', widths:[38,22,22,22,23,42], styles:{4:4},
    headers:['Продукт','Углеводы, г/100 г','Белки, г/100 г','Жиры, г/100 г','Хвост после еды, ч:мин','Другие названия'],
    rows:S.foods.map(f => [f.name,f.c100,f.p100,f.f100,f.tailMinutes == null ? null : f.tailMinutes/1440,(f.alias || []).join(', ')])
  };
  if (kind === 'days') return {
    title:'По дням', widths:[16,13,16,22,21,30,18], styles:{0:2},
    headers:['Дата','Приёмов','Углеводы, г','Инсулин введено, ед','Доп. инсулин, ед','Инсулин по расчёту без записи, ед','Средний сахар'],
    rows:allDays().slice().reverse().map(key => {
      const d = dayData(key);
      return [date(key),d.n,d.carbs,units(d.insRec+d.exIns),units(d.exIns),d.insPlanOnly,d.avgBg == null ? null : r1(d.avgBg)];
    })
  };
  return {
    title:'Приёмы', widths:[16,12,16,48,20,20,14,19,21,16,15,38,19,19,19,18,16,48,24], styles:{0:2,1:3,10:3},
    headers:['Дата','Время','Период','Продукты','Углеводы съедено, г','Углеводы по плану, г','г на 1 ед','Доза расчётная, ед','Доза по съеденному, ед','Введено, ед','Время укола','Доп. еда','Доп. углеводы, г','Доп. инсулин, ед','Сахар при основном уколе','Сахар через '+S.settings.delay/60+' ч','Изменение','Подколки: время / ед / сахар','Старый замер при еде'],
    rows:S.meals.slice().sort((a,b) => a.ts-b.ts).map(m => {
      const {T,foods,ex} = mealRow(m);
      const before = primaryBg(m)?.v, after = m.bg2?.v;
      const extra = m.extras.filter(e=>e.kind==='insulin' && Number.isFinite(e.ts)).map(e=>dstr(e.ts)+' '+tstr(e.ts)+' / '+unitsText(e.units)+' ед / '+fmt(extraBg(e)?.v)).join('; ');
      return [date(dkey(m.ts)),time(m.ts),m.injectionOnly ? 'Подколка' : ZN[m.zone],foods,
        T.eat,T.plan,ratioOf(m),T.dosePlan,T.doseEat,units(m.given),m.givenTs ? time(m.givenTs) : null,
        ex,T.exC,units(T.exI),before,after,before != null && after != null ? r1(after-before) : null,extra,m.bg0?.v];
    })
  };
}

function excelBook(report) {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pack = 'http://schemas.openxmlformats.org/package/2006/';
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const column = i => String.fromCharCode(65+i);
  const cols = report.widths.map((w,i) => '<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('');
  const rows = [report.headers,...report.rows].map((row,index) => {
    const cells = row.map((value,i) => {
      if (value == null || value === '') return '';
      const ref = column(i)+(index+1);
      const style = index === 0 ? 1 : report.styles[i] || 0;
      const tag = '<c r="'+ref+'" s="'+style+'"';
      if (Number.isFinite(value)) return tag+'><v>'+value+'</v></c>';
      const text = esc(String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,''));
      return tag+' t="inlineStr"><is><t xml:space="preserve">'+text+'</t></is></c>';
    }).join('');
    return '<row r="'+(index+1)+'"'+(index ? '' : ' ht="36" customHeight="1"')+'>'+cells+'</row>';
  }).join('');
  const range = 'A1:'+column(report.headers.length-1)+(report.rows.length+1);
  return workbookZip({
    '[Content_Types].xml':'<Types xmlns="'+pack+'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+mime+'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+mime+'worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="'+mime+'styles+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="'+pack+'relationships"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="'+report.title+'" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+pack+'relationships"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+main+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+rows+'</sheetData><autoFilter ref="'+range+'"/></worksheet>',
    'xl/styles.xml':'<styleSheet xmlns="'+main+'"><numFmts count="3"><numFmt numFmtId="164" formatCode="dd.mm.yyyy"/><numFmt numFmtId="165" formatCode="hh:mm"/><numFmt numFmtId="166" formatCode="[h]:mm"/></numFmts>'+
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>'+
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF105C66"/><bgColor indexed="64"/></patternFill></fill></fills>'+
      '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
      '<cellXfs count="5"><xf xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>'+
      [164,165,166].map(id => '<xf xfId="0" numFmtId="'+id+'" applyNumberFormat="1"/>').join('')+
      '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  });
}

function exportExcel(kind) {
  try {
    const report = excelReport(kind);
    const bytes = excelBook(report);
    const name = 'diabet_'+kind+'_'+dkey(Date.now())+'.xlsx';
    if (window.Android) {
      const chunks = [];
      for (let i=0; i<bytes.length; i+=16384) chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
      const result = Android.saveExcel(name,btoa(chunks.join('')));
      if (result !== 'ok' && result !== true) {
        const messages = {
          invalid_name:'Android не принял имя файла Excel. Обнови приложение.',
          invalid_file:'Не удалось сформировать файл Excel. Повтори выгрузку.',
          no_space:'Android сообщил, что для записи файла недостаточно места.',
          storage_denied:'Android не разрешил записать файл в Загрузки.',
          storage_error:'Не удалось записать Excel в папку Загрузки. Повтори выгрузку.'
        };
        say(messages[result] || 'Не удалось сохранить файл Excel. Повтори выгрузку.');
        return;
      }
      say('Excel · '+report.title+'. Файл сохранён в Загрузки.',false,'Хорошо.');
    } else {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href),30000);
    }
  } catch (error) {
    say('Не удалось сформировать или сохранить Excel. Повтори выгрузку.');
  }
}
