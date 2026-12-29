"""Smoke-test the actual extracted ZIP. Windows runs each CMD. Other systems exercise the same Node CLI."""
from pathlib import Path
from urllib.request import build_opener, ProxyHandler, Request
from urllib.error import HTTPError
import hashlib, tempfile, zipfile, os, socket, json, subprocess, time, sys

ROOT=Path(__file__).resolve().parents[1]
archive=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT/'build/TripBook-v3.6.2-pre.1-Windows-x64.zip'
digest=hashlib.sha256(archive.read_bytes()).hexdigest()
assert digest==Path(str(archive)+'.sha256').read_text().split()[0]
win=os.name=='nt'
opener=build_opener(ProxyHandler({}))
base='http://127.0.0.1:3000'
sessions='TripBook-Probe-362/local.json'
def get(path,key,body=None,runid=None,status=200):
    headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'}
    if runid: headers['X-TripBook-Run']=runid
    try:
        with opener.open(Request(base+path,data=body and json.dumps(body).encode(),headers=headers),timeout=7) as resp:
            assert status==resp.status
            return json.load(resp)
    except HTTPError as e:
        if e.code!=status: raise
def test(root,env):
    temp=Path(env['LOCALAPPDATA'])
    state=temp/sessions
    def run(command):
        if win:
            args=['cmd.exe','/d','/c',{'start':'一键启动','open':'打开检测页','stop':'停止检测'}[command]+'.cmd']
        else:
            args=['node','deploy/windows-probe/cli.mjs',command]
        return subprocess.Popen(args,cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    def wait(p,code=0):
        text=p.communicate(timeout=30)[0].decode('utf-8',errors='replace')
        if p.returncode!=code:
            print(text[:400] if '#control=' not in text else 'Control address hidden')
            raise RuntimeError('unexpected code '+str(p.returncode))
    def boot():
        p=run('start')
        for _ in range(300):
            if p.poll() is not None: wait(p);raise RuntimeError('start exited')
            if state.exists() and state.stat().st_size: return p,json.loads(state.read_text())['key']
            time.sleep(.1)
        p.terminate()
        raise RuntimeError('start timeout')
    def stop(p,key):
        if p.poll() is None:
            wait(run('stop'))
            wait(p)
        assert not state.exists()
    with socket.socket() as occupied:
        occupied.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE if win else socket.SO_REUSEADDR,1)
        occupied.bind(('127.0.0.1',3000))
        occupied.listen()
        wait(run('start'),2)
    print('OK occupied port refused')
    p,key=boot()
    try:
        wait(run('start'))
        wait(run('open'))
        assert get('/local/status',key)['results']==[]
        link=get('/local/link',key,{'address':'https://trial.test.nyat.app:45678'})
        assert link['svg'].startswith('<svg')
        mobile=link['url'].split('#check=')[1]
        get('/local/status',mobile,status=404)
        get('/v1/health','invalid',status=401)
        for osname in ('ios','android'):
            for network in ('cell','wifi'):
                runid=os.urandom(12).hex()
                assert get('/probe/edge',mobile,runid=runid)['ok']
                assert get('/v1/health',mobile,runid=runid)['protocol']==1
                assert get('/v1/auth/register',mobile,{'probe':'connection'},runid)['registration']=='invite'
                assert get('/probe/roundtrip',mobile,{'probe':'roundtrip'},runid)['ok']
                assert get('/probe/report',mobile,{'network':network,'os':osname,'ok':True},runid)['received']
        results=get('/local/status',key)['results']
        assert len(results)==4 and all(r['ok'] for r in results)
    finally: stop(p,key)
    print('OK start, duplicate start, open, QR, isolated probes, four results and stop')
    p,key=boot()
    try:
        assert get('/local/status',key)['results']==[]
        get('/local/link',key,{'address':'https://trial.test.nyat.app:45678'})
        get('/probe/edge',mobile,status=401)
    finally: stop(p,key)
    print('OK clean restart and invalidation')
with tempfile.TemporaryDirectory() as tmp:
    staging=Path(tmp)/'旅行 test'
    staging.mkdir()
    env=dict(os.environ,TRIPBOOK_PROBE_NO_OPEN='1',LOCALAPPDATA=tmp,TMPDIR=tmp,DATABASE_URL='disabled')
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        h=hashlib.sha256()
        for name in sorted(z.namelist()):
            assert name.startswith('TripBook-362/') and '..' not in name.split('/')
            h.update(name.encode()+b'\x00'+hashlib.sha256(z.read(name)).digest())
        print('Extracted file manifest SHA256',h.hexdigest(),flush=True)
        z.extractall(staging)
    root=staging/'TripBook-362'
    assert hashlib.sha256((root/'runtime/node.exe').read_bytes()).hexdigest()=='48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'
    if win: assert subprocess.check_output([str(root/'runtime/node.exe'),'-v']).strip()==b'v24.24.0'
    test(root,env)
    print('OK Windows x64 CMD smoke' if win else 'OK portable CLI smoke (not Windows)')
