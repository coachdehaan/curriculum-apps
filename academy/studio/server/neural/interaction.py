import subprocess,os,re,time,tempfile
from pathlib import Path
model=Path(tempfile.gettempdir())/'studio-qwen-05-q4.gguf'
exe=Path('../llama-b11669-bin-win-cpu-x64/llama-completion.exe').resolve()
def available():return exe.exists() and model.exists()
def answer(text,history,stop):
    def msg(role,s):return '<|im_start|>'+role+'\n'+s.replace('<|','')+'<|im_end|>\n'
    prompt=msg('system','You teach high school science. Reply in English with one accurate, direct sentence under 20 words. No greeting or formatting.')
    for q,a in history[-2:]:prompt+=msg('user',q)+msg('assistant',a)
    prompt+=msg('user',text)+'<|im_start|>assistant\n'
    with tempfile.NamedTemporaryFile(delete_on_close=False,suffix='.txt') as f:
        f.write(prompt.encode());f.close()
        with subprocess.Popen([str(exe),'-m',str(model),'-f',f.name,'-t','2','-c','1024','-n','48','--temp','0.2','--no-display-prompt','--no-conversation','--no-warmup'],stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as proc:
            start=time.monotonic()
            while proc.poll() is None:
                if stop.wait(.1) or time.monotonic()-start>60:
                    proc.kill();raise InterruptedError() if stop.is_set() else TimeoutError()
            result=proc.stdout.read().decode('utf8','ignore').split('<|')[0].strip()
            if proc.returncode or not result:raise RuntimeError('No local answer')
    s=re.split(r'(?<=[.!?])\s+',result)[0].strip()
    if len(s)>175:s=s[:170].rsplit(' ',1)[0]+'...'
    return s
# Launch from the Studio checkout with the same runtime as neural/bridge.py.
# Use the hosted development build only. Keep inference on loopback.
if __name__=='__main__':
    import bridge as b, threading,secrets,hashlib
    from pathlib import Path
    if not available() or hashlib.file_digest(model.open('rb'),'sha256').hexdigest()!='74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db':
        raise RuntimeError('Verified Qwen model required')
    history=[]
    original=b.render
    def route(text,stop):
        if not text.startswith('[[studio-ai]]'):
            return original(text,stop)
        prompt=text[13:].strip()
        try:
            with b.lock:
                if stop.is_set():raise InterruptedError()
                b.state.update(thinking=True,ai=True)
            reply=answer(prompt,history,stop)
            with b.lock:
                if stop.is_set():raise InterruptedError()
                history.append((prompt,reply))
                del history[:-2]
                b.state.update(status='draft',reply=reply,ai=True)
        except Exception:
            with b.lock:b.state.update(status='cancelled' if stop.is_set() else 'failed',message='Local AI unavailable.')
    class API(b.API):
        def reply(self,code,obj=None):
            if isinstance(obj,dict) and code==200:obj=dict(obj,ai=True)
            super().reply(code,obj)
    b.render=route
    server=b.ThreadingHTTPServer(('127.0.0.1',8799),API)
    print('Private Studio link: http://'+b.host+b.launch,flush=True)
    threading.Thread(target=b.init,daemon=True).start()
    timer=threading.Timer(14400,server.shutdown);timer.daemon=True;timer.start()
    server.serve_forever()
