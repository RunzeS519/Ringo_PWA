"""Two rigid ArUco markers on an isolated practice fixture. All lengths are mm."""
from __future__ import annotations

import argparse
from dataclasses import dataclass, field
import json
from pathlib import Path
import time

import cv2
import numpy as np

from recognition_vision import Detection
from target_geometry import Mapping

PANEL, PLUG = 17, 29
INTRINSICS = Path(__file__).with_name('tof_camera_calibration.json')
FIXTURE = Path(__file__).with_name('outlet_fixture.json')
PATCH = np.float32([[0,0], [31,0], [31,31], [0,31]])


def sample_patch(gray, corners):
    h, w = gray.shape[:2]
    if (not np.isfinite(corners).all() or not cv2.isContourConvex(corners)
            or np.any(corners < 0) or np.any(corners >= [w, h])
            or np.min(np.linalg.norm(corners - np.roll(corners, 1, axis=0), axis=1)) < 10):
        return None
    patch = cv2.warpPerspective(gray, cv2.getPerspectiveTransform(corners, PATCH), (32, 32))
    return patch if patch.std() >= 10 else None


def rotation_error(matrix):
    cosine = np.clip((np.trace(matrix) - 1) / 2, -1, 1)
    return float(np.degrees(np.arccos(cosine)))


@dataclass
class Fixture:
    sizes: tuple
    tip: np.ndarray
    limits: np.ndarray
    reference: np.ndarray | None = None
    views: dict = field(default_factory=dict)

    def __post_init__(self):
        if (np.shape(self.sizes) != (2,) or self.tip.shape != (3,) or self.limits.shape != (3,)
                or not np.isfinite([*self.sizes, *self.tip, *self.limits]).all()
                or min(self.sizes) <= 0 or min(self.limits) <= 0 or self.limits[2] >= 90):
            raise ValueError('Check marker sizes, tip offset and measured tolerances')
        if self.reference is not None:
            r = self.reference[:3, :3]
            if (self.reference.shape != (4, 4) or not np.isfinite(self.reference).all()
                    or not np.allclose(self.reference[3], [0, 0, 0, 1])
                    or not np.allclose(r.T @ r, np.eye(3), atol=1e-5)
                    or not np.isclose(np.linalg.det(r), 1)):
                raise ValueError('Invalid fixture reference pose')

    def errors(self, pose, reference):
        delta = (pose - reference)[:3] @ np.append(self.tip, 1)
        angle = rotation_error(reference[:3, :3].T @ pose[:3, :3])
        return np.array([np.linalg.norm(delta[:2]), abs(delta[2]), angle])

    def save(self, path):
        data = dict(sizes=self.sizes, tip=self.tip.tolist(), limits=self.limits.tolist(),
                    reference=self.reference.tolist(),
                    views={k: [xy.tolist(), patch.tolist()] for k,(xy,patch) in self.views.items()})
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(data, indent=2), encoding='utf-8')
        tmp.replace(path)

    @classmethod
    def load(cls, path):
        data = json.loads(path.read_text(encoding='utf-8'))
        views = {k: (np.float32(data['views'][str(k)][0]), np.uint8(data['views'][str(k)][1]))
                 for k in (PANEL, PLUG)}
        if any(xy.shape != (4,2) or patch.shape != (32,32) for xy,patch in views.values()):
            raise ValueError('Invalid fixture visibility patches')
        return cls(tuple(data['sizes']), np.array(data['tip']), np.array(data['limits']),
                   np.array(data['reference']), views)

    def teach_view(self, gray, marker, corners, box):
        x,y,w,h = box
        xy = np.float32([[x,y], [x+w,y], [x+w,y+h], [x,y+h]])
        patch = sample_patch(gray, xy)
        if patch is None or cv2.intersectConvexConvex(corners, xy)[0] > 0:
            return False
        to_marker = cv2.getPerspectiveTransform(corners, PATCH)
        local = cv2.perspectiveTransform(xy[None], to_marker)[0]
        self.views[marker] = local, patch
        return True

    def visible(self, gray, markers):
        for k in (PANEL, PLUG):
            if k not in markers or k not in self.views:
                return False
            local, reference = self.views[k]
            warp = cv2.getPerspectiveTransform(PATCH, markers[k])
            xy = cv2.perspectiveTransform(local[None], warp)[0]
            patch = sample_patch(gray, xy)
            if patch is None or cv2.matchTemplate(patch, reference, cv2.TM_CCOEFF_NORMED)[0,0] < .72:
                return False
        return True


