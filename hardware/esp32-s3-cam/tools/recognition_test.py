"""Natural-language requests -> local visual evidence -> ESP32 voice feedback."""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
from pathlib import Path
import queue
import sys
import threading
import time

import cv2

from recognition_intent import Intent, route_intent, stop_command, looks_like_request, speech_grammar
from recognition_session import RecognitionSession, Speech
from recognition_vision import VisionRecognizer, central_box
from outlet_vision import OutletVision
from recognition_stream import iter_mjpeg_frames, waiting_video_image
from voice_server import SAMPLE_RATE, synthesize_pcm


WELCOME = '语音已连接。可以说，我想去六楼，帮我找蓝色，或者帮我找水杯。'
API_ERROR = '指令解析服务暂时不可用，请稍后重试。'
AUDIO_ERROR = '语音服务暂时不可用，请稍后重试。'
CORE_PHRASES = (WELCOME, API_ERROR, AUDIO_ERROR, '好的，停止当前任务。',
                '好的，开始寻找练习插座。', '已对准', '暂时无法确认位置',
                '摄像头或语音设备尚未连接，请稍后重试。',
                '暂时无法确认目标。请调整光线、距离或角度后重新尝试。',
                '请说明具体楼层、要找的颜色，或者说帮我找水杯。')


class AudioCache:
    def __init__(self, directory, voice):
        self.directory, self.voice = Path(directory), voice
        self.directory.mkdir(parents=True,exist_ok=True)

    async def get(self, text):
        key = hashlib.sha256((self.voice+text).encode()).hexdigest()[:24]
        path = self.directory/(key+'.pcm')
        if not path.is_file():
            pcm = await asyncio.wait_for(synthesize_pcm(text,self.voice),timeout=30)
            if not pcm or len(pcm)%2:
                raise RuntimeError('Invalid synthesized PCM')
            part = path.with_suffix('.download')
            part.write_bytes(pcm)
            part.replace(path)
        pcm=path.read_bytes()
        if not pcm or len(pcm)%2:
            raise RuntimeError('Invalid cached PCM')
        return pcm

    async def prepare(self):
        # Sequential startup avoids duplicate requests to the speech service.
        for text in CORE_PHRASES:
            await self.get(text)


