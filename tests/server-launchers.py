"""Run the release launchers in a disposable Windows profile with the extracted runtime."""
from pathlib import Path
from urllib.request import Request, ProxyHandler, build_opener
import json, os, tempfile, subprocess, time, shutil
root = Path(os.environ['TRIPBOOK_PACKAGE'])
http = build_opener(ProxyHandler({}))
from win_test_folder import allow_test_profile
with tempfile.TemporaryDirectory() as tmp:
    allow_test_profile(tmp)
    env=dict(os.environ,LOCALAPPDATA=tmp,TRIPBOOK_NO_OPEN='1')
    state=Path(tmp)/'TripBook-Server/session.json'
    def run(name,folder=root):
        return subprocess.Popen(['cmd.exe','/d','/c',name+'.cmd'],cwd=folder,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    def finish(proc):
        output=proc.communicate(timeout=75)[0].decode('utf8',errors='replace')
        if proc.returncode!=0:
            raise RuntimeError('Launcher error' if '#control' in output else output[:300])
    config=subprocess.check_output([str(root/'runtime/node.exe'),'--input-type=module','-e',"""
      import {createTestPool} from './neon/test-pool.ts';
      import {newKey,snapshot,seal} from './deploy/windows-server/snapshot.mjs';
      const pool=await createTestPool(), db=await pool.connect(), secret=newKey();
      const data=seal(await snapshot(db),secret);db.release();await pool.end();
      console.log(JSON.stringify([secret,data.toString('hex')]));
    """],env=env)
    secret,buf=json.loads(config)
    for i in range(2):
        worker=run('一键启动')
        for _ in range(600):
            if state.exists() and state.stat().st_size:break
            if worker.poll() is not None:finish(worker);raise RuntimeError('startup failed')
            time.sleep(0.1)
        assert state.exists()
        key=json.loads(state.read_bytes())['key']
        def get(action,post=None):
            headers={'Authorization':'Bearer '+key,'X-TripBook-Origin':'https://sample.test.nyat.app:42100','X-TripBook-Unlock':secret}
            with http.open(Request('http://127.0.0.1:3001/'+action,data=post,headers=headers),timeout=100) as resp:
                return json.load(resp)
        try:
            finish(run('打开管理页'))
            if not i:
                assert not get('status')['running']
                assert get('install',bytes.fromhex(buf))['running']
            assert get('status')['version']=='3.14.1'
            assert get('status')['running']
            finish(run('一键启动'))
            assert json.loads(state.read_bytes())['key']==key
            dp=(state.parent/'settings.dpapi').read_bytes()
            assert secret.encode() not in dp and b'nyat.app' not in dp
            finish(run('立即备份'))
            assert Path(get('status')['backup']['file']).is_file()
        finally:
            finish(run('停止服务'))
            finish(worker)
            assert not state.exists()
    # Same current profile and data, two standalone program directories. Start an
    # earlier version fixture, then let the new CMD request backup, stop and restart.
    old=Path(tmp)/'earlier launch'
    shutil.copytree(root,old)
    script=old/'deploy/windows-server/server.mjs'
    script.write_text(script.read_text('utf8').replace("VERSION='3.14.1'", "VERSION='3.14.0'"),encoding='utf8')
    first=run('一键启动',old)
    for _ in range(800):
        if state.exists() and state.stat().st_size:break
        if first.poll() is not None:finish(first);raise RuntimeError('fixture stopped')
        time.sleep(0.1)
    oldkey=json.loads(state.read_bytes())['key']
    worker=run('一键更新')
    try:
        for _ in range(1500):
            if state.exists() and state.stat().st_size:
                key=json.loads(state.read_bytes())['key']
                if key!=oldkey:break
            if worker.poll() is not None:finish(worker);raise RuntimeError('upgrade stopped')
            time.sleep(0.1)
        assert key!=oldkey
        finish(first)
        finish(run('打开管理页'))
        info=get('status')
        assert info['running'] and info['version']=='3.14.1'
        assert (state.parent/'settings.dpapi').read_bytes()==dp
        assert any(f.read_bytes()==dp for f in (state.parent/'backups').glob('*.tbk.settings.dpapi'))
    finally:
        finish(run('停止服务'))
        finish(worker)
    print('OK first upgrade via CMD, encrypted settings and database retained')
    print('OK CMD launchers, profile protection, restart, backup and shutdown')
