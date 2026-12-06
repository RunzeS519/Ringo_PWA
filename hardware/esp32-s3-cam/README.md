# ESP32-S3-CAM 智能戒指技术验证

> 路线图算法代码与已知限制见 [docs/ROADMAP_IMPLEMENTATION_STATUS.md](docs/ROADMAP_IMPLEMENTATION_STATUS.md)。Rev B（OV2640 + VL53L1X）使用 `ringo-revb` 构建环境；旧 TOF050F UART 演示使用 `esp32-s3-cam`。

这是一个 **ESP32-S3-CAM + TOF050F + DRV2605L + 电脑视觉推理** 的技术验证工程。ESP32 提供摄像头画面、测距数据、振动接口和 Wi-Fi 热点；电脑运行手部关键点、物体分割和单目相对深度模型，选择食指在画面中指向的目标，并结合 TOF 读数估计目标距离。

## 1. 断电接线

先断开 USB，再接线。所有模块必须共地。当前固件按现用的 DRV2605L 驱动板和 **ERM 偏心振动电机** 配置；若换 LRA 线性马达，需改驱动配置。

| 模块 | 模块引脚 | ESP32-S3-CAM 引脚 | 说明 |
| --- | --- | --- | --- |
| TOF050F | VIN | 3V3 | 测距模块供电 |
| TOF050F | GND | GND | 共地 |
| TOF050F | TXD | GPIO1 | 传感器发送 → ESP32 UART1 RX |
| TOF050F | RXD | GPIO2 | ESP32 UART1 TX → 传感器接收 |
| DRV2605L | VIN | 3V3 | I²C 上拉应保持 3.3 V |
| DRV2605L | GND | GND | 共地 |
| DRV2605L | SDA | GPIO21 | I²C 数据 |
| DRV2605L | SCL | GPIO14 | I²C 时钟 |
| DRV2605L | IN | 不接 | 本工程用 I²C 触发 |
| 振动电机 | 两根线 | DRV2605L 的 `motor +` / `motor -` | **不要接 ESP32 GPIO** |

相机引脚定义在 `include/camera_pins.h`。TOF 发射窗和相机镜头应刚性固定，标定后不能改变相对位置。TOF050F 正面的椭圆形窗口是光学区域；850 nm 红外发射点肉眼不可见。不要把电路板边缘当成光学中心测量基线。

## 2. 安装环境和模型

在 Windows PowerShell 中进入本目录 `D:\ring`。需要 Python、PlatformIO；电脑视觉部分需要 `requirements-vision.txt` 中的库。本机 `py -m platformio` 可用，`platformio` 裸命令未加入 PATH。如果 `py -m platformio --version` 提示模块不存在，先运行 `py -m pip install platformio`。

```powershell
py --version
py -m platformio --version
py -m pip install -r requirements-vision.txt
```

本工作目录已有 `models/hand_landmarker.task`（MediaPipe 手部关键点）、`models/yolo11n-seg.pt`（YOLO 实例分割）和 `models/depth-anything-v2-small/`（Depth Anything V2 Small 单目相对深度，约 99 MB）。复制工程到别的电脑时，要连同 `models` 一起复制；程序从本地目录加载，不要求 ESP32 热点能访问互联网。若第三个目录缺失，可先在有互联网的电脑上下载，再复制整个目录：

```powershell
py -c "from huggingface_hub import snapshot_download; snapshot_download(repo_id='depth-anything/Depth-Anything-V2-Small-hf', local_dir='models/depth-anything-v2-small', allow_patterns=['config.json','preprocessor_config.json','model.safetensors'])"
```

