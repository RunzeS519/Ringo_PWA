"""One-shot recognition tasks with revision guards and stable visual evidence."""
from __future__ import annotations

from dataclasses import dataclass
import threading

from recognition_intent import COLORS, Intent
from recognition_vision import Detection


def overlap(a,b):
    x0,y0=max(a[0],b[0]),max(a[1],b[1])
    x1,y1=min(a[2],b[2]),min(a[3],b[3])
    intersection=max(0,x1-x0)*max(0,y1-y0)
    union=(a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-intersection
    return intersection/union if union>0 else 0.0


@dataclass(frozen=True)
class Speech:
    revision: int
    text: str
    arm: bool = False
    tracking_epoch: int | None = None
    searching_only: bool = False


def screen_position(box, shape) -> str:
    h, w = shape[:2]
    x, y = (box[0]+box[2])/2/w, (box[1]+box[3])/2/h
    horizontal = '左' if x < .38 else '右' if x > .62 else ''
    vertical = '上' if y < .38 else '下' if y > .62 else ''
    return '画面' + (horizontal+vertical+'方' if horizontal or vertical else '中央')


class RecognitionSession:
    TRACKING_TTL = .45

    def __init__(self):
        self.lock = threading.RLock()
        self.revision = 0
        self.connected = False
        self.camera_at = float('-inf')
        self.status = 'IDLE'
        self.intent: Intent | None = None
        self.started = 0.0
        self.candidate: Detection | None = None
        self.count = 0
        self.since = 0.0
        self.last_observed = float('-inf')
        self.control_at = float('-inf')
        self.device_tick = None
        self.last_frame_tick = None
        self.motor_on = False
        self.tracking_epoch = 0
        self.phase = 'WAIT'
        self.pose_at = float('-inf')
        self.streak_value = None
        self.streak_count = 0
        self.streak_since = 0.
        self.stop_requested_at = float('inf')
        self.outlet_seen = False

    def reset_evidence(self):
        self.candidate = None
        self.count = 0

    def begin(self) -> int:
        with self.lock:
            self.revision += 1
            self.intent = None
            self.status = 'UNDERSTANDING'
            self.phase = 'WAIT'
            self.outlet_seen = False
            self.pose_at = float('-inf')
            self.streak_count = 0
            self.last_frame_tick = None
            self.reset_evidence()
            return self.revision

    def disconnect(self):
        with self.lock:
            self.begin()
            self.connected = False
            self.control_at = float('-inf')
            self.motor_on = False
            self.status = 'OFFLINE'

    def apply(self, revision: int, intent: Intent, now: float) -> Speech | None:
        with self.lock:
            if revision != self.revision:
                return None
            if intent.kind == 'stop':
                self.status = 'IDLE'
                return Speech(revision, '好的，停止当前任务。')
            if intent.kind == 'clarify':
                self.status = 'IDLE'
                return Speech(revision, '请说明具体楼层、要找的颜色，或者说帮我找水杯。')
            if not self.connected or now-self.camera_at > 2:
                self.status = 'OFFLINE'
                return Speech(revision, '摄像头或语音设备尚未连接，请稍后重试。')
            self.intent, self.status = intent, 'ACKNOWLEDGING'
            if intent.kind == 'find_digit':
                text = f'好的，寻找数字{intent.target}。请将数字面板放进镜头。'
            elif intent.kind == 'find_color':
                text = f'好的，寻找{COLORS[intent.target]}区域。请让衣物进入镜头。'
            elif intent.kind == 'query_color':
                text = '好的，请将要辨色的区域放在镜头中央，并保持不动。'
            elif intent.kind == 'find_outlet':
                text = '好的，开始寻找练习插座。'
            else:
                text = '好的，开始寻找水杯。'
            return Speech(revision, text, True)

    def fail(self, revision: int, text: str) -> Speech | None:
        with self.lock:
            if revision != self.revision:
                return None
            self.status, self.intent = 'ERROR', None
            self.reset_evidence()
            return Speech(revision, text)

    def arm(self, revision: int, now: float):
        with self.lock:
            if revision == self.revision and self.status == 'ACKNOWLEDGING':
                self.status, self.started = 'SEARCHING', now
                self.reset_evidence()
            elif revision == self.revision and self.status == 'ANNOUNCING OUTLET':
                self.status = 'ALIGNING'

    def snapshot(self):
        with self.lock:
            return self.revision, self.intent if self.status in ('SEARCHING', 'ALIGNING') else None, self.status

    def valid_speech(self, event, now):
        with self.lock:
            if event.revision != self.revision:
                return False
            if event.searching_only and self.status != 'SEARCHING':
                return False
            if event.tracking_epoch is None:
                return True
            if event.tracking_epoch != self.tracking_epoch or self.status != 'ALIGNING':
                return False
            return self.phase != 'ALIGNED' or (
                now - min(self.pose_at, self.control_at) <= self.TRACKING_TTL and not self.motor_on)

    def poll_motor(self, now, available, running, device_tick):
        """Reply to a fresh device poll. A command never outlives its visual evidence."""
        with self.lock:
            self.control_at = now if available else float('-inf')
            self.device_tick = device_tick
            self.motor_on = running
            return (available and self.connected and self.status == 'ALIGNING'
                    and self.phase == 'OFFSET' and now - self.pose_at <= self.TRACKING_TTL)

    def recent_capture(self, tick, now):
        """Video and control use the same ESP boot clock, including its 32-bit wrap."""
        with self.lock:
            if self.device_tick is None or tick is None or self.control_at == float('-inf'):
                return False
            if self.last_frame_tick is not None:
                step = (tick - self.last_frame_tick) % 2**32
                if not 0 < step < 2**31:
                    return False
            delta = (self.device_tick - tick + 2**31) % 2**32 - 2**31
            age = delta / 1000 + now - self.control_at
            if not -.15 <= age <= self.TRACKING_TTL:
                return False
            self.last_frame_tick = tick
            return True

    def track(self, revision, aligned, now, *, fresh=True):
        with self.lock:
            if revision != self.revision or self.status != 'ALIGNING':
                return None
            if fresh:
                self.camera_at = now
            if fresh and now - self.control_at <= self.TRACKING_TTL and aligned is not None:
                if now - self.pose_at > self.TRACKING_TTL:
                    self.streak_count = 0
                    if self.phase in ('ALIGNED', 'SETTLING'):
                        self.phase = 'WAIT'
                        self.tracking_epoch += 1
                self.pose_at = now
                if not self.streak_count or aligned != self.streak_value:
                    self.streak_value, self.streak_since, self.streak_count = aligned, now, 0
                self.streak_count += 1
                if aligned:
                    if self.phase not in ('ALIGNED', 'SETTLING'):
                        if self.streak_count >= 3 and now - self.streak_since >= .35:
                            self.phase = 'SETTLING'
                            self.stop_requested_at = now
                        elif self.phase != 'OFFSET':
                            self.phase = 'OFFSET'
                            self.tracking_epoch += 1
                    # The device must report stopped after alignment, before announcing it.
                    if (self.phase == 'SETTLING' and not self.motor_on
                            and self.control_at > self.stop_requested_at):
                        self.phase = 'ALIGNED'
                        self.tracking_epoch += 1
                        return Speech(revision, '已对准', tracking_epoch=self.tracking_epoch)
                elif self.phase != 'ALIGNED' or (
                        self.streak_count >= 2 and now - self.streak_since >= .12):
                    if self.phase != 'OFFSET':
                        self.phase = 'OFFSET'
                        self.tracking_epoch += 1
                return None
            if not fresh and now - min(self.pose_at, self.control_at) <= self.TRACKING_TTL:
                return None
            self.streak_count = 0
            self.pose_at = float('-inf')
            if self.phase != 'UNKNOWN':
                self.phase = 'UNKNOWN'
                self.tracking_epoch += 1
                return Speech(revision, '暂时无法确认位置', tracking_epoch=self.tracking_epoch)
            return None

    def observe(self, revision: int, detections: list[Detection], shape,
                now: float, fresh: bool = True) -> Speech | None:
        with self.lock:
            if fresh:
                self.camera_at = now
            if revision != self.revision or self.status != 'SEARCHING':
                return None
            if now-self.started > 25:
                self.status = 'NOT FOUND'
                self.reset_evidence()
                return Speech(revision, '暂时无法确认目标。请调整光线、距离或角度后重新尝试。')
            if self.intent.kind == 'find_outlet':
                if fresh and detections:
                    self.outlet_seen = True
                elif self.outlet_seen and now - self.last_observed > 1.5:
                    self.outlet_seen = False
                    self.reset_evidence()
                    return Speech(revision, '暂时没看到插座，请调整取景。', searching_only=True)
            if not fresh:
                if now-self.camera_at > 1.5:
                    self.reset_evidence()
                return None
            allowed = ({self.intent.target} if self.intent.kind in {'find_digit','find_color'}
                       else set(COLORS) if self.intent.kind=='query_color'
                       else {'outlet'} if self.intent.kind=='find_outlet' else {'cup','wine glass'})
            detections=[d for d in detections if d.label in allowed
                        and d.box[2]>d.box[0] and d.box[3]>d.box[1]]
            if not detections:
                self.reset_evidence()
                return None
            if self.intent.kind in {'find_digit', 'find_cup', 'find_outlet'} and len(detections) > 1:
                # Do not choose between duplicated floor labels or multiple cups.
                self.reset_evidence()
                return None
            if now-self.last_observed > 1.5:
                self.reset_evidence()
            candidate = (max(detections,key=lambda d: overlap(self.candidate.box,d.box))
                         if self.candidate else detections[0])
            if (self.candidate is None or self.candidate.label != candidate.label
                    or overlap(self.candidate.box,candidate.box) < .3):
                self.count, self.since = 0, now
            self.candidate = candidate
            self.last_observed = now
            self.count += 1
            if self.count < 3 or now-self.since < .7:
                return None
            position = screen_position(candidate.box, shape)
            if self.intent.kind == 'find_digit':
                text = f'找到数字{self.intent.target}，在{position}。'
            elif self.intent.kind == 'find_color':
                text = f'发现{COLORS[self.intent.target]}区域，在{position}。'
            elif self.intent.kind == 'query_color':
                text = f'镜头中央区域主要是{COLORS[candidate.label]}。'
            elif self.intent.kind == 'find_outlet':
                self.status = 'ANNOUNCING OUTLET'
                return Speech(revision, f'找到插座，在{position}。请让插头和插口一起进入镜头。', arm=True)
            else:
                text = f'发现水杯，在{position}。'
            self.status = 'FOUND'
            return Speech(revision, text)