class OutletVision:
    def __init__(self, fixture=None, mapping=None):
        self.fixture, self.mapping = fixture, mapping
        dictionary = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)
        params = cv2.aruco.DetectorParameters()
        params.cornerRefinementMethod = cv2.aruco.CORNER_REFINE_SUBPIX
        self.detector = cv2.aruco.ArucoDetector(dictionary, params)

    @classmethod
    def from_disk(cls):
        try:
            fixture = Fixture.load(FIXTURE)
            mapping = Mapping.load(INTRINSICS)
        except (OSError, ValueError, TypeError, KeyError, IndexError) as error:
            print(f'Outlet: panel search only; calibration unavailable: {error}', flush=True)
            return cls()
        return cls(fixture, mapping)

    def markers(self, frame):
        corners, ids, _ = self.detector.detectMarkers(frame)
        result = {}
        if ids is None:
            return result
        ids = ids.ravel()
        for marker in (PANEL, PLUG):
            matches = np.flatnonzero(ids == marker)
            if len(matches) == 1:
                xy = corners[matches[0]].reshape(4, 2)
                if np.min(np.linalg.norm(xy - np.roll(xy, 1, axis=0), axis=1)) >= 18:
                    result[marker] = xy
        return result

    def panel(self, markers):
        if PANEL not in markers:
            return []
        points = markers[PANEL]
        if self.fixture and PANEL in self.fixture.views:
            region, _ = self.fixture.views[PANEL]
            points = cv2.perspectiveTransform(region[None], cv2.getPerspectiveTransform(PATCH, points))[0]
            if self.mapping and (np.any(points < 0) or np.any(
                    points >= [self.mapping.image_width, self.mapping.image_height])):
                return []
        x, y, w, h = cv2.boundingRect(points)
        return [Detection('outlet', (x, y, x+w, y+h), 1.)]

    def poses(self, xy, size, matrix, dist):
        if np.min(np.linalg.norm(xy - np.roll(xy, 1, axis=0), axis=1)) < 32:
            return []
        a = size / 2
        square = np.array([[-a,a,0], [a,a,0], [a,-a,0], [-a,-a,0]], dtype=float)
        _, rotations, translations, _ = cv2.solvePnPGeneric(
            square, xy.astype(float), matrix, dist, flags=cv2.SOLVEPNP_IPPE_SQUARE)
        candidates = []
        for rv, tv in zip(rotations, translations):
            rotation = cv2.Rodrigues(rv)[0]
            camera_points = square @ rotation.T + tv.ravel()
            if np.min(camera_points[:, 2]) <= 0 or rotation[:, 2] @ tv.ravel() >= 0:
                continue
            projected = cv2.projectPoints(square, rv, tv, matrix, dist)[0].reshape(4, 2)
            error = np.sqrt(np.mean(np.sum((projected - xy) ** 2, axis=1)))
            if np.isfinite(error) and error <= 1.5:
                pose = np.eye(4)
                pose[:3, :3], pose[:3, 3] = rotation, tv.ravel()
                candidates.append((error, pose))
        candidates.sort(key=lambda item: item[0])
        return [p for e, p in candidates if e <= candidates[0][0] + .35]

    def relative(self, markers, shape):
        m, f = self.mapping, self.fixture
        if (not f or not m or not m.intrinsics_calibrated or len(markers) != 2
                or (m.image_height, m.image_width) != tuple(shape[:2])):
            return None
        matrix = np.array([[m.fx, 0, m.cx], [0, m.fy, m.cy], [0, 0, 1.]], dtype=float)
        dist = np.array(m.distortion, dtype=float)
        if min(m.fx, m.fy) <= 0 or not np.isfinite(matrix).all() or not np.isfinite(dist).all():
            return None
        panels = self.poses(markers[PANEL], f.sizes[0], matrix, dist)
        plugs = self.poses(markers[PLUG], f.sizes[1], matrix, dist)
        pairs = [np.linalg.inv(panel) @ plug for panel in panels for plug in plugs]
        if not pairs or any(np.any(f.errors(p, pairs[0]) > f.limits * .5) for p in pairs[1:]):
            return None
        return pairs[0]

    def alignment(self, markers, frame):
        pose = self.relative(markers, frame.shape)
        if pose is None or self.fixture.reference is None:
            return None
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY) if frame.ndim == 3 else frame
        if not self.fixture.visible(gray, markers):
            return None
        return bool(np.all(self.fixture.errors(pose, self.fixture.reference) <= self.fixture.limits))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host', required=True)
    parser.add_argument('--sizes', nargs=2, type=float, required=True, metavar=('PANEL_MM', 'PLUG_MM'))
    parser.add_argument('--tip', nargs=3, type=float, required=True, metavar=('X', 'Y', 'Z'))
    parser.add_argument('--limits', nargs=3, type=float, required=True, metavar=('LATERAL_MM', 'AXIAL_MM', 'DEGREES'))
    args = parser.parse_args()
    fixture = Fixture(tuple(args.sizes), np.array(args.tip), np.array(args.limits))
    mapping = Mapping.load(INTRINSICS)
    if not mapping.intrinsics_calibrated:
        parser.error('Calibrate this camera first')
    tracker = OutletVision(fixture, mapping)
    from recognition_stream import iter_mjpeg_frames
    frames = iter_mjpeg_frames(f'http://{args.host}:81/stream')
    print('Show both tags, exposed socket slots and plug tips. Press V to select the two regions. '
          'Then hold the verified insertion-entry pose and press Space. Q exits.', flush=True)
    samples, capture = [], False
    previous = 0.
    try:
        for frame in frames:
            now = time.monotonic()
            markers = tracker.markers(frame) if frame is not None else {}
            pose = tracker.relative(markers, frame.shape) if markers else None
            if frame is not None:
                gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                preview = frame.copy()
                if not fixture.visible(gray, markers):
                    pose = None
                cv2.putText(preview, f'Pose {"OK" if pose is not None else "unknown"} | {len(samples)}/15',
                            (12, 30), cv2.FONT_HERSHEY_SIMPLEX, .7, (0, 160, 240), 2)
                cv2.imshow('Outlet reference', preview)
            key = cv2.waitKey(10) & 255
            if key in (ord('q'), 27):
                return
            if key == ord('v') and len(markers) == 2:
                samples, capture = [], False
                fixture.views.clear()
                for k, title in ((PANEL, 'Select socket slots'), (PLUG, 'Select plug tips')):
                    box = cv2.selectROI(title, frame, False, False)
                    cv2.destroyWindow(title)
                    if not fixture.teach_view(gray, k, markers[k], box):
                        print('Select a high-contrast region clear of the tag. Press V to retry.')
                        break
            if key == 32:
                samples, capture = [], True
            if not capture:
                continue
            if now - previous > .45 or (frame is not None and pose is None):
                samples.clear()
            if pose is None:
                continue
            if samples and np.any(fixture.errors(pose, samples[0]) > fixture.limits * .5):
                samples.clear()
            samples.append(pose)
            previous = now
            if len(samples) >= 15:
                fixture.reference = min(samples, key=lambda p: sum(
                    np.linalg.norm(fixture.errors(p, q) / fixture.limits) for q in samples))
                fixture.save(FIXTURE)
                print(f'Saved fixture reference to {FIXTURE}')
                return
    finally:
        frames.close()
        cv2.destroyAllWindows()


if __name__ == '__main__':
    main()
