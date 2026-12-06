"""Create a source/firmware/PCB archive without bundling large model weights."""
from pathlib import Path
import hashlib
import json
import zipfile

root = Path(__file__).resolve().parents[1]
out = root / "Ringo-Roadmap-2026-12-06.zip"
pcb_archive = root / "hardware/ringo_s3_compact_rev_b/Ringo-S3-RevB-Classmate-Handoff.zip"
if not pcb_archive.is_file():
    pcb_archive = root.parent / "ringo_s3_compact_rev_b/Ringo-S3-RevB-Classmate-Handoff.zip"
files = [root / name for name in (
    "README.md", "platformio.ini", "requirements-vision.txt",
    "docs/ROADMAP_IMPLEMENTATION_STATUS.md", "docs/algorithm_upgrade.md",
    ".pio/build/ringo-revb/firmware.bin",
    ".pio/build/esp32-s3-cam/firmware.bin",
)]
files.append(pcb_archive)
for folder, pattern in (("src", "*.cpp"), ("include", "*.h"),
                        ("tools", "*.py"), ("tools", "*.ps1"),
                        ("tests", "*.py")):
    files.extend((root / folder).glob(pattern))
files = sorted(set(files))
assert all(path.is_file() for path in files)
model_files = [
    root / "models/hand_landmarker.task",
    root / "models/yolo11n-seg.pt",
    root / "models/depth-anything-v2-small/model.safetensors",
]
models = []
for path in model_files:
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    models.append({"path": path.relative_to(root).as_posix(),
                   "bytes": path.stat().st_size, "sha256": digest,
                   "included": False})
manifest = {
    "version": "2026-12-06-roadmap",
    "description": "Engineering archive; no Rev B physical integration claim",
    "model_weights": models,
    "mobile_sam_checkpoint": "models/mobile_sam.pt optional, absent",
    "files": [(path.relative_to(root).as_posix() if path.is_relative_to(root)
               else "pcb/Ringo-S3-RevB-Classmate-Handoff.zip") for path in files],
}
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for path in files:
        name = (path.relative_to(root).as_posix() if path.is_relative_to(root)
                else "pcb/Ringo-S3-RevB-Classmate-Handoff.zip")
        z.write(path, name)
    z.writestr("ARCHIVE_MANIFEST.json", json.dumps(manifest, ensure_ascii=False, indent=2))
with zipfile.ZipFile(out) as z:
    assert z.testzip() is None
    print(f"{out}: {len(z.namelist())} entries, {out.stat().st_size} bytes")
