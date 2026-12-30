// Read-only, session-local filters. Keep names, dates and cent totals out of sync data.
const BillLookup=(()=>{
  let owner='',q='',day='',payer='';
  const option=(key,label)=>({key:String(key),label});
  const clean=value=>String(value??'').normalize('NFKC').toLowerCase().trim();
  function update(v={}){
    q=String(v.q||'').trim().slice(0,64);
    day=String(v.day??'');payer=String(v.payer??'');
  }
  function scope(key){
    if(owner!==key){owner=key;update()}
  }
  function scan(entries,{days,payers,cat='',catLabel='',cents,payerId,fields,format}){
    if(!entries.length)update();
    const date=days.find(x=>x.key===day),who=payers.find(x=>x.key===payer);
    if(!date)day='';
    if(!who)payer='';
    const words=clean(q).split(/\s+/).filter(Boolean);
    // Prices shown with a currency sign or thousands separators can be pasted back.
    const terms=words.map(w=>/^¥?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?元?$/.test(w)
      ?Math.round(Number(w.replace(/[¥,元]/g,''))*100):w);
    const found=[];
    let total=0;
    for(const e of entries){
      if((cat&&cat!==e.category)||(day&&day!==String(e.day))||(payer&&payer!==String(payerId(e))))continue;
      const value=cents(e);
      if(terms.length){
        const contents=clean(fields(e).join(' '));
        if(!terms.every(term=>typeof term==='number'?value===term:contents.includes(term)))continue;
      }
      total+=value;found.push(e);
    }
    const summary=[catLabel,day&&date.label,payer&&who.label,q].filter(Boolean).join(' · ');
    return {found,lookup:{days,payers,q,day,payer,summary,active:!!summary,matches:found.length,subtotal:format(total)}};
  }
  function custom(t,p,items,cat){
    scope(t.id+':'+t.active);
    const who=i=>i<0?'共同支付':t.names[i];
    return scan(p.entries,{
      days:[option('','全部日期'),...p.days.map((d,i)=>option(i,'第 '+(i+1)+' 天 · '+T.dayName(t.start,i)))],
      payers:[option('','全部付款人'),option(-1,who(-1)),...t.names.map((v,i)=>option(i,v))],
      cat,catLabel:T.category[cat],cents:e=>T.dollar(e.amount),payerId:e=>e.payer,format:T.fmt,
      fields:e=>{
        const item=items.get(e.item);
        return [e.title,e.memo,T.category[e.category],who(e.payer),item?.title||'额外支出',item?.place];
      }
    });
  }
  function island(entries){
    scope(model.active);
    const names=splitNames(),who=e=>e.payer||'both';
    return scan(entries,{
      days:[option('','全部日期'),...['pre','01-01','01-02'].map(k=>option(k,dateName[k]))],
      payers:[option('','全部付款人'),option('both','共同支付'),option('me',names[0]),option('other',names[1])],
      cents:e=>e.amount,payerId:who,format:money,
      fields:e=>[labelFor(e.item),categoryNames[categoryFor(e.item)],e.memo,splitPayer(e,true)]
    });
  }
  // Reuse the same plain HTML controls in both browser ledgers.
  function bind(host,lookup,apply){
    const button=host.querySelector('[data-bill-find]'),status=host.querySelector('.tb-lookup-result');
    button.onclick=()=>{
      const box=document.createElement('dialog');
      box.className='tb-find';box.setAttribute('aria-label','查找账目');
      box.innerHTML='<form><div class="tb-find-head"><strong>查找账目</strong><button type="button" data-cancel>取消</button></div>'+
        '<label>关键词<input type="search" name="q" maxlength="64" autocomplete="off" placeholder="名称、备注、地点或金额"></label>'+
        '<label>日期<select name="day"></select></label><label>付款人<select name="payer"></select></label>'+
        '<div class="tb-find-foot"><button type="button" data-clear>清空</button><button type="submit">应用</button></div></form>';
      const form=box.querySelector('form');
      form.elements.q.value=lookup.q;
      for(const name of ['day','payer']){
        const menu=form.elements[name];
        for(const o of lookup[name+'s'])menu.add(new Option(o.label,o.key));
        menu.value=lookup[name];
      }
      const finish=v=>{
        box.close();box.remove();
        if(v&&button.isConnected)apply(v);
      };
      box.oncancel=event=>{event.preventDefault();finish()};
      box.querySelector('[data-cancel]').onclick=()=>finish();
      box.querySelector('[data-clear]').onclick=()=>finish({clear:true});
      form.onsubmit=event=>{event.preventDefault();finish(Object.fromEntries(new FormData(form)))};
      document.body.append(box);box.showModal();
    };
    status.hidden=!lookup.active;
    if(!lookup.active)return;
    status.innerHTML='<div><strong></strong><small></small></div><button type="button">清除筛选</button>';
    status.querySelector('strong').textContent=lookup.matches?lookup.matches+' 笔 · 小计 '+lookup.subtotal:'没有匹配的账目';
    status.querySelector('small').textContent=lookup.summary;
    status.querySelector('button').onclick=()=>apply({clear:true});
  }
  const controls='<div class="tb-lookup"><button type="button" data-bill-find><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="M15 15L21 21"/></svg>查账</button><div role="status" hidden class="tb-lookup-result"></div></div>';
  return {update,scope,custom,island,bind,controls};
})();
