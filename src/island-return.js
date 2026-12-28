// The native return screen shares every edit with the original schedule and ledger.
// Temporary delays and the two confirmation checks retain their session-only scope.
;(() => {
  const value = id => byId(id).textContent.trim();
  const emit = (id,name) => byId(id).dispatchEvent(new Event(name,{bubbles:true}));
  window.nativeReturn = () => {
    const f = returnForecast();
    const ok = f.rows.some(row => row.duration>0);
    const paid = byId('rideCost').querySelector('small');
    return {
      train:state().train, presets:presets.map(t=>t.dataset.train),
      buffer:+byId('buffer').value, options:Array.from(byId('buffer').options,x=>+x.value),
      cap:byId('capTarget').checked, target:showTime(f.target),
      end:value('packAt'), verb:value('leaveLabel'), leave:value('leave'),
      arrival:value('arrive'), margin:value('homeMargin'),
      ideal:value('idealCaption')+' '+value('idealLeave'),
      level:byId('scheduleStatus').dataset.level, status:value('scheduleStatus'),
      car:byCar(), busName:byId('busPrice').previousElementSibling.textContent,
      busPrice:value('busPrice'), carPrice:value('carPrice'),
      total:value('forecast'), diff:byId('rideCost').querySelector('strong')?.nextElementSibling?.textContent || '',
      paid:paid?.textContent || '', help:value('rideHelp'), minutes:itemDuration('ride-0'),
      fare:estimateFor(itemFor('ride'))/100, booked:byId('booked').checked, verified:byId('roadOK').checked,
      advice:value('rideAdvice'), caution:byId('rideAdvice').classList.contains('caution'),
      tips:Array.from(byId('rideSteps').children,el=>el.textContent),
      lag:trialLag, trial:value('trialResult'), risk:byId('trialResult').dataset.level,
      complete:ok&&!f.incomplete, station:value('stationPlan'),
      alert:byId('travelStatus').hidden?'':value('travelStatus'),
      undo:!byId('undoChange').disabled, redo:!byId('redoChange').disabled,
      steps:f.rows.map(r=>({
        key:r.key, title:r.title, when:showPeriod(r.start,r.end), duration:r.duration,
        conflict:r.conflict || 0, lock:r.lock===undefined?'':showTime(r.lock), done:isDone(r.key),
        note:r.note || '', transit:transit.has(r.key)
      }))
    };
  };
  window.returnAction = (action,payload={}) => {
    const [verb,key,minutes] = action.slice(4).split(':');
    switch(verb) {
      case 'time': {
        const time=key+':'+minutes;
        if(!/^(1[6-9]|2[0-3]):[0-5]\d$/.test(time)) return showSnack('请设置 16:00 到 23:59 的发车时间');
        byId('train').value=time;emit('train','input');break;
      }
      case 'mode': if(key==='bus'||key==='car') chooseRide(key); break;
      case 'transit': transit.open(2,key); break;
      case 'buffer':
        if(Array.from(byId('buffer').options).some(x=>x.value===key)) {
          byId('buffer').value=key; emit('buffer','change');
        }
        break;
      case 'cap': byId('capTarget').click();break;
      case 'booked': byId('booked').click();break;
      case 'verified': byId('roadOK').click();break;
      case 'quote': {
        const price=Number(payload.fare), duration=Number(payload.minutes);
        if(!Number.isFinite(price)||price<.01||price>9999999||!Number.isInteger(duration)||duration<1||duration>600)
          return showSnack('请核对整车费用与导航时间');
        if(c(price)!==estimateFor(itemFor('ride'))) {
          byId('rideFare').value=String(c(price)/100);emit('rideFare','input');
        }
        if(duration!==itemDuration('ride-0')) {
          resetConfirmation();
          byId('rideMinutes').value=String(duration);emit('rideMinutes','input');
        }
        break;
      }
      case 'lag':
        all('[data-lag]').find(button=>button.dataset.lag===key)?.click();break;
      case 'delay': document.querySelector('.tips-note')?.click();break;
      case 'issues': {
        window.islandAction('is:issues');
        const problems=scenario().problems;
        Array.from(byId('issuesList').children).forEach((button,index)=>{
          const target=problems[index]?.key;
          if(target && groupOf(target)==='return')
            button.addEventListener('click',()=>openSchedule(target),{once:true});
        });
        break;
      }
      case 'edit': openSchedule(key);break;
      case 'add': openNew('return');break;
      case 'bill': quickExpense(key);break;
      case 'done': cards.get(key)?.querySelector('.step-done')?.click();break;
      case 'undo': byId('undoChange').click();break;
      case 'redo': byId('redoChange').click();break;
    }
  };
})();
