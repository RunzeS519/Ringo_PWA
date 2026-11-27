# Ringo 插座辅助原型交接

从 `RunzeS519/Ringo_PWA` 的 [`codex/three-recognition-tests` 分支](https://github.com/RunzeS519/Ringo_PWA/tree/codex/three-recognition-tests) 建立独立开发分支。硬件工程位于 `hardware/esp32-s3-cam/`。先阅读[三类识别测试](RECOGNITION_TEST.md)和[硬件说明](../README.md)，用现有启动入口核对设备、视频和语音连接。

现有链路是硬件麦克风 → Vosk 转写 → 学校模型解析意图 → 电脑本地视觉识别 → ESP32 喇叭播报。数字 6、7 和蓝色寻找已完成真机测试，蓝色辨色有成功日志。透明杯在先前独立测试中通过，统一入口仍待实物复验。摄像头左右和上下校正已烧录，本轮重连已验证画面与语音恢复。当前固件使用语音反馈，插座/插头检测、插入位姿和振动反馈属于新功能。

| 位置 | 可复用内容 |
| --- | --- |
| 仓库根目录 `Start-Ringo-Recognition.cmd` | 启动统一测试。学校 API 密钥由操作者在本机输入。 |
| [`tools/recognition_intent.py`](../tools/recognition_intent.py) | 语音意图结构和学校模型解析，可扩展“帮我找插座”。 |
| [`tools/recognition_vision.py`](../tools/recognition_vision.py) | 数字、颜色和杯子视觉检测，可参考其输出格式。 |
| [`tools/recognition_session.py`](../tools/recognition_session.py) 和 [`tools/recognition_test.py`](../tools/recognition_test.py) | 任务状态、稳定确认、取消、音频连接和真实反馈。现有寻物完成后结束，新任务找到插座后仍需继续跟踪对准。 |
| [`src/audio_link.cpp`](../src/audio_link.cpp) 和 [`src/main.cpp`](../src/main.cpp) | ESP32 音频 WebSocket、视频流、测距和摄像头配置的入口。 |
| [`include/camera_orientation.h`](../include/camera_orientation.h) 和 [`tools/target_geometry.py`](../tools/target_geometry.py) | 画面方向与历史相机/TOF 标定代码。使用当前相机安装和输出方向重新校验。 |

旧提交 [`e75dd20`](https://github.com/RunzeS519/Ringo_PWA/commit/e75dd20) 曾包含 DRV2605L 振动原型，可参考当时的驱动方式。按本次实物的驱动板、电机型号和现有摄像头、TOF、音频引脚重新核对接线。先单独测试一次短振，再接视觉事件。

## 任务一　找到插座

用户说“帮我找插座”，设备确认开始寻找。先选一种演示用插座外形，采集该面板在不同距离、角度和照明下的样例，并加入墙面、开关等负样例。稳定位于画面中的插座才播报方位，目标丢失时提示重新取景。

先查杯子模型的类别表。若没有插座类别，可选能覆盖插座的模型，或采集数据训练专用检测器。可先在练习面板上使用视觉标记验证相对定位，记录演示依赖标记的条件，并把无标记插座识别单独验收。

## 任务二　对准后短振一次

第一版使用纯塑料练习插座和插头样件，整套样件不接市电。找到面板后，继续估计插口和插头的相对位置、角度与距离。可先在面板和插头外壳分别固定已知尺寸的 ArUco 标记，用标定后的相机和已知安装偏移估计两者的相对位姿。[OpenCV ArUco 位姿估计](https://docs.opencv.org/4.x/d5/dae/tutorial_aruco_detection.html)

在练习件上测量实际可插入时的横向偏差、角度和距离，确定一致的容差。只有这些条件在连续新帧中同时成立，ESP32 才短振一次，表示已对准练习插口。在同一次对准中保持安静，退离并重新对准后可再次振动。遮挡、低置信度、偏移、角度错误、画面停更、断线或取消任务时清除确认状态。位置框和单点 TOF 读数只能作为辅助证据。

用实际插入练习件来验证对准提示是否有用。若还要播报“已插到底”，用练习件上的机械到位开关等独立证据确认，作为另一个状态。带电插座的使用和电气安全验证超出本轮纯塑料练习原型的范围。[OSHA 电气作业安全说明](https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.333)

## 验收记录

1. 分别记录“找到插座并播报方位”“已对准并只振一次”“练习插头实际插入”这三件事的结果。
2. 用同一套练习件测正对、左右偏移、倾斜、遮挡、退离后再对准、画面停更和断线。记录每种条件的试验次数、误振、漏振和反馈延迟，用人工观察或到位开关核对实际位置。
3. 交付新分支、启动方式、接线说明、标定步骤和实测结果。跑一遍原有数字、颜色和水杯入口的回归检查。
