export function createWorkspaceSync(client, key, status, replace) {
  const metaKey=key+':sync', backupKey=key+':backup';
  let meta={revision:0,pending:false}, busy=false, conflict=false, ready=false;
  const read=()=>{const s=localStorage.getItem(key); return s ? JSON.parse(s) : null;};
  const writeMeta=()=>localStorage.setItem(metaKey,JSON.stringify(meta));
  const valid=x=>x && x.version===1 && Array.isArray(x.events);
  async function remote() {
    const {data,error}=await client.rpc('kha_lab_workspace_get');
    if(error || !data || (data.payload!==null && !valid(data.payload))) throw new Error('Cloud unavailable');
    return data;
  }
  async function flush() {
    if(busy || !ready || conflict || !meta.pending) return;
    busy=true;
    try {
      while(meta.pending) {
        const snapshot=localStorage.getItem(key);
        status('Saving privately to your account…','saving');
        const {data,error}=await client.rpc('kha_lab_workspace_save',{p_payload:JSON.parse(snapshot),p_revision:meta.revision});
        if(error) {
          if(error.code==='40001') { conflict=true; status('Another window changed this workspace. Choose which copy to keep.','conflict'); }
          else status('Saved in this browser. Cloud save failed. Retry to sync.','error');
          return;
        }
        meta.revision=Number(data);
        meta.pending=localStorage.getItem(key)!==snapshot;
        writeMeta();
      }
      status('Saved privately to your account.','saved');
    } catch { status('Saved in this browser. Cloud save failed. Retry to sync.','error'); }
    finally { busy=false; }
  }
  async function open() {
    const local=read();
    if(local && !valid(local)) throw new Error('Invalid local workspace');
    meta=JSON.parse(localStorage.getItem(metaKey) || 'null') || {revision:0,pending:!!local};
    try {
      const cloud=await remote();
      ready=true;
      if(cloud.payload && !local) {
        localStorage.setItem(key,JSON.stringify(cloud.payload)); meta={revision:cloud.revision,pending:false};
      } else if(cloud.payload && local && JSON.stringify(cloud.payload)===JSON.stringify(local)) {
        meta={revision:cloud.revision,pending:false};
      } else if(cloud.payload && local && !meta.pending) {
        localStorage.setItem(key,JSON.stringify(cloud.payload));
        meta={revision:cloud.revision,pending:false};
      } else if(cloud.payload && local && meta.revision!==cloud.revision) {
        conflict=true;
      } else if(!cloud.payload && !local) {
        meta={revision:0,pending:false};
      } else if(!cloud.payload && local) {
        meta={revision:0,pending:true};
      }
      writeMeta();
      if(conflict) status('Local and account copies differ. Choose which copy to keep.','conflict');
      else if(meta.pending) status('Browser copy ready to sync.','saving');
      else status('Saved privately to your account.','saved');
    } catch {
      ready=false;
      status('Cloud unavailable. Changes are kept in this browser until you retry.','error');
    }
    return read();
  }
  function save(value) {
    localStorage.setItem(key,JSON.stringify(value));
    meta.pending=true; writeMeta();
    if(ready && !conflict) void flush();
    else status(conflict?'Local and account copies differ. Choose which copy to keep.':'Saved in this browser. Retry cloud sync.',conflict?'conflict':'error');
  }
  async function retry() { if(!ready) { const value=await open(); if(value) replace(value); if(!conflict) await flush(); } else if(conflict) status('Choose which copy to keep.','conflict'); else await flush(); }
  async function resolve(useLocal) {
    if(busy) return;
    try {
      const cloud=await remote();
      const local=read();
      if(local) localStorage.setItem(backupKey,JSON.stringify(local));
      meta={revision:cloud.revision,pending:useLocal && !!local};
      if(!useLocal) {
        const value=cloud.payload || {version:1,events:[]};
        localStorage.setItem(key,JSON.stringify(value)); replace(value);
      }
      writeMeta(); ready=true; conflict=false;
      if(meta.pending) await flush(); else status('Saved privately to your account.','saved');
    } catch { status('Could not resolve copies. Please retry.','conflict'); }
  }
  return {open,save,retry,resolve,start:flush};
}
