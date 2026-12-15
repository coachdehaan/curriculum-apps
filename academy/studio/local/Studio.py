"""Private Teacher Studio. Run with Python 3.12 or pass a test destination."""
import datetime, json, os, re, secrets, shutil, sys, threading, webbrowser
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

lock = threading.Lock()
active = {}
secret = secrets.token_hex(24)
def save(folder, m):
    tmp = folder / 'manifest.tmp'
    tmp.write_text(json.dumps(m, indent=2), encoding='utf8')
    tmp.replace(folder / 'manifest.json')

def read(folder):
    m = json.loads((folder/'manifest.json').read_text(encoding='utf8'))
    if m['id'] != folder.name or m['file'] not in ('original.webm','original.mp4'):
        raise ValueError('Invalid manifest')
    return m

def listings():
    rows = []
    for p in sorted(root.glob('*/manifest.json'), reverse=True):
        try:
            m = read(p.parent)
            m['bytes'] = (p.parent/m['file']).stat().st_size
            if m['state']=='pending' and m['id'] not in active:
                m['state']='interrupted'
            rows.append(m)
        except (KeyError,OSError,ValueError):
            continue
    return dict(path=str(root),free=shutil.disk_usage(root).free,rows=rows)

def update(route, data):
    if route=='list':
        return listings()
    if route=='begin':
        if shutil.disk_usage(root).free < 128*1024**2:
            raise ValueError('Less than 128 MiB free')
        meta=json.loads(data)
        now=datetime.datetime.now(datetime.timezone.utc)
        key=now.strftime('%Y%m%dT%H%M%SZ-')+secrets.token_hex(5)
        folder=root/key
        folder.mkdir()
        name='original.mp4' if meta['mime'].startswith('video/mp4') else 'original.webm'
        m=dict(id=key, timestamp=now.isoformat(), file=name, state='pending',
               review='Unreviewed', capture=meta, bytes=0)
        (folder/name).touch(exist_ok=False)
        save(folder,m)
        active[key]=0
        return m
    op,key,arg=route.split('/')
    if not re.fullmatch(r'\d{8}T\d{6}Z-[a-f0-9]{10}',key):
        raise ValueError('Invalid ID')
    folder=root/key
    m=read(folder)
    if op=='review' and arg in ('Keep','Retake','Unreviewed'):
        m['review']=arg
        save(folder,m)
        return m
    if active.get(key)!=int(arg) or m['state']!='pending':
        raise ValueError('Closed take or wrong byte offset')
    path=folder/m['file']
    if path.stat().st_size!=int(arg):
        raise ValueError('Original changed')
    if op=='chunk':
        with path.open('ab') as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        active[key]+=len(data)
        return active[key]
    if op not in ('finish','interrupt'):
        raise ValueError('Unknown operation')
    m.update(bytes=int(arg),state='saved' if op=='finish' and int(arg) else 'interrupted',
             elapsedSeconds=json.loads(data))
    save(folder,m)
    del active[key]
    return m

class Studio(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def headers_for(self,kind,size,code=200):
        self.send_response(code)
        self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(size))
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    def reply(self,data,kind='application/json',code=200):
        self.headers_for(kind,len(data),code)
        self.end_headers()
        self.wfile.write(data)
    def allowed(self):
        return self.headers.get('Host')==host and self.path.startswith('/'+secret+'/')
    def do_POST(self):
        if not self.allowed() or self.headers.get('Origin')!='http://'+host:
            return self.send_error(403)
        try:
            size=int(self.headers['Content-Length'])
            if not 0<=size<=4194304: raise ValueError('Bad chunk length')
            data=self.rfile.read(size)
            if len(data)!=size: raise ValueError('Incomplete write')
            with lock:
                result=update(self.path.split('/',2)[2],data)
            self.reply(json.dumps(result).encode())
        except Exception as e:
            self.reply(str(e).encode(),'text/plain',400)
    def do_GET(self):
        if not self.allowed(): return self.send_error(403)
        route=self.path.split('/',2)[2]
        if not route:
            return self.reply(Path(__file__).with_name('private.html').read_bytes(),'text/html; charset=utf-8')
        if not re.fullmatch(r'\d{8}T\d{6}Z-[a-f0-9]{10}',route):
            return self.send_error(404)
        folder=root/route
        try:
            path=folder/read(folder)['file']
            size=path.stat().st_size
            f=path.open('rb')
        except (OSError,ValueError,KeyError): return self.send_error(404)
        with f:
            span=re.fullmatch(r'bytes=(\d+)-(\d*)',self.headers.get('Range',''))
            start,end=(int(span[1]),min(size-1,int(span[2] or size-1))) if span else (0,size-1)
            if start>end: return self.send_error(416)
            left=end-start+1
            self.headers_for('video/'+path.suffix[1:],left,206 if span else 200)
            self.send_header('Accept-Ranges','bytes')
            if span: self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
            self.end_headers()
            f.seek(start)
            try:
                while left:
                    block=f.read(min(left,262144))
                    if not block: break
                    self.wfile.write(block)
                    left-=len(block)
            except ConnectionError: pass

if __name__=='__main__':
    if len(sys.argv)>1:
        base=sys.argv[1]
    else:
        import tkinter as tk
        from tkinter.filedialog import askdirectory
        win=tk.Tk()
        win.withdraw()
        win.attributes('-topmost',True)
        base=askdirectory(parent=win,title='Select private parent folder for Teacher Studio',mustexist=True,
                          initialdir='E:/' if Path('E:/').exists() else str(Path.home()))
        win.destroy()
        if not base: sys.exit()
    root=Path(base).resolve()/'Teacher Studio'
    root.mkdir(exist_ok=True)
    check=root/secrets.token_hex(12)
    check.touch(exist_ok=False)
    check.unlink()
    server=ThreadingHTTPServer(('127.0.0.1',0),Studio)
    host='127.0.0.1:'+str(server.server_port)
    url='http://'+host+'/'+secret+'/'
    print('Leave this window open while using Teacher Studio.\n'+url,flush=True)
    if len(sys.argv)==1: webbrowser.open(url)
    server.serve_forever()
