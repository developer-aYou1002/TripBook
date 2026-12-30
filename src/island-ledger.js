// Nan'ao's two-person ledger already works in cents and has its own transport,
// price ranges and settlement rules. Use those functions for the native screen.
;(()=>{
  let active='',tab='entries',limit=40;
  const choices=()=>Array.from(byId('item').options,o=>({
    id:o.value,label:o.text,day:itemFor(o.value)?.[3]||''
  }));

  window.findBills=v=>{BillLookup.update(v);limit=40};
  window.nativeLedger=()=>{
    if(active!==model.active){active=model.active;limit=40;tab='entries'}
    const {entries,closed}=state(),bounds=totalRange(),ranges=rangesNow();
    let paid=0,expected=0;
    const groups=categories.map(key=>{
      const [a,e]=groupTotals(key),r=ranges[key];
      paid+=a;expected+=e;
      return {title:categoryNames[key],paid:money(a),estimate:money(e),
        note:r&&key!=='other'?rangeLabel(r)+' · 预计'+position(e,r):'参考预算未单列',
        over:!!r&&key!=='other'&&e>c(r[1]),ratio:e?a/e:0};
    });
    const names=splitNames();
    const data={active,tab,names,items:choices(),count:entries.length,
      paid:money(paid),expected:money(expected),pending:money(expected-paid),
      range:rangeLabel(bounds),status:'预计'+position(expected,bounds),
      paidStatus:entries.length?'实付'+position(paid,bounds):'尚无实付记录',
      progress:expected/Math.max(1,c(bounds[1])),over:expected>c(bounds[1])};
    if(tab==='entries'){
      const {found,lookup}=BillLookup.island(entries);
      data.lookup=lookup;
      data.rows=found.slice(-limit).reverse().map(e=>({
        ...e,title:labelFor(e.item),value:money(e.amount),payer:e.payer||'both',
        detail:dateName[e.day]+' · '+splitPayer(e)
      }));
      data.more=Math.min(40,Math.max(0,found.length-limit));
    }else if(tab==='budget'){
      data.groups=groups;
      data.rows=availableItems().map(item=>{
        const [id,,title]=item;
        return {id,title,closed:closed.includes(id),selected:isSelected(id),
          detail:'实付 '+money(amountFor(id))+' · 预计 '+money(expectedFor(item))};
      });
    }else{
      const {paid,due,balance,odd}=splitTotals(entries);
      data.rows=names.map((name,i)=>({title:name,detail:'已付 '+money(paid[i])+' · 应摊 '+money(due[i])}));
      const from=balance>0?1:0;
      data.transfer=balance?names[from]+' 补给 '+names[1-from]:entries.length?'已平摊，无需补款':'记账时选付款人即可计算补款';
      data.amount=balance?money(Math.abs(balance)):'';
      data.rule=splitRuleText(entries,names,odd);
    }
    return data;
  };

  // The standalone island export remains independent of the app bridge.
  if(!window.Native){
    const list=byId('expenseList'),head=byId('exportCsv').parentElement;
    head.classList.add('tb-lookup-head');
    head.insertAdjacentHTML('beforeend',BillLookup.controls);
    const controls=head.querySelector('.tb-lookup');
    function showResults(redrawn=false){
      const entries=state().entries;
      controls.hidden=!entries.length;
      const {lookup,found}=BillLookup.island(entries);
      BillLookup.bind(head,lookup,v=>{BillLookup.update(v);showResults()});
      if(entries.length&&(!redrawn||lookup.active))list.replaceChildren(...found.reverse().map(expenseRow));
    }
    const draw=drawLedger;
    drawLedger=()=>{draw();showResults(true)};
    showResults(true);
  }

  window.islandLedgerAction=(action,v={})=>{
    const [,op,key]=action.split(':');
    const bad=()=>{throw Error('账本已更新，请重新选择。')};
    if(active!==model.active)bad();
    if(op==='tab'&&['entries','budget','aa'].includes(key)){tab=key;limit=40}
    else if(op==='more')limit+=40;
    else if(op==='csv'&&state().entries.length)exportLedger();
    else if(op==='rename')byId('splitRename').click();
    else if(op==='close'||op==='estimate'){
      const item=availableItems().find(a=>a[0]===key);
      if(!item)bad();
      if(op==='close')setClosed(key,!state().closed.includes(key));
      else if(isSelected(key)){editEstimate(item,make('span'));drawLedger()}
    }else if(op==='save'||op==='delete'){
      const entry=state().entries.find(e=>e.id===v.id);
      if(v.active!==model.active||(v.id&&!entry))bad();
      if(op==='delete'){
        if(!entry)bad();
        removeEntry(entry);
      }else{
        const amount=Number(v.amount);
        if(!choices().some(o=>o.id===v.item)||!Object.hasOwn(dateName,v.day)||
           !['me','other','both'].includes(v.payer)||!Number.isInteger(amount)||amount<1||
           amount>999999900||typeof v.memo!=='string'||v.memo.length>80)
          throw Error('请核对金额、日期和付款人。');
        // Route both edits and inserts through the same form commit as quickExpense.
        resetForm();
        editable=entry?.id||null;
        byId('item').value=v.item;
        byId('payer').value=v.payer;
        byId('spentDay').value=v.day;
        byId('amount').value=String(amount/100);
        byId('memo').value=v.memo;
        logEntry({preventDefault(){}});
        showSnack((entry?'已修改 ':'已记录 ')+money(amount));
      }
    }
    window.syncApp?.();
  };
})();
