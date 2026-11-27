"""Synthetic image and state regressions. Dimensions here describe the test fixture only."""
import json
from itertools import product
from pathlib import Path
import sys
import tempfile
import unittest

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from outlet_vision import Fixture, OutletVision, PANEL, PLUG
from recognition_intent import Intent, local_intent, speech_grammar, validate_intent
from recognition_session import RecognitionSession
from recognition_vision import Detection
from target_geometry import Mapping

K = np.array([[600., 0, 320], [0, 600, 240], [0, 0, 1]])
DICT = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)


def transform(translation, rotation):
    pose = np.eye(4)
    pose[:3, 3], pose[:3, :3] = translation, rotation
    return pose


def rotate(deg, axis=(0, 1, 0)):
    return cv2.Rodrigues(np.radians(deg) * np.array(axis))[0]


def corners(pose, size):
    a = size / 2
    vertices = np.array([[-a,a,0], [a,a,0], [a,-a,0], [-a,-a,0]], dtype=float)
    return cv2.projectPoints(vertices, cv2.Rodrigues(pose[:3,:3])[0],
                             pose[:3,3], K, None)[0].reshape(4, 2).astype(np.float32)


def draw(frame, marker, xy):
    tile = cv2.aruco.generateImageMarker(DICT, marker, 120)
    source = np.float32([[0,0], [119,0], [119,119], [0,119]])
    image = cv2.warpPerspective(tile, cv2.getPerspectiveTransform(source, xy),
                                (640,480), borderValue=255)
    return np.minimum(frame, image)


class FixtureTests(unittest.TestCase):
    def setUp(self):
        self.mapping = Mapping(640,480,600,600,320,240,intrinsics_calibrated=True)
        # Different orientation and mounting offset on the plug.
        self.goal = transform([60, 0, 7], rotate(20, (1,0,0)))
        self.fixture = Fixture((36,30), np.array([3, 7, -18]), np.array([3.,4.,6.]), self.goal)
        self.tracker = OutletVision(self.fixture, self.mapping)

    def test_find_across_distance_angle_lighting(self):
        for z, angle, brightness in product((240,400,600), (-30,0,30), (.35,.65,1.)):
            with self.subTest(z=z, angle=angle, brightness=brightness):
                pose = transform([-35.,0,z], rotate(angle) @ rotate(180,(1,0,0)))
                gray = draw(np.full((480,640),255,np.uint8), PANEL, corners(pose,36))
                result = self.tracker.panel(self.tracker.markers((gray*brightness).astype(np.uint8)))
                self.assertEqual(len(result), 1)

    def test_wall_switch_other_id_and_duplicate_panel(self):
        white = np.full((480,640),232,np.uint8)
        switch = white.copy()
        cv2.rectangle(switch,(190,120),(410,350),90,3)
        cv2.rectangle(switch,(225,165),(370,295),145,3)
        a = np.float32([[100,90],[170,90],[170,160],[100,160]])
        for image in (white,switch,draw(switch,PLUG,a),draw(draw(white,PANEL,a),PANEL,a+200)):
            self.assertEqual(self.tracker.panel(self.tracker.markers(image)), [])

    def test_position_angle_and_standoff_in_panel_coordinates(self):
        for delta, angle, expected in [([0,0,0],0,True),([10,0,0],0,False),
                                      ([0,10,0],0,False),([0,0,16],0,False),([0,0,0],18,False)]:
            for yaw in (-28,32):
                with self.subTest(delta=delta, angle=angle, yaw=yaw):
                    face = transform([-25,-5,220], rotate(yaw) @ rotate(180,(1,0,0)))
                    plug = self.goal.copy()
                    plug[:3,3] += delta
                    plug[:3,:3] = plug[:3,:3] @ rotate(angle,(0,0,1))
                    xy = {PANEL: corners(face,36), PLUG: corners(face @ plug,30)}
                    frame = draw(draw(np.full((480,640),255,np.uint8),PANEL,xy[PANEL]),PLUG,xy[PLUG])
                    pose = self.tracker.relative(self.tracker.markers(frame), frame.shape)
                    self.assertIsNotNone(pose)
                    self.assertEqual(np.all(self.fixture.errors(pose, self.goal) <= self.fixture.limits),expected)

    def test_visible_tips_and_slots_required_even_with_both_tags(self):
        face = transform([-25,-5,220], rotate(32) @ rotate(180,(1,0,0)))
        xy = {PANEL: corners(face,36), PLUG: corners(face @ self.goal,30)}
        frame = draw(draw(np.full((480,640),255,np.uint8),PANEL,xy[PANEL]),PLUG,xy[PLUG])
        tags = self.tracker.markers(frame)
        boxes = {}
        for k in (PANEL, PLUG):
            x,y,w,h = cv2.boundingRect(tags[k])
            boxes[k] = x, y+h+3, 35, 20
            for dx in (7,21):
                cv2.rectangle(frame,(x+dx,y+h+6),(x+dx+4,y+h+19),40,-1)
            self.assertTrue(self.fixture.teach_view(frame,k,tags[k],boxes[k]))
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)/'fixture.json'
            self.fixture.save(path)
            self.tracker.fixture = Fixture.load(path)
        self.assertTrue(self.tracker.alignment(tags, frame))
        for k in (PANEL, PLUG):
            blocked = frame.copy()
            x,y,w,h = boxes[k]
            blocked[y:y+h+1,x:x+w+1] = 120
            self.assertEqual(len(self.tracker.markers(blocked)),2)
            self.assertIsNone(self.tracker.alignment(self.tracker.markers(blocked),blocked))

    def test_missing_hidden_small_or_uncalibrated_never_aligns(self):
        # Side view: the withdrawn plug covers part of the panel tag.
        face = transform([-25,-5,220], rotate(32) @ rotate(180,(1,0,0)))
        plug = transform([50,0,23], rotate(20,(1,0,0)))
        frame = draw(draw(np.full((480,640),255,np.uint8), PANEL, corners(face,36)),
                     PLUG, corners(face @ plug,30))
        self.assertIsNone(self.tracker.alignment(self.tracker.markers(frame), frame))
        points = np.float32([[120,110],[140,110],[140,130],[120,130]])
        self.assertIsNone(self.tracker.alignment({PANEL: points}, frame))
        self.assertIsNone(self.tracker.alignment({PANEL: points, PLUG: points+100}, frame))
        self.assertIsNone(self.tracker.alignment({PANEL: points, PLUG: points+100}, frame[::2,::2]))
        self.mapping.intrinsics_calibrated = False
        self.assertIsNone(self.tracker.relative({PANEL: points, PLUG: points+100}, (480,640)))
        self.assertIsNone(OutletVision().alignment({}, frame))


