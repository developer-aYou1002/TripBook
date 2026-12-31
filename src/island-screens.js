// Native screens are a projection of the existing two itineraries. Keep scheduling,
// fare calculation, undo, imports and offline exports in their original model.
;(() => {
  const photos = Object.keys(scenery);
  const text = el => el?.textContent.trim() || '';
  const label = id => text(byId(id));
  const click = id => byId(id)?.click();
  const picture = img => {
    const name = img?.dataset.photo || img?.alt;
    return name ? photos.findIndex(p => p === name || p.replace(/实景$/, '') === name) : -1;
  };
  // Supply a single image on demand. Never serialize the photo album with the state.
  window.islandPhoto = index => scenery[photos[Number(index)]] || '';

  function step(row) {
    const card = cards.get(row.key);
    const lead = text(card?.querySelector('.card-content > p:not(.row-conflict,.my-note)'));
    const fare = transit.fare(row.key) || nearCost[row.key];
    const item = fare && itemFor(fare);
    const room = row.key === 'island1-3' && itemFor('room');
    const prices = [item, room].filter(Boolean);
    // Some original captions contain the starting quote. Show the current quote
    // after a price edit, without parsing or rewriting personal notes.
    let index = 0;
    const caption = !prices.length ? lead : lead.replace(/¥[\d,.]+/g, value => {
      const current = prices[index++];
      return current ? money(expectedFor(current)) : value;
    });
    const map = card?.querySelector('[data-map]');
    const segment = transit.openAt(row.key);
    const conflict = row.conflict ? text(card?.querySelector('.row-conflict')) : '';
    return {
      key:row.key, title:row.title, when:showPeriod(row.start,row.end),
      duration:Math.max(0,row.end - row.start), wait:row.wait || 0,
      lead:row.note || caption, caption, note:row.note || '', extra:text(card?.querySelector('details p')),
      place:map && !map.hidden ? map.dataset.map : '', segment:text(segment?.querySelector('span')),
      done:isDone(row.key), conflict,
      lock:row.lock === undefined ? '' : showTime(row.lock),
      fixed:!!row.fixed, terminal:!!row.terminal, pic:picture(card?.querySelector('figure img')),
      mode:transit.has(row.key) ? ({bus:'公交',taxi:'打车',bike:'电动车'})[transit.mode(row.key)] : ''
    };
  }

  function daySummary(group, index, rows) {
    const section = byId(group), side = section.querySelector('.side-note');
    const option = byId(group+'-transit');
    return {
      group, title:text(section.querySelector('.chapter h2')), name:notesFor[model.active][index],
      date:text(section.querySelector('.day-tag')), route:text(section.querySelector('.route-string')),
      pic:picture(section.querySelector('.chapter-cover img')),
      thumb:(model.active === 'A' ? [1,5] : [3,0])[index],
      count:rows.length, done:rows.filter(v => isDone(v.key)).length,
      range:rows.length ? showPeriod(rows[0].start,rows.at(-1).end) : '待安排',
      transit:option.hidden ? '' : text(option.querySelector('span')),
      sideTitle:text(side?.querySelector('summary')), side:text(side?.querySelector('p')),
      sidePic:picture(side?.querySelector('img')), sideMap:side?.querySelector('[data-map]')?.dataset.map || ''
    };
  }

  window.islandScreens = () => {
    const current = document.body.dataset.page;
    const day = plan().days.indexOf(current) + 1;
    const compact = document.body.classList.contains('compact');
    const page = day ? 'islandDay' : ({top:'island',return:'islandReturn',
      budget:'islandBudget',checklist:'islandChecklist'})[current];
    const web = current !== 'top' && (!day || compact);
    const {groups,forecast:f,problems} = scenario(), rows = groups.flat();
    const next = rows.find(r => !isDone(r.key));
    const hasRoute = f.rows.some(r => r.duration > 0);
    const [actual, expected] = categories.map(groupTotals).reduce(([a,b],[x,y]) => [a+x,b+y],[0,0]);
    return {
      sharing:typeof IslandHost!=='undefined'&&IslandHost.record?{
        id:IslandHost.record.id,title:IslandHost.record.title,date:IslandHost.record.start,archived:!!IslandHost.record.archived
      }:null,
      ...islandPlanView(), page, web, current, compact, day, active:model.active, title:plan().title, stay:plan().stay,
      notice:byId('localNotice').hidden ? '' : label('localNotice'),
      issue:problems.length ? label('travelStatus') : '', danger:levelOf(problems) === 'danger',
      ai:!!byId('na-edit'), checked:state().checks.length, photos:photos.length, pic:picture(byId('scenic')),
      days:plan().days.map((g,i)=>daySummary(g,i,groups[i])),
      steps:day && !compact ? groups[day-1].map(step) : [],
      done:rows.filter(r => isDone(r.key)).length, count:rows.length,
      next:next?.key || '', nextTitle:label('nextName'), nextWhen:label('nextWhen'),
      ticket:label('ticketValue'), departure:showTime(f.departure), ride:text(byId('homeRide').querySelector('span')),
      leaveLabel:label('homeLeaveLabel'), leave:label('homeLeave'), margin:label('homeMargin'),
      arrival:hasRoute ? showTime(f.arrival) : '待安排',
      late:byId('homeMarginLink').dataset.level !== 'ok',
      transit:text(byId('openTransit').querySelector('span')),
      budget:money(expected), actual:money(actual), range:rangeLabel(totalRange()),
      undo:!byId('undoChange').disabled, redo:!byId('redoChange').disabled
    };
  };

  function references() {
    const dialog = make('dialog');
    dialog.id = 'islandReferences';
    dialog.setAttribute('aria-label','行程资料与照片来源');
    const head = make('div','','dialog-head');
    const close = button('×','',()=>dialog.close());
    close.setAttribute('aria-label','关闭');
    head.append(make('h2','行程资料与照片来源'),close);
    dialog.append(head);
    for (const details of document.querySelectorAll('.foot details')) {
      const copy = details.cloneNode(true);
      copy.open = true;
      dialog.append(copy);
    }
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);
    dialog.showModal();
  }

  // The original issue list scrolls its HTML timeline to a problem. For a native
  // day, open that exact stop instead of leaving the user at the start of the day.
  function issues() {
    openIssues();
    const problems = scenario().problems;
    Array.from(byId('issuesList').children).forEach((button,index) => {
      const key = problems[index]?.key;
      if (!key || !plan().days.includes(groupOf(key))) return;
      button.addEventListener('click',() => journal.stop(key),{once:true});
    });
  }

  window.islandAction = action => {
    const [verb,key,target,after] = String(action).replace(/^is:/,'').split(':');
    const group = document.body.dataset.page, index = plan().days.indexOf(group);
    const activeDay = index >= 0 ? group : plan().days[0];
    const route = {top:'top',day1:plan().days[0],day2:plan().days[1],
      island1:plan().days[0],island2:plan().days[1],return:'return',budget:'budget',
      check:'checklist',checklist:'checklist'};
    if (Object.hasOwn(route,verb)) {
      if (document.body.classList.contains('compact')) changeView(false);
      journal.go(route[verb]);
      return;
    }
    switch (verb) {
      case 'islandPlanLock': chooseIslandPlan(key,'lock',true); break;
      case 'islandPlanUnlock': chooseIslandPlan(model.active,'unlock',true); break;
      case 'plan':
        if ((key === 'A' || key === 'B') && model.active !== key)
          document.querySelector('[data-select-plan="'+key+'"]').click();
        break;
      case 'view':
        if (index < 0) journal.go(activeDay);
        click('viewMode'); break;
      case 'add': openNew(group === 'return' ? 'return' : activeDay); break;
      case 'backup': click('openBackup'); break;
      case 'undo': click('undoChange'); break;
      case 'redo': click('redoChange'); break;
      case 'live': openLive(); break;
      case 'issues': issues(); break;
      case 'ticket': openTickets(); break;
      case 'trial': document.querySelector('.tips-note')?.click(); break;
      case 'share': sharePlan(); break;
      case 'refs': references(); break;
      case 'photo': {
        const i = photoNames.indexOf(photos[Number(key)]);
        showPhoto(Math.max(0,i));
        break;
      }
      case 'transit': click(index < 0 ? 'openTransit' : group+'-transit'); break;
      case 'segment':
        if (index>=0 && groupOrder(group).includes(key)) transit.open(index,key);
        break;
      case 'compare': click('na-compare'); break;
      case 'ai':
        if (index < 0) click('na-edit');
        else byId(group).querySelector('.na-tune')?.click();
        break;
      case 'stop': journal.stop(key); break;
      case 'edit': openSchedule(key); break;
      case 'move':
        if (index >= 0 && groupOrder(group).includes(key) && groupOrder(group).includes(target))
          moveItem(key,target,after === '1');
        break;
      case 'bill': quickExpense(key); break;
      case 'done': cards.get(key)?.querySelector('.step-done')?.click(); break;
    }
  };
})();
