"""Optional offline MediaPipe Tasks analysis. Supply local model files."""
from pathlib import Path
import sys, json, hashlib, uuid, time
from Studio import read

def sha(path):
    with path.open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()

def analyze(folder, face_model, pose_model):
    import cv2
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions
    from mediapipe.tasks.python import vision
    m=read(folder)
    if m['state']!='saved': raise ValueError('Choose a finalized take')
    video=folder/m['file']
    out=folder/'derived'/('motion-'+uuid.uuid4().hex[:12])
    out.mkdir(parents=True)
    print(out)
    info=dict(id=m['id'],scope=m['capture']['scope'],original=sha(video),faceModel=sha(face_model),
              poseModel=sha(pose_model),opencv=cv2.__version__,mediapipe=mp.__version__,
              frames=0,faces=0,poses=0,ok=False)
    t=time.perf_counter()
    mode=vision.RunningMode.VIDEO
    face_options=vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(face_model)),
        running_mode=mode,num_faces=1,output_face_blendshapes=True,output_facial_transformation_matrixes=True)
    pose_options=vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(pose_model)),
        running_mode=mode,num_poses=1)
    cap=cv2.VideoCapture(str(video))
    last=-1
    try:
        with vision.FaceLandmarker.create_from_options(face_options) as face, vision.PoseLandmarker.create_from_options(pose_options) as pose, (out/'motion.jsonl').open('x') as log:
            while True:
                ok,bgr=cap.read()
                if not ok:break
                ms=round(cap.get(cv2.CAP_PROP_POS_MSEC))
                if ms<=last:raise ValueError('Missing or non-monotonic frame timestamps')
                last=ms
                image=mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(bgr,cv2.COLOR_BGR2RGB))
                a=face.detect_for_video(image,ms)
                b=pose.detect_for_video(image,ms)
                row=dict(ms=ms,face=None,pose=None)
                if a.face_landmarks:
                    info['faces']+=1
                    row['face']=[[p.x,p.y,p.z] for p in a.face_landmarks[0]]
                    row['expression']={p.category_name:p.score for p in a.face_blendshapes[0]}
                    row['headTransform']=a.facial_transformation_matrixes[0].tolist()
                if b.pose_landmarks:
                    info['poses']+=1
                    row['pose']=[[p.x,p.y,p.z,p.visibility] for p in b.pose_landmarks[0]]
                log.write(json.dumps(row)+'\n')
                info['frames']+=1
            if not info['frames']:raise ValueError('No decoded frames')
            info['lastMs']=last
            info['ok']=True
    finally:
        cap.release()
        info.update(seconds=time.perf_counter()-t,originalUnchanged=sha(video)==info['original'])
        (out/'run.json').write_text(json.dumps(info,indent=2))

if __name__=='__main__':
    if len(sys.argv)!=4:raise SystemExit('python landmarks.py TAKE_FOLDER FACE.task POSE.task')
    analyze(*(Path(x).resolve(strict=True) for x in sys.argv[1:]))
