"""Capture checkerboard planes and fit the invisible TOF beam to the camera."""

from __future__ import annotations

import argparse

import cv2
import numpy as np

from plane_calibration import PlaneSample, fit_tof_to_planes
from target_geometry import Mapping
from vision_depth_demo import CALIBRATION_PATH, DistanceReader, iter_mjpeg_frames


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="192.168.4.1")
    parser.add_argument("--cols", type=int, default=9, help="Checkerboard inner corners across")
    parser.add_argument("--rows", type=int, default=6, help="Checkerboard inner corners down")
    parser.add_argument("--square-mm", type=float, required=True,
                        help="Measured side length of one printed checkerboard square")
    parser.add_argument("--max-validation-rmse-mm", type=float, default=10.0)
    args = parser.parse_args()
    if args.cols < 3 or args.rows < 3 or args.square_mm <= 0:
        parser.error("Use at least 3x3 inner corners and a positive measured square size")
    if args.max_validation_rmse_mm <= 0:
        parser.error("Validation RMSE threshold must be positive")
    if not CALIBRATION_PATH.exists():
        parser.error("First run calibrate_camera_intrinsics.py to create camera intrinsics")
    initial = Mapping.load(CALIBRATION_PATH)
    if not initial.intrinsics_calibrated:
        parser.error("Camera intrinsics are not calibrated")

    object_points = np.zeros((args.cols * args.rows, 3), np.float32)
    object_points[:, :2] = (np.mgrid[0:args.cols, 0:args.rows]
                            .T.reshape(-1, 2) * args.square_mm)
    samples: list[PlaneSample] = []
    board_polygons: list[np.ndarray] = []
    reader = DistanceReader(f"http://{args.host}/distance")
    reader.start()
    window = "TOF plane calibration"
    cv2.namedWindow(window, cv2.WINDOW_AUTOSIZE)
    print("Fill the TOF beam with a flat checkerboard. Vary distance and tilt.")
    print("Space: capture a still view; Enter: fit 20+ views; Q: quit")
    try:
        for frame in iter_mjpeg_frames(f"http://{args.host}:81/stream"):
            height, width = frame.shape[:2]
            mapping = initial.scaled(width, height)
            camera = np.array([[mapping.fx, 0, mapping.cx],
                               [0, mapping.fy, mapping.cy], [0, 0, 1]], dtype=float)
            distortion = np.asarray(mapping.distortion, dtype=float)
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            found, corners = cv2.findChessboardCorners(gray, (args.cols, args.rows))
            plane = None
            if found:
                cv2.cornerSubPix(gray, corners, (11, 11), (-1, -1),
                                 (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER,
                                  30, 0.001))
                ok, rotation, translation = cv2.solvePnP(object_points, corners,
                                                          camera, distortion)
                if ok:
                    matrix, _ = cv2.Rodrigues(rotation)
                    normal = matrix[:, 2]
                    plane = (tuple(float(x) for x in normal),
                             -float(normal @ translation[:, 0]))
                    cv2.drawChessboardCorners(frame, (args.cols, args.rows), corners, True)
            distance, age = reader.snapshot()
            if age > 0.25:
                distance = None
            cv2.putText(frame, f"Samples {len(samples)}/20 | TOF {distance or '--'} mm | Space/Enter/Q",
                        (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.55,
                        (0, 255, 0) if plane and distance else (0, 140, 255), 2)
            cv2.imshow(window, frame)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                return 1
            if key == ord(" "):
                if plane is None or distance is None:
                    print("Rejected: board pose or fresh TOF range unavailable")
                    continue
                samples.append(PlaneSample(float(distance), plane[0], plane[1]))
                points = corners.reshape(args.rows, args.cols, 2)
                board_polygons.append(np.array([points[0, 0], points[0, -1],
                                                 points[-1, -1], points[-1, 0]],
                                                dtype=np.float32))
                print(f"Captured {len(samples)}: {distance} mm, normal={plane[0]}")
            if key in (10, 13):
                try:
                    fit = fit_tof_to_planes(mapping, samples)
                except ValueError as error:
                    print(f"Fit rejected: {error}")
                    continue
                print(f"Train RMSE {fit.train_rmse_mm:.1f} mm; held-out RMSE "
                      f"{fit.validation_rmse_mm:.1f} mm; P95 {fit.validation_p95_mm:.1f} mm")
                if (fit.validation_rmse_mm > args.max_validation_rmse_mm or
                        fit.validation_p95_mm > 2 * args.max_validation_rmse_mm):
                    print("Not saved: held-out plane error exceeds threshold")
                    continue
                inside = 0
                for sample, polygon in zip(samples, board_polygons):
                    try:
                        aim = fit.mapping.project(sample.range_mm)
                    except ValueError:
                        continue
                    inside += cv2.pointPolygonTest(polygon, aim, True) >= 10
                if inside < 0.9 * len(samples):
                    print(f"Not saved: projected TOF axis is inside only {inside}/{len(samples)} "
                          "checkerboards; keep the board under the beam and vary its tilt")
                    continue
                fit.mapping.calibrated = True
                fit.mapping.save(CALIBRATION_PATH)
                print(f"Saved {CALIBRATION_PATH}; origin="
                      f"({fit.mapping.offset_x_mm:.1f}, {fit.mapping.offset_y_mm:.1f}, "
                      f"{fit.mapping.offset_z_mm:.1f}) mm; "
                      f"yaw={fit.mapping.yaw_deg:.2f}, pitch={fit.mapping.pitch_deg:.2f} deg")
                return 0
    finally:
        reader.stop()
        cv2.destroyAllWindows()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
