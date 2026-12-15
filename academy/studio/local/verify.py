import subprocess,sys,http.client,json,hashlib
from pathlib import Path
from urllib.parse import urlparse
def start():
    global proc,url
    proc=subprocess.Popen([sys.executable,'Studio.py','.'],stdout=subprocess.PIPE)
    proc.stdout.readline()
    url=urlparse(proc.stdout.readline().decode().strip())
def req(route,body=b'',code=200,headers={},method='POST'):
    c=http.client.HTTPConnection(url.netloc,timeout=30)
    c.request(method,url.path+route,body,{'Origin':'http://'+url.netloc,**headers})
    r=c.getresponse()
    data=r.read()
    assert r.status==code,(r.status,data[:120])
    c.close()
    if method=='POST' and code==200:return json.loads(data)
    return data
start()
try:
    req('list',code=403,headers={'Origin':'https://example.org'})
    def begin():return req('begin',json.dumps(dict(mime='video/mp4',scope='Validation only',purpose='DD-007',take='1',topic='QA')))['id']
    key=begin()
    n=0
    with open('dummy.mp4','rb') as f:
        while b:=f.read(2097152):
            n=req(f'chunk/{key}/{n}',b)
    req('finish/'+key+'/'+str(n),'602')
    req(f'chunk/{key}/{n}',b'bad',400)
    req(f'review/{key}/Keep')
    bad=begin()
    req('chunk/'+bad+'/0',b'partial')
    req('chunk/'+bad+'/0',b'wrong',400)
    proc.terminate()
    proc.wait()
    start()
    rows={m['id']:m for m in req('list')['rows']}
    assert rows[bad]['state']=='interrupted' and rows[bad]['bytes']==7
    assert rows[key]['review']=='Keep'
    raw=Path('dummy.mp4').read_bytes()
    assert req(key,code=206,headers={'Range':'bytes=111-114'},method='GET')==raw[111:115]
    assert raw==req(key,method='GET')
    print(key,n,hashlib.sha256(raw).hexdigest(),'PASS restart, export, interruption, origin, review, offsets, range')
    Path('tested.txt').write_text(key)
finally:proc.terminate()
