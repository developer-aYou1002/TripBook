// Windows-only operational counters. No trip text, upstream response, key,
// device identifier or destination goes into the counter database.
export const defaults=Object.freeze({
  deepseek:0,amap:0,threshold:80,monthlyDeepseek:0,weather:5000,places:5000,lbs:150000
});
const zero=Object.freeze({deepseek:0,amap:0});
const categories=['deepseek','weather','places','lbs'];
const labels={deepseek:'DeepSeek',amap:'高德',monthlyDeepseek:'DeepSeek',weather:'天气',places:'地点搜索',lbs:'路线及基础服务'};
export function validLimits(value,global=false){
  const expected=global?defaults:zero;
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===Object.keys(expected).length&&
    Object.keys(expected).every(k=>Object.hasOwn(value,k)&&Number.isInteger(value[k])&&
      (k==='threshold'?value[k]>=1&&value[k]<=100:value[k]>=0&&value[k]<=(Object.hasOwn(zero,k)?1000000:100000000)));
}
export function calendar(now=Date.now()){
  const day=new Date(now+8*3600000).toISOString().slice(0,10);
  return {day,month:day.slice(0,7)};
}
const empty=period=>({...period,deepseek:0,amap:0,weather:0,places:0,lbs:0,todayAmap:0,todayDeepseek:0,tokens:0});

// A separate schema keeps upgrades and old .tbk restores independent of the
// machine's service settings. Only the local db owner can create these tables.
export async function installMeter(owner){
  await owner.query(`CREATE SCHEMA IF NOT EXISTS tb_meter;
    CREATE TABLE IF NOT EXISTS tb_meter.daily(
      account text NOT NULL, day date NOT NULL,
      deepseek bigint NOT NULL DEFAULT 0, weather bigint NOT NULL DEFAULT 0,
      places bigint NOT NULL DEFAULT 0, lbs bigint NOT NULL DEFAULT 0,
      tokens bigint NOT NULL DEFAULT 0, PRIMARY KEY(day,account)
    );
    GRANT USAGE ON SCHEMA tb_meter TO tb_service;
    GRANT SELECT, INSERT, UPDATE ON tb_meter.daily TO tb_service`);
}
export async function counters(db,period=calendar()){
  const all=empty(period),accounts=new Map();
  const {rows}=await db.query(`SELECT account,sum(deepseek) AS deepseek,sum(weather) AS weather,
    sum(places) AS places,sum(lbs) AS lbs,sum(tokens) AS tokens,
    sum(CASE WHEN day=$1::date THEN deepseek ELSE 0 END) AS today_deepseek,
    sum(CASE WHEN day=$1::date THEN weather+places+lbs ELSE 0 END) AS today_amap
    FROM tb_meter.daily WHERE day BETWEEN $2::date AND $1::date GROUP BY account`,[period.day,period.month+'-01']);
  for(const r of rows){
    const u=empty(period);
    for(const k of [...categories,'tokens'])u[k]=Number(r[k]);
    u.amap=u.weather+u.places+u.lbs;
    u.todayDeepseek=Number(r.today_deepseek);
    u.todayAmap=Number(r.today_amap);
    for(const k of Object.keys(u))if(typeof u[k]==='number')all[k]+=u[k];
    accounts.set(r.account,u);
  }
  return {all,get:id=>accounts.get(id)||empty(period)};
}
export function report(totals,state,id,notify){
  const usage=id?totals.get(id):totals.all;
  const limits=id?{...(state.perUser[id]||zero),threshold:state.limits.threshold}:state.limits;
  const warnings=[];
  function warn(k,n,daily){
    const limit=limits[k];
    if(limit>0&&n*100>=limits.threshold*limit){
      notify?.(k==='deepseek'||k==='monthlyDeepseek'?'deepseek':'amap');
      warnings.push(labels[k]+(daily?' 今日':' 本月')+(n>=limit?'已达上限':'接近上限')+' · '+n+'/'+limit);
    }
  }
  warn('deepseek',usage.todayDeepseek,true);
  warn('amap',usage.todayAmap,true);
  if(!id){
    warn('monthlyDeepseek',usage.deepseek,false);
    for(const k of ['weather','places','lbs'])warn(k,usage[k],false);
  }
  return {usage,limits,warnings};
}
export function allowed(totals,state,id,category){
  if(!categories.includes(category))return false;
  const ai=category==='deepseek',key=ai?'deepseek':'amap',daily=ai?'todayDeepseek':'todayAmap';
  const user=state.perUser[id]||zero,limits=state.limits,total=totals.all;
  const below=(n,max)=>max===0||n<max;
  return below(totals.get(id)[daily],user[key])&&below(total[daily],limits[key])&&
    below(total[category],limits[ai?'monthlyDeepseek':category]);
}

// Serialize reservations across accounts before dispatching. A read followed
// by an unlocked write could overspend the last slot from two phones at once.
export async function reserve(pool,current,id,category,valid){
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(3120,1)');
    const period=calendar();
    const totals=await counters(db,period);
    if(!valid()||!allowed(totals,current(),id,category)){
      await db.query('ROLLBACK');return null;
    }
    await db.query(`INSERT INTO tb_meter.daily AS m(day,account,deepseek,weather,places,lbs)
      VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (day,account) DO UPDATE SET
      deepseek=m.deepseek+EXCLUDED.deepseek,weather=m.weather+EXCLUDED.weather,
      places=m.places+EXCLUDED.places,lbs=m.lbs+EXCLUDED.lbs`,
      [period.day,id,...categories.map(k=>Number(k===category))]);
    if(!valid()){await db.query('ROLLBACK');return null}
    await db.query('COMMIT');
    return period.day;
  }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e}
  finally{db.release()}
}

export async function addTokens(pool,id,day,tokens){
  if(day&&Number.isSafeInteger(tokens)&&tokens>0&&tokens<=100000000)
    await pool.query('UPDATE tb_meter.daily SET tokens=tokens+$3 WHERE account=$1 AND day=$2',[id,day,tokens]);
}
