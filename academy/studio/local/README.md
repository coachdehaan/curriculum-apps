# Teacher Studio | Private Windows recorder

Double-click Start-Studio.cmd on the recording PC with Python 3.12 and Tk installed. Select a private parent folder on the curriculum drive, such as E:\. Studio creates a Teacher Studio folder there. Pick the same parent every time. Keep the console open. Use Chrome or Edge and the launcher's fresh loopback address. The public exercise and its browser drafts stay separate.

1. Check the destination line. Start with DD-001. Press Preview and permit camera and microphone. Select the front camera and microphone array if necessary. Check the actual settings and speak to verify the meter, then settle into a listening pose. Use even light and a fixed eye-level camera. Try 720p if 1080p stutters.
2. Record 30 seconds. Stop and wait for Saved. Replay. Choose Keep or Retake and Save review. Preview again to start another take. Previous originals remain. Export copy uses browser downloads, which can be a different drive.
3. For a lecture choose DD-006 or Lecture, enter the lesson details and paste notes before recording. Scroll runs the prompter. Load notes retrieves a saved take's outline. DD-007 is held out from training. Use the equipment-free test only for generated footage.
4. Close the console when finished. Studio uses a random loopback port and private URL per launch. Do not share that address. Files are plain local media, subject to folder permissions and any sync tools. No automatic uploads or cloud processing. Allow roughly 615 MB per 10 minutes at 8.192 Mb/s plus working space. The actual encoder rate varies.
5. Each ID folder holds original.webm or original.mp4 and manifest.json. The recorder appends one-second events in blocks up to 2 MiB. An interrupted take can be incomplete or unplayable. Restart to identify unfinished takes. Retain partial files separately. No automatic repair or resume. Leave the computer awake and the tab foregrounded.

## Local processing

From this folder run the following, substituting a finalized take folder. FFmpeg and FFprobe must be in PATH, FFMPEG_HOME (bin directory), or the existing local tools folder.

    python process_take.py "E:\Teacher Studio\TAKE_ID" all

Each run creates a new derived subfolder with run.json, probe.json, review.mp4, speech.wav and one JPEG per second. Use probe, qc, normalize, audio or frames in place of all for a single stage. QC tests decoding and stream presence. Review synchronization and speech quality manually.

Optional offline stages require separately available local packages and trusted model files. Neither is included in all.

    python process_take.py "E:\Teacher Studio\TAKE_ID" transcribe "C:\models\base.en.pt"
    python landmarks.py "E:\Teacher Studio\TAKE_ID" "C:\models\face_landmarker.task" "C:\models\pose_landmarker_lite.task"

Transcription needs openai-whisper and creates unreviewed English word timestamps. Landmarks need MediaPipe Tasks and OpenCV. The motion JSON lines contain frame timestamps, normalized face and pose coordinates, expression scores and head transforms. These are inputs for later blink, gaze, lip timing and gesture evaluation. No identity model or automatic sync scoring is included.

## Synthetic regression check

Run only in a disposable working directory containing copies of Studio.py, private.html and verify.py. This creates test takes there. Never use owner footage as dummy.mp4.

    ffmpeg -n -f lavfi -i testsrc2=size=320x180:rate=12 -f lavfi -i sine=frequency=440 -t 602 -c:v libx264 -preset ultrafast -b:v 650k -c:a aac -b:a 96k dummy.mp4
    python verify.py

The test checks wrong-origin rejection, offsets, closed originals, interruption, restart, review, byte ranges and exact export. For the encoder use Equipment-free test in the Studio and inspect the resulting WebM with process_take.py.