单目模型来源：[Depth Anything V2 官方仓库](https://github.com/DepthAnything/Depth-Anything-V2)及其 [Small 模型文件](https://huggingface.co/depth-anything/Depth-Anything-V2-Small-hf)。上述网络均在电脑上运行，ESP32 不运行模型。默认单目模型输入 392×392；CPU 上帧率取决于电脑性能。

## 3. 烧录并看启动日志

当前配置为 USB 串口 **COM5**、115200 波特率。如果设备管理器显示另一个 COM 口，先修改 `platformio.ini` 的 `upload_port` 和 `monitor_port`。

```powershell
py -m platformio run
py -m platformio run --target upload
py -m platformio device monitor --port COM5 --baud 115200
```

最后一条命令要在**交互式 PowerShell 终端**运行，退出用 `Ctrl+C`。正常启动应出现 `ESP32-S3-CAM demo starting...`、`Wi-Fi: ESP32-RING-DEMO` 和 `Open: http://192.168.4.1/`。再分别看：

- `DRV2605L: online`：仅说明 I²C 地址 `0x5A` 应答，还需实际确认电机振动。`not found` 先检查 VIN/GND/SDA/SCL。
- `TOF distance: ... mm`：说明串口收到有效测距帧。`RX bytes=0` 表示 GPIO1 没收到任何字节，先检查 TOF 供电、共地、TXD → GPIO1；此时调算法或波特率无法解决断线。
- `Camera init failed`：核对 `include/camera_pins.h` 与具体板型。视频和 TOF 的故障要分开排查。

## 4. 分别验证摄像头、TOF、振动

电脑或手机连接 Wi-Fi `ESP32-RING-DEMO`，密码 `esp32cam`。这是 ESP32 在 **2.4 GHz / 信道 6** 建立的本地热点，没有互联网属正常现象。Windows 有时会从它切回 `SJTU`；测试前用 `netsh wlan show interfaces` 确认当前 SSID 确实是 `ESP32-RING-DEMO`。若扫描不到热点，先断开 `SJTU` 再刷新 Wi-Fi 列表。测试后可切回原网络。

| 测试 | 地址或命令 | 预期 |
| --- | --- | --- |
| 摄像头网页 | `http://192.168.4.1/` | 显示实时画面和测距文字 |
| 视频流 | `http://192.168.4.1:81/stream` | MJPEG 画面 |
| TOF 原始值 | `http://192.168.4.1/distance` | JSON 中 `valid:true`、`mm` 随目标移动变化 |
| 电机短振 | `http://192.168.4.1/haptic?cmd=click` | 返回 `ok:true`，电机实际短振 |

TOF 固件约每 200 ms 查询一次，输出单位是毫米。`/distance` 的 `valid:false` 表示最近没有有效测距；电脑脚本还会丢弃时间过旧的数据。振动模式可用 `cmd=left/right/up/down/aligned/off` 手动测试：左单击、右双击、上单段、下双段、对准三连击。`ok:true` 只证明驱动器接受命令，不证明电机机械上已振动。

若两个模块同时离线，先在**通电状态**测量各自 VIN–GND 是否约 3.3 V，再核对共地。不要在通电时改线。

## 5. 标定相机与 TOF

标定分两层，建议先做相机内参，再做 TOF 相对相机的位置。未标定时仍能看手指和物体，但投影采用**横向约 13 mm、其余偏移和夹角为 0、相机水平视角暂按 60°**的粗略初值；13 mm 的左右符号尚未确认。

### 5.1 相机内参（推荐）

准备 10 × 7 格棋盘纸，即横向 9、纵向 6 个内角点。连接 ESP32 热点后运行：

```powershell
py tools\calibrate_camera_intrinsics.py
```

将棋盘放在不同位置和倾角，清晰检出角点时按空格采集，至少 12 张；按回车求解。程序保存焦距与镜头畸变。无棋盘时可跳过，但后续得到的毫米偏移只是估算值。

### 5.2 TOF 相对相机标定

```powershell
py tools\vision_depth_demo.py --calibrate
```

首次运行且没有已完成的标定文件时，程序也会自动进入此模式。若要先看实时识别，可运行 `py tools\vision_depth_demo.py --preview` 跳过自动标定；此时几何关系仍是近似值，不能把 TOF 距离归属给选中物体。按 `M` 切换 TOF 位于相机左侧或右侧。需要用夹具或受控扫描，使可见标记的中心确实对应 TOF 的测量光轴；**红外光斑不可见，单靠图像和一次距离值无法自动找出光轴**。

保持目标静止，确认 TOF 正在输出有效距离，再点击图像中的对应标记中心；至少在三个不同距离采样，距离跨度 ≥80 mm。按 `S` 拟合水平/垂直偏移与夹角。像素拟合残差 >20 px 时不会保存。结果写到 `tools/tof_camera_calibration.json`。`U` 撤销上一点，`C` 退出或再次进入标定。TOF 离线时不能采样；要先预览识别，可按 `C` 暂时跳过。

### 5.3 棋盘平面鲁棒标定（推荐的进阶路线）

先完成第 5.1 节相机内参，再使用**已量过单格边长**的平面棋盘。让棋盘覆盖 TOF 测量方向，在不同距离和倾角保持静止采集至少 20 组图像与 TOF 读数：

```powershell
py tools\calibrate_tof_plane.py --square-mm 20
```

按空格采样、回车拟合、`Q` 退出；`20` 只是示例，必须换成实际测得的方格边长（毫米）。程序从棋盘角点与 `solvePnP` 求每帧平面，在平面上拟合不可见的 TOF 射线，用鲁棒损失压制异常样本，并留出样本检验误差。只有留出误差过关、且拟合光轴落在大部分棋盘内部，才保存外参。这个标定仍需实物采样与独立测距验证；它不等于已经证明复杂反射场景的目标距离可靠。

## 6. 联合演示

确保电脑仍连接 ESP32 热点，并且第 4 步的画面、`valid:true` 和电机振动都已通过，然后运行：

```powershell
py tools\vision_depth_demo.py
```

把一个杯子或瓶子放在 TOF 可测范围内。启动后可直接问“杯子在哪里？”，程序记住要找的是杯子并开始识别；说“瓶子在哪里？”会改找瓶子，说“停止寻找”则暂停。程序用食指关节和指尖估计**图像平面**中的紫色指向线，在所问类别中选择射线首先碰到的分割物体。若手指模糊或未进入画面，只有画面中恰好一个较可信的所问类别物体时才自动选中。检测到其他类别不会振动。通用模型不认识的目标无法凭语音问题直接定位；按 `Q` 或 Esc 退出。第二个窗口显示单目相对深度图，暖色通常表示较近；该图的颜色和数值都不是毫米。程序持续接收视频，只处理最新一帧，避免推理较慢时画面不断积压。

调试时可用 `py tools\vision_depth_demo.py --no-depth` 关闭单目网络；`--depth-size 392` 可调整输入尺寸（至少 196，且为 14 的倍数）。完成 TOF 光轴标定后，才会在选中目标上尝试单目距离换算。

### 6.1 电脑端语音交互与反馈

联合演示默认使用电脑麦克风持续识别中文自然提问。可以问“杯子在哪里？”、“瓶子有多远？”；之后用“它多远？”追问当前目标，用“再说一遍”重复最近一次反馈，或说“停止寻找”。电脑需有中文语音识别引擎、麦克风、扬声器或耳机及中文语音。程序会回答正在寻找什么；未找到目标时定期提示调整方向，选中稳定的所问目标后播报物体、在相机画面中的左/中/右方位和距离。该方位以相机画面为参照。当前以本地识别和规则解析支持常见物体及这些追问，尚不能回答任意开放问题。语音处理不阻塞相机推理。`--no-voice-control` 可直接运行原来的无语音目标选择演示，`--no-speech` 关闭语音播报。

已完成 TOF 光轴标定且光锥充分落在目标内时，播报“距离约 … 厘米”；单目深度得到 TOF 锚定估算时，播报“估计距离约 … 厘米”；只有 TOF 候选匹配、相对深度或尚未完成标定时，播报“距离未确认”。画面里出现多个同类目标且没有可靠食指指向时，暂不自动选中；可让其中一个目标单独进入画面。目标需连续出现至少两帧，距离发生明显变化时才会再次播报，最短间隔为 8 秒。

| 画面标记 | 含义 |
| --- | --- |
| 紫色线/圆点 | 图像中的食指指向与指尖；看不到手或食指弯曲时可能不出现 |
| 物体框与名称 | 电脑识别到的物体，或手动框选区域 |
| `AUTO OBJECT` | 未得到食指指向时，自动选中画面里唯一且较可信的分割物体；找到后发一次确认振动 |
| 黄色十字 | 按当前 TOF 读数投影到图像的测距轴 |
| 橙色圆圈 | 估计的 TOF 测距光锥范围 |
| `TOF candidate` | 测距轴落入选中物体，但周围可能还有其他反射物 |
| `TOF BOX MATCH` | 已有几何标定，且估计光锥至少 85% 落入目标掩膜；仍需实测验证 |
| `MONO~ N mm` | TOF 测到画面另一处，以该点给单目相对深度设尺度后的**粗略估计**；不是 TOF 直接测量值 |
| `relative nearer/similar/farther` | 无可靠 TOF 尺度时，只与当前画面的深度中位数比较远近；没有毫米值 |
| `GEOMETRY: APPROXIMATE / FOV ASSUMED` | 使用了未实测的安装偏移/相机视角 |

距离显示优先级：目标与 TOF 光锥充分匹配时显示 `TOF N mm`；仅可能匹配时显示 `TOF candidate N mm`；光锥落在画面其他位置、且光轴已标定、TOF 读数新鲜、该处深度图稳定时，显示 `MONO~ N mm`。换算使用目标掩膜内部和 TOF 投影点附近的相对逆深度中位数，近似公式为 `目标毫米 ≈ TOF 毫米 × 光轴处逆深度 / 目标逆深度`。它假设逆深度零偏为零，单个 TOF 锚点无法确定真实尺度与零偏；若尺度比超出 0.5～2.0 或锚点落在深度边界，就退回相对远近。没有有效 TOF 或未完成光轴标定时，也只显示相对远近。

电脑只在目标稳定选中时，向 DRV2605L 发送一次现有的 `aligned` 确认振型；暂停或失去目标时关闭振动。该振动表示**视觉模型找到了所选目标**，不表示手指已经对准、可安全触碰或深度已确认。ESP32 固件和 GPIO 接线无需更改。演示时保持手和物体尽量静止，因为当前视频帧与 TOF 数据没有严格的同帧时间同步。

## 7. 常见故障定位

| 现象 | 先做什么 |
| --- | --- |
| `192.168.4.1` 超时 | 用 `netsh wlan show interfaces` 看 SSID；连到 `SJTU` 时该地址不可达。确认 ESP32 热点后再试。 |
| 扫不到 ESP32 热点 | 看串口是否输出 `Wi-Fi: ESP32-RING-DEMO`；Windows 连着 5 GHz 校园网时先断开再扫描 2.4 GHz。 |
| TOF `RX bytes=0` | 测 TOF VIN–GND；核对 TOF TXD → GPIO1、RXD → GPIO2、共地；检查接头松动。 |
| DRV2605L `not found` | 测 VIN–GND；核对 SDA → GPIO21、SCL → GPIO14、共地；驱动板应为地址 `0x5A`。 |
| DRV 在线但没有振动 | 检查电机是否接在 `motor +/−`、电机类型是否为 ERM、供电是否因振动下跌。 |
| 摄像头有画面但目标没有名称 | 先按 `C` 退出标定模式；通用模型只识别训练过的类别。 |
| 有物体但没有紫色食指线 | 保证手指在相机视野内并伸直；戒指正前方相机若看不到本人的手指，需另做固定的相机—食指方向标定。 |
| 只有 `TOF candidate` | 测距光锥较宽，目标或掩膜太小；换大目标、保持静止并完成标定。不要把候选值当作按钮距离。 |
| 只有 `relative`，没有 `MONO~` | 检查 `/distance` 是否 `valid:true`、TOF 光轴标定是否已保存；若锚点深度变化过大或与目标相差太远，程序会拒绝毫米换算。 |
| 提示缺少单目模型 | 检查 `models/depth-anything-v2-small/` 中是否有 `config.json`、`preprocessor_config.json`、`model.safetensors`；按第 2 节下载。 |
| 画面更新慢 | CPU 推理可能是瓶颈；先用 `--no-depth` 对照，再试较小的合法 `--depth-size`，例如 280。 |

## 8. 当前能力边界与文件

已接入单目相对深度网络，但它不能独立测出真实毫米距离；`MONO~` 是单点 TOF 校准下的粗估。TOF 只提供自身光锥内的距离，显示的 TOF 毫米数是 **TOF 到反射表面** 的读数，不是指尖到目标的距离。紫色指向线是二维推断，不是已知的三维食指射线。光锥内更近的物体可能造成误归属。预训练模型能识别杯子、瓶子等常见类，但没有电梯按钮类；电梯按钮的自动识别需要数据标注与专门训练。

- `src/main.cpp`：ESP32 摄像头、TOF、振动与 HTTP 固件。
- `include/camera_pins.h`、`platformio.ini`：板子引脚和烧录配置。
- `tools/vision_depth_demo.py`：电脑端预览、选择、标定与振动引导。
- `tools/mono_depth.py`：单目相对深度推理、目标深度聚合与 TOF 单点换算。
- `tools/vision_models.py`、`tools/finger_target.py`、`tools/target_geometry.py`：模型推理、二维指向、TOF 投影。
- `tools/calibrate_camera_intrinsics.py`：棋盘格相机标定。
- `tests/`：指向、几何标定和单目换算的数值测试；运行 `py -m unittest discover -s tests -v`。
