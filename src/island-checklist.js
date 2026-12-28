// These six IDs are also used by the offline HTML export. The checkboxes' existing
// change handler owns per-plan persistence and count updates.
;(() => {
  const ids = ['ticket1','ticket2','stay','bus','pack','returnCheck'];
  const pending = {A:false,B:false};
  window.nativeChecklist = () => {
    const active=model.active, schedule=scheduleState(), forecast=returnForecast();
    const checked=new Set(state().checks);
    const row=(id,title,detail)=>({id,title,detail,done:checked.has(id)});
    const group=(title,icon,link,action,items)=>({title,icon,link,action,items});
    const danger=forecast.incomplete || forecast.arrival>forecast.target || forecast.capLate;
    const transitNote=byCar()?'联系司机，确认车牌和上车点。':'查公交班次和上车点，确认换乘。';
    const groups=[
      group('车票与住宿','train','改车次时间','is:ticket',[
        row('ticket1','核对去程高铁','1 月 1 日  '+schedule.out+'–'+schedule.in+'  深圳北 → 汕头站'),
        row('ticket2','核对返程高铁','1 月 2 日  '+showTime(forecast.departure)+' 发车  汕头站 → 深圳北'),
        row('stay','确认行李寄存和退房时间',plan().stay+'，提前问好到店路线。')
      ]),
      group('出发前一晚','book','查看交通','is:transit',[
        row('bus','确认进岛交通','查南澳大桥通告和班次。租电动车先核对限行、服务区和取还点。'),
        row('pack','收好随身物品','身份证、充电宝、防风外套和轻便背包。')
      ]),
      group('返程当天','clock','返程倒推','is:return',[
        row('returnCheck','午饭时核对出岛路况',transitNote+'目标 '+showTime(forecast.target)+' 前到汕头站。')
      ])
    ];
    return {
      active,title:plan().title,groups,pendingOnly:pending[active],
      total:ids.length,done:ids.filter(id=>checked.has(id)).length,
      alert:danger?'请检查返程安排，确认交通完整并留够进站时间。':'',
      notice:byId('localNotice').hidden?'':byId('localNotice').textContent.trim()
    };
  };
  window.islandChecklistAction = action => {
    const [,verb,active,id]=String(action).split(':');
    if(active!==model.active||document.body.dataset.page!=='checklist')return;
    if(verb==='filter')pending[active]=!pending[active];
    if(verb==='toggle'&&ids.includes(id))byId(id).click();
    window.syncApp?.();
  };
})();
