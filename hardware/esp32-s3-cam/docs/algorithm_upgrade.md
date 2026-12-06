# 算法升级研究与验证路线

## 当前基线

- `target_geometry.py::fit_mapping`：人工点击 TOF 光轴像素，拟合 x/y 平移和 yaw/pitch。没有真实外参文件时，仍用约 13 mm 偏移与视角假设。
- `mono_depth.py`：Depth Anything V2 Small 输出相对逆深度；当前仅用一个 TOF 锚点做零偏为零的比例换算，标记为 `MONO~`。
- `vision_models.py`：YOLO11n-seg 的预训练固定类别；语音询问中的新物体名称不一定可检出。

## 已加入的几何优化

`plane_calibration.py` 使用平面约束 `n_i · (t + r_i v) + d_i = 0` 拟合 TOF 原点与射线方向。棋盘角点由 OpenCV `solvePnP` 转为相机坐标下的平面；`calibrate_tof_plane.py` 负责采集与留出验证。它不要求普通 RGB 相机看到红外光点。

与旧方法相比，多姿态棋盘约束更接近物理测量模型，使用稳健损失并拒绝退化视角。现阶段只有合成数据测试；需要采集实物数据，统计未参与拟合的距离与姿态上的误差。

## 开源模型候选（尚未集成）

| 候选 | 解决的问题 | 对当前原型的判断 |
| --- | --- | --- |
| [YOLOE](https://docs.ultralytics.com/models/yoloe/) | 语音目标词直接驱动开放词汇实例分割 | 与现有 Ultralytics 接口接近；优先做杯子、按钮、门把手等类的同场景对比。首次文字提示需额外下载文本编码器。 |
| [Grounded-SAM-2](https://github.com/IDEA-Research/Grounded-SAM-2) | 文本定位 + 分割 + 跨帧跟踪 | 适合精度对照或难例分析；模型链较重，当前 6 GB 显存应先测实际延迟。 |
| [Prior Depth Anything](https://github.com/SpatialVision/Prior-Depth-Anything) | 稀疏真实深度先验与稠密深度融合 | 与 TOF + 单目最契合，但不能预设“单点 TOF”足以恢复任意目标的毫米距离；需按单点、扫描多点分别评测。 |
| [Prompt Depth Anything](https://github.com/DepthAnything/PromptDA) | 用稀疏/低分辨率深度提示恢复度量深度 | 可作融合对照；其示例主要面向更丰富的深度提示，单点输入效果需要实测。 |
| [UniDepthV2](https://github.com/lpiccinelli-eth/UniDepth) | 单目度量深度直接预测 | 可作无 TOF 的对照；对戒指近距离小目标需专门测误差，不能仅凭公开数据集排名替代。 |

## 推荐实验设计

1. 固定相机、TOF 与目标，采集不同材质、大小、距离、光照和遮挡条件；记录真实卷尺距离。
2. 外参标定用一组棋盘姿态，留出另一组距离和倾角做验证；报告中位数、P95 误差与失败率，不只报训练残差。
3. 视觉评测比较 YOLO11n-seg 与 YOLOE 的目标召回、误选率、分割掩膜质量和端到端延迟。
4. 深度评测比较当前单点比例法、Prior Depth Anything 单点提示、多帧扫描提示以及 UniDepthV2；分别统计“目标被 TOF 命中”和“TOF 命中别处”。
5. 对盲人使用场景单列指标：错报可触达距离、未找到目标时错误振动、语音提问到反馈的延迟。只有实测优于当前基线的模块才进入主流程。

当前电脑有 RTX 4050（6 GB），但本地 PyTorch 是 CPU 版；对任何新模型做速度结论前，需先配置兼容的 CUDA 版 PyTorch 并分别测 CPU/GPU。
