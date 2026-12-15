"""Run one stage or all lightweight stages. Outputs never replace earlier runs."""
import hashlib,json,sys,subprocess,shutil,time,datetime,uuid,os
from pathlib import Path
from Studio import read
folder=Path(sys.argv[1]).resolve()
m=read(folder)
if m['state']!='saved': raise SystemExit('Select a finalized take')
src=folder/m['file']
if src.stat().st_size!=m['bytes']: raise SystemExit('Original size mismatch')
stage=sys.argv[2] if len(sys.argv)>2 else 'all'
def tool(name):
    found=shutil.which(name)
    if found:return found
    for p in [Path(os.getenv('FFMPEG_HOME','.')), Path.home()/'g-dog'/'.tools'/'ffmpeg'/'9.1'/'bin']:
        if (p/(name+'.exe')).exists():return str(p/(name+'.exe'))
    raise SystemExit('Set FFMPEG_HOME to the FFmpeg bin folder')
ff,probe=tool('ffmpeg'),tool('ffprobe')
def digest():
    with src.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
before=digest()
base=['-nostdin','-v','error','-n','-i',str(src)]
jobs={
'probe':[probe,'-v','error','-show_format','-show_streams','-of','json',str(src)],
'qc':[ff,*base,'-xerror','-map','0:v:0','-map','0:a:0','-f','null','-'],
'normalize':[ff,*base,'-c:v','libx264','-preset','veryfast','-crf','19','-pix_fmt','yuv420p','-c:a','aac','-af','loudnorm=I=-16:TP=-1.5:LRA=11','-ar','48000','-movflags','+faststart','review.mp4'],
'audio':[ff,*base,'-vn','-ac','1','-ar','16000','-c:a','pcm_s16le','speech.wav'],
'frames':[ff,*base,'-vf','fps=1:start_time=0,scale=min(640\\,iw):-2','-q:v','3','frame-%06d.jpg']}
if stage=='transcribe':
    # Only a local Whisper checkpoint, never a model name or download.
    import whisper
    checkpoint=Path(sys.argv[3]).resolve(strict=True)
    if not checkpoint.is_file():raise SystemExit('Supply a local Whisper checkpoint')
    jobs[stage]=['whisper',str(checkpoint),'cpu','en','word_timestamps']
if stage not in [*jobs,'all']:raise SystemExit('Choose all, probe, qc, normalize, audio, frames or transcribe')
out=folder/'derived'/(datetime.datetime.now().strftime('%Y%m%d-%H%M%S-')+uuid.uuid4().hex[:8])
out.mkdir(parents=True)
print(out)
log=dict(id=m['id'],scope=m['capture']['scope'],sha256=before,python=sys.version,stages={})
for name,cmd in jobs.items():
    if stage not in ('all',name):continue
    t=time.perf_counter()
    record=log['stages'][name]=dict(command=cmd,ok=False)
    try:
        if name=='transcribe':
            record['version']=whisper.__version__
            os.environ['PATH']=str(Path(ff).parent)+os.pathsep+os.environ['PATH']
            result=whisper.load_model(str(checkpoint),device='cpu').transcribe(str(src),language='en',word_timestamps=True,fp16=False)
            (out/'transcript-unreviewed.json').write_text(json.dumps(result,default=float),encoding='utf8')
        else:
            record['version']=subprocess.check_output([cmd[0],'-version']).decode().splitlines()[0]
            result=subprocess.run(cmd,cwd=out,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
            record['stderr']=result.stderr.decode(errors='replace')[-2048:]
            if result.returncode or record['stderr']: raise RuntimeError(record['stderr'] or result.returncode)
            if name=='probe':(out/'probe.json').write_bytes(result.stdout)
        record['ok']=True
    finally:
        record['seconds']=round(time.perf_counter()-t,3)
        print(name,record['ok'],record['seconds'],flush=True)
        log['originalUnchanged']=digest()==before
        (out/'run.json').write_text(json.dumps(log,indent=2),encoding='utf8')
        if not log['originalUnchanged']:raise RuntimeError('Original changed')
