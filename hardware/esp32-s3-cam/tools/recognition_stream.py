"""Responsive latest-frame MJPEG reader, isolated from earlier demo changes."""
import threading
import time
import re
import cv2
import numpy as np
import requests


def iter_mjpeg_frames(url, *, timestamped=False):
    condition, stop = threading.Condition(), threading.Event()
    state={'frame':None,'sequence':0,'at':0.,'tick':None}

    def receive():
        with requests.Session() as session:
            session.trust_env=False
            while not stop.is_set():
                try:
                    with session.get(url,stream=True,timeout=(3,5)) as response:
                        response.raise_for_status()
                        buffer=bytearray()
                        for chunk in response.iter_content(4096):
                            if stop.is_set():
                                break
                            buffer.extend(chunk)
                            newest=None
                            while True:
                                start=buffer.find(b'\xff\xd8')
                                end=buffer.find(b'\xff\xd9',start+2) if start>=0 else -1
                                if end<0:
                                    break
                                header = buffer[max(0, start-128):start]
                                stamp = re.search(rb'\r\nX-Capture-Ms: (\d{1,10})\r\n\r\n$', header)
                                tick = int(stamp[1]) if stamp else None
                                newest=bytes(buffer[start:end+2])
                                del buffer[:end+2]
                            if newest:
                                frame=cv2.imdecode(np.frombuffer(newest,np.uint8),cv2.IMREAD_COLOR)
                                if frame is not None:
                                    with condition:
                                        state['frame']=frame
                                        state['at']=time.monotonic()
                                        state['tick']=tick
                                        state['sequence']+=1
                                        condition.notify()
                            if len(buffer)>2_000_000:
                                buffer.clear()
                except requests.RequestException as error:
                    print(f'Video reconnecting: {error}',flush=True)
                stop.wait(.5)

    thread=threading.Thread(target=receive,daemon=True)
    thread.start()
    sequence=0
    try:
        while True:
            with condition:
                condition.wait_for(lambda:state['sequence']>sequence,timeout=.1)
                frame=state['frame'] if state['sequence']>sequence else None
                sequence=state['sequence']
                at=state['at']
                tick=state['tick']
            yield (at, tick, frame) if timestamped else frame
    finally:
        stop.set()
        thread.join(timeout=1)


def waiting_video_image(url):
    frame=np.zeros((600,800,3),np.uint8)
    for i,text in enumerate(('Waiting for camera...',url,
                             'Keep computer and ESP32 on the same phone hotspot.',
                             'Check VPN local network access. Q: quit')):
        cv2.putText(frame,text,(20,100+i*65),cv2.FONT_HERSHEY_SIMPLEX,.65,(230,230,230),1)
    return frame
