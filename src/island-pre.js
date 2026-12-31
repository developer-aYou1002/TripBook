// 将原有双方案的持久化入口限定到当前旅行，不影响网页版。
const IslandHost=(()=>{
 const id=new URLSearchParams(location.search).get('id')||'nanao';
 if(!/^[\w-]{1,64}$/.test(id))throw Error('无效行程');
 const key='tb_'+id;
 const record=JSON.parse(StoragePort.read(key)||'null');
 const getSlot=k=>k.endsWith('-before-import')?'undo':'data';
 const read=k=>{
  if(!record||!k.startsWith('shantou-nanao-dual-v2'))return null;
  const value=record[getSlot(k)];return value?JSON.stringify(value):null;
 };
 const save=(k,value)=>{
  if(!record||record.kind!=='nanao')throw Error('找不到该旅行');
  if(read(k)===value)return;
  const slot=getSlot(k);
  const copy={...record,modified:Date.now()};
  if(value===null)delete copy[slot];else copy[slot]=JSON.parse(value);
  if(slot==='data'&&copy.data)window.trackIslandChanges?.(record,copy);
  StoragePort.write(key,JSON.stringify(copy));
  record[slot]=copy[slot];record.modified=copy.modified;
  if(copy.journal)record.journal=copy.journal;
 };
 const exit=()=>location.replace('index.html');
 // 原有的 HTML / JSON / CSV 下载交给系统“另存为”，保持原始导出文档不带 App 桥接代码。
 if(window.Native){
  const refs=new Map(),create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
  URL.createObjectURL=obj=>{const url=create(obj);refs.set(url,obj);return url};
  URL.revokeObjectURL=url=>{refs.delete(url);revoke(url)};
  document.addEventListener('click',e=>{
    const link=e.target.closest('a[download]');if(!link)return;
    const blob=refs.get(link.href);if(!blob)return;
    e.preventDefault();refs.delete(link.href);
    // Blob.text 解码会剥离 UTF-8 BOM，导出 CSV 时补回以便表格软件识别中文。
    const mime=blob.type.split(';')[0];
    blob.text().then(text=>StoragePort.save(link.download,mime,mime==='text/csv'?'\uFEFF'+text:text)).catch(()=>alert('文件生成失败，请检查存储空间'));
  },true);
 }
 return {exit,record,store:{getItem:read,setItem:save,removeItem:k=>save(k,null)}};
})();
const localStorage=IslandHost.store;

window.islandPlanAccess=()=>window.Native?.planAccess?.(IslandHost.record.id)||
  window.TripSync?.planAccess?.(IslandHost.record.id)||'local';
