# RINGO 路线图代码归档说明（2026-12-06）

本归档将路线图的处理顺序落实为：RGB/ToF 输入 → 手部和目标掩膜、相对深度、手部关键点 → 手部掩膜从目标掩膜扣除 → ToF 锚定临时 3D 点云 → 指向射线评分 → ToF 覆盖与阈值门控 → 语音和振动。入口为 `tools/vision_depth_demo.py`。

## 与路线图对应的代码

| 阶段 | 文件 | 当前状态 |
| --- | --- | --- |
| OV2640 RGB、VL53L1X ToF、DRV2605L | `src/main.cpp`、`platformio.ini` 的 `ringo-revb` 环境 | 已编译；尚未在 Rev B 实板验证 |
| MobileSAM 手掩膜 | `tools/hand_segmentation.py` | 有权重且安装 `mobile_sam` 时运行；缺失时明确使用关键点凸包替代 |
| YOLO11n-seg 目标掩膜 | `tools/vision_models.py` | 已运行在电脑端；目标类别受预训练权重限制 |
| Depth Anything V2 相对深度 | `tools/mono_depth.py` | 已运行在电脑端；不是度量深度 |
| 3D 目标点云与指向射线 | `tools/roadmap_fusion.py` | 新增；以单点 ToF 对相对逆深度作比例锚定，深度准确性未实测 |
| 角度、射线距离、指尖距离评分 | `tools/roadmap_fusion.py::rank_targets` | 新增；权重 0.45/0.40/0.15，阈值 0.72，需实验标定 |
| ToF 目标关联 | `tools/finger_target.py::tof_association` | 基于投影光斑与目标掩膜覆盖，不能排除遮挡 |
| 语音/振动 | `tools/vision_depth_demo.py`、`tools/speech_output.py`、`src/main.cpp` | 语音在电脑端；振动确认须同时满足 3D 评分和已标定 ToF 覆盖 |

## 运行与标定

1. 当前 Rev B 板用 `python -m platformio run -e ringo-revb` 编译；烧录需先确认板上 OV2640 FPC 模组、2.8 V I²C 线缆接点方向和电源。旧 `esp32-s3-cam` 环境仍使用 TOF050F UART。
2. 安装 `requirements-vision.txt`。MobileSAM 为可选：按官方仓库安装 `mobile_sam`，将官方 `mobile_sam.pt` 放到 `models/mobile_sam.pt`；缺失时日志打印 `landmark_hull`，不得声称运行了 MobileSAM。
3. 先进行相机内参与 ToF 外参标定。无标定时仍可看物体/相对深度预览，但 `rank_targets` 不会给出 3D 确认，因此不会发送确认振动。
4. 运行 `python tools/vision_depth_demo.py`，通过电脑麦克风说“杯子在哪里”。`--no-voice-control` 可跳过语音触发。

## 不能当作已实现的能力

- 路线图画 OV5640；当前用户选定的是 OV2640。实际模组 FPC 脚序尚未用实物核对。
- 单点 ToF 只能提供一个绝对距离锚点；目标点云和手指 3D 深度是估计，`fingertip_distance_mm` 不是实测距离。
- ToF 光斑与目标的 2D 掩膜覆盖不能保证没有前景遮挡。确认振动只是当前工程门控通过，不代表可安全触达或可用于无监督操作电梯/倒水。
- 手背前向相机是否能看到佩戴者的食指关键点，需用实际支架和视场实测。看不到时仅提供物体语音检索，不触发指向确认振动。
- 视觉网络、MobileSAM 和语音均在电脑端运行。ESP32-S3 只负责采集与执行；当前不是独立戒指端推理。
- 没有 Rev B 实板联调、带尺真实距离误差、遮挡误报率、视觉延迟或盲人使用评估数据。

验证记录：`python -m unittest discover -s tests -q` 为 24 项通过；`python -m platformio run -e ringo-revb` 编译成功。上述验证不等同于实物联调。

依赖来源：[Pololu VL53L1X Arduino 库](https://github.com/pololu/vl53l1x-arduino)、[MobileSAM 官方仓库](https://github.com/ChaoningZhang/MobileSAM)。
