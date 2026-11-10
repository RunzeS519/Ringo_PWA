"""Calibrate the ESP32 camera with a printed chessboard.

Use a 9 x 6 inner-corner chessboard (10 x 7 squares). Space captures at
different image positions and board tilts, then press Enter to solve.
"""

from __future__ import annotations

import argparse

import cv2
import numpy as np

from target_geometry import Mapping
from vision_depth_demo import CALIBRATION_PATH, iter_mjpeg_frames


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="192.168.4.1")
    parser.add_argument("--cols", type=int, default=9, help="Inner corners across")
    parser.add_argument("--rows", type=int, default=6, help="Inner corners down")
    args = parser.parse_args()
    if args.cols < 3 or args.rows < 3:
        parser.error("Use at least three inner corners per axis")

    grid = np.zeros((args.cols * args.rows, 3), np.float32)
    grid[:, :2] = np.mgrid[0:args.cols, 0:args.rows].T.reshape(-1, 2)
    object_points: list[np.ndarray] = []
    image_points: list[np.ndarray] = []
    size: tuple[int, int] | None = None

    window = "Camera intrinsic calibration"
    cv2.namedWindow(window, cv2.WINDOW_AUTOSIZE)
    print("Show a 9x6-inner-corner chessboard. Space: capture; Enter: solve (12+ views); Q: quit")
    try:
        for frame in iter_mjpeg_frames(f"http://{args.host}:81/stream"):
            height, width = frame.shape[:2]
            size = (width, height)
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            found, corners = cv2.findChessboardCorners(gray, (args.cols, args.rows))
            if found:
                cv2.cornerSubPix(gray, corners, (11, 11), (-1, -1),
                                 (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER,
                                  30, 0.001))
                cv2.drawChessboardCorners(frame, (args.cols, args.rows), corners, found)
            cv2.putText(frame, f"Captured {len(image_points)}/12 | Space: capture | Enter: solve | Q: quit",
                        (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.58,
                        (0, 255, 0) if found else (0, 140, 255), 2)
            cv2.imshow(window, frame)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                return 1
            if key == ord(" ") and found:
                object_points.append(grid.copy())
                image_points.append(corners.copy())
                print(f"Captured view {len(image_points)}")
            if key in (10, 13) and len(image_points) >= 12:
                break
    finally:
        cv2.destroyAllWindows()

    if size is None or len(image_points) < 12:
        print("Need at least 12 valid checkerboard views")
        return 1
    rms, matrix, distortion, _, _ = cv2.calibrateCamera(
        object_points, image_points, size, None, None)
    if not np.isfinite(rms) or rms > 2.0:
        print(f"Reprojection error {rms:.2f} px is too high; capture varied, sharp views")
        return 1
    if CALIBRATION_PATH.exists():
        mapping = Mapping.load(CALIBRATION_PATH).scaled(*size)
    else:
        mapping = Mapping.approximate(*size)
    mapping.fx = float(matrix[0, 0])
    mapping.fy = float(matrix[1, 1])
    mapping.cx = float(matrix[0, 2])
    mapping.cy = float(matrix[1, 2])
    mapping.distortion = distortion.ravel().astype(float).tolist()
    mapping.intrinsics_calibrated = True
    mapping.calibrated = False  # TOF extrinsics must be re-sampled with the new intrinsics.
    mapping.rms_px = None
    mapping.save(CALIBRATION_PATH)
    print(f"Saved camera intrinsics to {CALIBRATION_PATH}; RMS={rms:.2f} px")
    print("Now run vision_depth_demo.py --calibrate to fit the TOF offset and angles")
    print("Distortion coefficients:", distortion.ravel().tolist())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