async def serve_audio(args, state, events, stop, ready, feedback):
    import websockets
    from vosk import KaldiRecognizer, Model
    cache = AudioCache(args.audio_cache,args.voice)
    await cache.prepare()
    model = Model(str(Path(args.vosk_model)))  # Relative ASCII path for native Vosk.
    active = False
    key = '' if args.offline else os.environ.get('RINGO_API_KEY','').strip()
    interrupted_outlet = False

    async def client(ws):
        nonlocal active, interrupted_outlet
        if active:
            await ws.close(code=1013,reason='Recognition test is busy')
            return
        active = True
        with state.lock:
            revision = state.begin()
            state.connected, state.status = True, 'IDLE'
        while not events.empty():
            events.get_nowait()
        if interrupted_outlet:
            events.put(Speech(revision, '暂时无法确认位置。请重新说，帮我找插座。'))
            interrupted_outlet = False
        else:
            events.put(Speech(revision,WELCOME))
        recognizer = (KaldiRecognizer(model,SAMPLE_RATE,speech_grammar()) if args.asr=='guided'
                      else KaldiRecognizer(model,SAMPLE_RATE))
        playing = False
        haptic_requested = False
        request_task = None
        print('DEVICE AUDIO CONNECTED',flush=True)

        async def respond(text, revision):
            try:
                intent = await asyncio.to_thread(route_intent,text,key,args.api_base,
                                                  args.model,args.offline)
                print(f'INTENT {intent.kind} {intent.target}',flush=True)
                event = state.apply(revision,intent,time.monotonic())
                if event:
                    events.put(event)
            except Exception as error:
                print(f'INTENT ERROR: {error}',flush=True)
                event = state.fail(revision,API_ERROR)
                if event:
                    events.put(event)

        async def playback():
            nonlocal playing, haptic_requested
            while True:
                try:
                    event = events.get_nowait()
                except queue.Empty:
                    await asyncio.sleep(.05)
                    continue
                if not state.valid_speech(event, time.monotonic()):
                    continue
                # Keep listening while TTS is being prepared; stop/new requests invalidate it.
                try:
                    pcm = await cache.get(event.text)
                except Exception as error:
                    print(f'TTS ERROR: {error}',flush=True)
                    if not state.valid_speech(event, time.monotonic()):
                        continue
                    state.fail(event.revision,AUDIO_ERROR)
                    pcm = await cache.get(AUDIO_ERROR)
                    event = Speech(event.revision,AUDIO_ERROR)
                if not state.valid_speech(event, time.monotonic()):
                    continue
                playing = True
                try:
                    if event.arm and state.snapshot()[2] == 'ANNOUNCING OUTLET':
                        haptic_requested = True
                        await ws.send('haptic_hello')
                    print('SPEAK: '+event.text,flush=True)
                    feedback['spoken'] = event.text
                    await ws.send('{"type":"audio_start"}')
                    for offset in range(0,len(pcm),1024):
                        if not state.valid_speech(event, time.monotonic()):
                            break
                        chunk = pcm[offset:offset+1024]
                        await ws.send(chunk)
                        await asyncio.sleep(len(chunk)/(SAMPLE_RATE*2))
                    await ws.send('{"type":"audio_end"}')
                    await asyncio.sleep(.6)
                    recognizer.Reset()
                    if event.arm:
                        state.arm(event.revision,time.monotonic())
                finally:
                    playing = False

        playback_task = asyncio.create_task(playback())
        try:
            await ws.send('{"type":"ready","sample_rate":16000}')
            async for message in ws:
                if playback_task.done():
                    await playback_task
                if haptic_requested and state.snapshot()[2] not in ('ANNOUNCING OUTLET','ALIGNING'):
                    haptic_requested = False
                    await ws.send('haptic_idle')
                if isinstance(message, str) and message.startswith('haptic_poll '):
                    fields = message.split()
                    if (len(fields) == 4 and fields[1].isascii() and fields[1].isdigit()
                            and fields[2] in ('0', '1') and fields[3] in ('0', '1')):
                        with state.lock:
                            on = state.poll_motor(time.monotonic(), fields[2] == '1', fields[3] == '1',
                                                  int(fields[1]))
                            desired = f'1 {state.last_frame_tick}' if on else '0'
                        await ws.send(f'haptic_set {fields[1]} {desired}')
                    continue
                if playing or not isinstance(message,bytes):
                    continue
                if recognizer.AcceptWaveform(message):
                    text = json.loads(recognizer.Result()).get('text','').strip()
                    recognizer.Reset()
                    if not text:
                        continue
                    if ''.join(text.split()) in {'我','你','啊','嗯','哦','的','了','是'}:
                        continue
                    print('HEARD: '+text,flush=True)
                    feedback['heard'] = text
                    if not looks_like_request(text):
                        print('IGNORED: unrelated speech',flush=True)
                        continue
                    revision = state.begin()
                    if request_task is not None and not request_task.done():
                        request_task.cancel()
                    if stop_command(text):
                        event = state.apply(revision,Intent('stop'),time.monotonic())
                        if event:
                            events.put(event)
                    else:
                        request_task = asyncio.create_task(respond(text,revision))
        except websockets.exceptions.ConnectionClosed:
            pass
        finally:
            with state.lock:
                interrupted_outlet = state.intent == Intent('find_outlet') and state.status in (
                    'ALIGNING', 'ANNOUNCING OUTLET', 'SEARCHING', 'ACKNOWLEDGING')
                state.disconnect()
            playback_task.cancel()
            if request_task is not None:
                request_task.cancel()
            await asyncio.gather(playback_task,*( [request_task] if request_task else []),
                                 return_exceptions=True)
            active = False
            print('DEVICE AUDIO DISCONNECTED',flush=True)

    async with websockets.serve(client,args.bind,2700,max_size=65536):
        print(f'VOICE READY {args.bind}:2700; intent={"LOCAL" if args.offline else "SCHOOL LLM"}',flush=True)
        ready.set()
        while not stop.is_set():
            await asyncio.sleep(.1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host',default='172.20.10.2')
    parser.add_argument('--bind',default='172.20.10.6')
    parser.add_argument('--api-base',default='https://models.sjtu.edu.cn/api/v1')
    parser.add_argument('--model',default='deepseek-chat')
    parser.add_argument('--offline',action='store_true',help='Explicit local intent rules; no school LLM')
    parser.add_argument('--voice',default='zh-CN-XiaoxiaoNeural')
    parser.add_argument('--vosk-model',default='models/vosk-model-small-cn-0.22')
    parser.add_argument('--asr',choices=('guided','natural'),default='guided',
                        help='Task vocabulary bias, or unrestricted Vosk transcription')
    parser.add_argument('--audio-cache',default='models/recognition-voice-cache')
    parser.add_argument('--text-test',help='Parse this utterance with the selected intent backend and exit')
    parser.add_argument('--prepare-audio',action='store_true')
    parser.add_argument('--check-intents',action='store_true',help='Check real intent backend with example requests')
    parser.add_argument('--log-file',help='Append console status to a local log; no API keys are logged')
    parser.add_argument('--diagnostic-frame',help='Overwrite one local image while searching, at most ten times')
    args = parser.parse_args()
    if args.log_file:
        class Tee:
            def __init__(self, console, path):
                self.console, self.file = console, open(path,'a',encoding='utf-8')
                self.lock = threading.Lock()
            def write(self, text):
                with self.lock:
                    self.console.write(text)
                    self.file.write(text)
                    self.file.flush()
            def flush(self):
                with self.lock:
                    self.console.flush()
                    self.file.flush()
        sys.stdout = Tee(sys.stdout,args.log_file)
    if args.prepare_audio:
        asyncio.run(AudioCache(args.audio_cache,args.voice).prepare())
        return
    if not args.offline and not os.environ.get('RINGO_API_KEY','').strip():
        parser.error('Enter the school API key through Start-Ringo-Recognition.cmd, or choose --offline')
    if args.text_test:
        intent = route_intent(args.text_test,'' if args.offline else os.environ.get('RINGO_API_KEY',''),args.api_base,
                              args.model,args.offline)
        print(json.dumps(intent.__dict__,ensure_ascii=False),flush=True)
        return
    if args.check_intents:
        cases = [('我想要到第7层',Intent('find_digit','7')),
                 ('帮我找下第六层',Intent('find_digit','6')),
                 ('我想去两楼',Intent('find_digit','2')),
                 ('白色的衬衫在哪里',Intent('find_color','white')),
                 ('这件衣服是什么颜色的',Intent('query_color')),
                 ('帮我找一下水杯',Intent('find_cup')),
                 ('我想去几楼',Intent('clarify'))]
        if args.offline:
            cases.append(('帮我找插座', Intent('find_outlet')))
        failed = 0
        for text, expected in cases:
            actual = route_intent(text,'' if args.offline else os.environ.get('RINGO_API_KEY',''),args.api_base,args.model,args.offline)
            okay = actual==expected
            print(f'INTENT CHECK {"PASS" if okay else "FAIL"} {text} -> {actual}',flush=True)
            failed += not okay
        if failed:
            raise SystemExit(1)
        return
    vision = VisionRecognizer()
    outlet = None
    # Load OCR before requesting hardware interaction; no lazy model download mid-search.
    import numpy as np
    vision.ocr(np.full((128,128,3),255,np.uint8))
    state, events = RecognitionSession(), queue.Queue()
    stop, ready, errors = threading.Event(), threading.Event(), []
    feedback = {'heard':'','spoken':''}

    def audio_thread():
        try:
            asyncio.run(serve_audio(args,state,events,stop,ready,feedback))
        except Exception as error:
            errors.append(str(error))
            print('AUDIO SERVER FAILED: '+str(error),flush=True)
            ready.set()

    thread = threading.Thread(target=audio_thread,daemon=True)
    thread.start()
    print('Preparing recognition and voice...',flush=True)
    if not ready.wait(300) or errors:
        stop.set()
        raise RuntimeError(errors[0] if errors else 'Voice startup timeout')
    stream = iter_mjpeg_frames(f'http://{args.host}:81/stream', timestamped=True)
    window = 'Ringo Recognition'
    cv2.namedWindow(window)
    last_image, last_log, frames = None, 0.0, 0
    last_snapshot, snapshot_count=0.0,0
    try:
        for captured_at, device_tick, frame in stream:
            now = time.monotonic()
            fresh = frame is not None
            revision,intent,status = state.snapshot()
            detections = []
            aligned = None
            if fresh:
                frames += 1
                if intent:
                    if args.diagnostic_frame and snapshot_count<10 and now-last_snapshot>5:
                        cv2.imwrite(args.diagnostic_frame,frame)
                        last_snapshot,snapshot_count=now,snapshot_count+1
                    try:
                        if intent.kind == 'find_outlet':
                            if outlet is None:
                                outlet = OutletVision.from_disk()
                            markers = outlet.markers(frame)
                            detections = outlet.panel(markers)
                            if status == 'ALIGNING':
                                aligned = outlet.alignment(markers, frame)
                        else:
                            detections = vision.detect(frame,intent)
                    except Exception as error:
                        print('VISION ERROR: '+str(error),flush=True)
                        event = (state.track(revision, None, now) if status == 'ALIGNING' else
                                 state.fail(revision,'图像识别暂时不可用，请重新尝试。'))
                        if event:
                            events.put(event)
                with state.lock:
                    recent = time.monotonic() - captured_at <= state.TRACKING_TTL
                    if status == 'ALIGNING':
                        recent = recent and state.recent_capture(device_tick, time.monotonic())
                        event = state.track(revision, aligned if recent else None, captured_at)
                    else:
                        event = state.observe(revision, detections, frame.shape, captured_at,
                                              recent if intent and intent.kind == 'find_outlet' else True)
                    if event:
                        events.put(event)
                for detection in detections:
                    x0,y0,x1,y1 = detection.box
                    cv2.rectangle(frame,(x0,y0),(x1,y1),(0,220,0),2)
                    cv2.putText(frame,f'{detection.label} {detection.score:.2f}',(x0,max(100,y0-5)),
                                cv2.FONT_HERSHEY_SIMPLEX,.6,(0,220,0),2)
                if intent and intent.kind=='query_color':
                    x0,y0,x1,y1 = central_box(frame)
                    cv2.rectangle(frame,(x0,y0),(x1,y1),(0,220,255),2)
                last_image = frame.copy()
            else:
                with state.lock:
                    event = (state.track(revision, None, now, fresh=False) if status == 'ALIGNING'
                             else state.observe(revision, [], (600,800,3), now, False))
                    if event:
                        events.put(event)
                frame = (last_image.copy() if last_image is not None and now-state.camera_at<2
                         else waiting_video_image(f'http://{args.host}:81/stream'))
            if now-last_log>5:
                print(f'VISION frames={frames} status={state.status} intent={state.intent} '
                      f'evidence={[(d.label,round(d.score,2)) for d in detections]} '
                      f'OCR={getattr(vision,"last_details",[])}',flush=True)
                last_log = now
            cv2.rectangle(frame,(0,0),(frame.shape[1],82),(20,20,20),-1)
            phase = f' {state.phase}' if state.status == 'ALIGNING' else ''
            lines = (f'{state.status}{phase} | {state.intent or "IDLE"} | Audio {state.connected}',
                     f'Intent: {"LOCAL RULES" if args.offline else "SCHOOL LLM"} | Q quit | X stop')
            for i,text in enumerate(lines):
                cv2.putText(frame,text,(10,28+i*30),cv2.FONT_HERSHEY_SIMPLEX,.48,(255,255,255),1)
            cv2.imshow(window,frame)
            keypress = cv2.waitKey(15)&0xff
            if keypress in (ord('q'),27) or cv2.getWindowProperty(window,cv2.WND_PROP_VISIBLE)<1:
                break
            if keypress==ord('x'):
                revision = state.begin()
                event = state.apply(revision,Intent('stop'),time.monotonic())
                if event:
                    events.put(event)
            if errors:
                raise RuntimeError(errors[0])
    finally:
        stream.close()
        stop.set()
        state.disconnect()
        thread.join(timeout=3)
        cv2.destroyAllWindows()


if __name__=='__main__':
    main()