class TrackingTests(unittest.TestCase):
    def setUp(self):
        self.s = RecognitionSession()
        self.s.connected = True
        self.s.camera_at = 0
        self.rev = self.s.begin()
        intent = local_intent('帮 我 找 插座')
        self.assertEqual(intent, validate_intent({'kind':'find_outlet','target':None}))
        self.assertIn('帮 我 找 插座', json.loads(speech_grammar()))
        self.s.apply(self.rev, intent, 0)
        self.s.arm(self.rev, 0)
        found = Detection('outlet',(10,100,70,160),1)
        for now in (.1,.4):
            self.assertIsNone(self.s.observe(self.rev,[found],(480,640),now))
        event = self.s.observe(self.rev,[found],(480,640),.85)
        self.assertIn('左',event.text)
        self.assertTrue(event.arm)
        self.assertIsNone(self.s.track(self.rev,False,.86))
        self.assertFalse(self.poll(.87, available=False))
        self.s.arm(self.rev,.9)
        self.assertEqual(self.s.snapshot()[2], 'ALIGNING')

    def poll(self, now, running=False, available=True):
        return self.s.poll_motor(now,available,running,round(now*1000))

    def track(self, now, aligned, running=False):
        self.poll(now,running)
        return self.s.track(self.rev,aligned,now)

    def test_alignment_stop_ack_once_deviation_and_recovery(self):
        self.assertIsNone(self.track(1., False))
        self.assertTrue(self.poll(1.01))
        for t in (1.1,1.25,1.5):
            self.assertIsNone(self.track(t, True, running=True))
        self.assertFalse(self.poll(1.51, running=True))
        self.assertIsNone(self.track(1.55, True, running=True))
        event = self.track(1.6, True)
        self.assertEqual(event.text,'已对准')
        self.assertIsNone(self.track(1.75, True))
        self.assertIsNone(self.track(1.8, False))
        self.assertFalse(self.poll(1.81))
        self.track(1.95, False)
        self.assertTrue(self.poll(1.96))
        self.assertFalse(self.s.valid_speech(event,1.97))
        for t in (2.,2.2,2.4): self.track(t,True,True)
        self.assertEqual(self.track(2.5,True).text, '已对准')

    def test_occlusion_and_loss_then_cancel_invalidate_all_output(self):
        self.track(1.,False)
        lost = self.track(1.05,None)
        self.assertEqual(lost.text,'暂时无法确认位置')
        self.assertFalse(self.poll(1.06))
        self.assertIsNone(self.track(1.1,None))
        self.track(1.2, False)
        self.assertFalse(self.s.valid_speech(lost,1.21))
        self.assertFalse(self.poll(1.7))
        self.assertEqual(self.s.track(self.rev,None,1.7,fresh=False).text, lost.text)
        self.track(1.8,False)
        new = self.s.begin()
        self.s.apply(new,Intent('stop'),1.81)
        self.assertIsNone(self.s.track(self.rev,True,2.))
        self.assertFalse(self.poll(2.))

    def test_missing_motor_or_disconnected(self):
        self.assertEqual(self.s.track(self.rev,True,1.).text,'暂时无法确认位置')
        self.assertFalse(self.poll(1.1,available=False))
        self.track(1.3,False)
        self.s.disconnect()
        self.assertFalse(self.poll(1.31))
        self.assertIsNone(self.s.track(self.rev,True,1.4))

    def test_replayed_or_delayed_frames_and_millis_wrap(self):
        self.s.poll_motor(1,True,False,30)
        self.assertFalse(self.s.recent_capture(None,1))
        self.assertTrue(self.s.recent_capture(2**32 - 20,1))
        self.assertFalse(self.s.recent_capture(2**32 - 20,1.01))
        self.assertFalse(self.s.recent_capture(2**32 - 40,1.02))
        self.assertTrue(self.s.recent_capture(25,1.03))
        self.s.poll_motor(1.6,True,False,630)
        self.assertFalse(self.s.recent_capture(50,1.61))
