// Android 由 SQLite 持久化。独立 HTML 只会读写本文件的记录。
const StoragePort=(()=>{
 const bridge=window.Native;
 const fallback=()=>window.localStorage;
 const read=k=>bridge?(bridge.read(k)??null):fallback().getItem(k);
 const write=(k,v)=>{if(bridge){if(!bridge.write(k,v))throw Error('本机保存失败，请检查剩余空间或导出备份')}else fallback().setItem(k,v)};
 const remove=k=>{if(bridge){if(!bridge.remove(k))throw Error('删除未完成')}else fallback().removeItem(k)};
 const keys=()=>bridge?JSON.parse(bridge.keys()):Object.keys(fallback());
 const save=(name,mime,content)=>{
  if(bridge)return bridge.exportFile(name,mime,content);
  const url=URL.createObjectURL(new Blob([content],{type:mime+';charset=utf-8'})),a=document.createElement('a');
  a.download=name;a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 };
 return {bridge,read,write,keys,remove,save};
})();
