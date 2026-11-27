# Ringo 硬件原型使用说明

ESP32-S3-CAM 负责摄像头、TOF050F 测距及麦克风/扬声器；电脑运行视觉模型与语音服务。摄像头用 HTTP MJPEG，语音用 WebSocket。普通聊天由 AI 回复；AI 根据对话决定是否开始或停止寻找模型支持的物品，视觉程序负责实际识别与简短方向播报。聊天不冒充实时视觉结果。

## 接线

**先断开 USB 和外部电源再接线。** 下表音频 GPIO 根据照片中的 GOUOU ESP32-S3-CAM V1.5 丝印规划，避开摄像头、TOF（GPIO1/2）和 CH340 串口。它们仍是待实物验证的分配；先核对焊盘丝印、底板接线，再上电。

| 模块 | 模块引脚 | ESP32-S3-CAM |
| --- | --- | --- |
| INMP441 | SCK/BCLK、WS、SD | GPIO38、GPIO39、GPIO40 |
| INMP441 | VDD、GND、L/R | 3V3、GND、GND |
| MAX98357 | BCLK、LRC/WS、DIN | GPIO41、GPIO42、GPIO47 |
| MAX98357 | VIN、GND | 5V、GND；先核对功放板支持 5 V，且电源电流足够 |
| 扬声器 | 两根线 | MAX98357 的 SPK+、SPK- |

所有模块共地。不要将扬声器接 ESP32 GPIO，或将 SPK- 接 GND。若功放板有 `SD/EN` 引脚，按该板说明保持使能。此方案用两组独立 I²S 信号，不能照搬旧 `.ino` 的引脚。GPIO39–42 不再用于外部 JTAG。

TOF050F 使用 `TXD→GPIO1`、`RXD→GPIO2`、`VIN→3V3`、`GND→GND`。本分支可接 DRV2605L 和 ERM 电机，默认禁振。接线、参数、单测和插座演示见[断电样件上的插座辅助](docs/OUTLET_DEMO.md)。

## 网络与烧录

1. 手机开启可上网的 **2.4 GHz 热点**；电脑连接手机热点，然后开启 SJTU VPN。热点需要允许设备互访，VPN 需要允许访问本地网络。
2. 复制 `include/wifi_secrets.example.h` 为 `include/wifi_secrets.h`，填手机热点名称、密码和电脑在手机热点中的 IPv4 地址（运行 `ipconfig` 查看，**不是 VPN IP**）。此文件不会提交到 Git。电脑 IP 变化后，修改 `RINGO_AUDIO_SERVER` 并重新烧录。
3. 音频模块断电接好且确认无短路后，把 `include/audio_config.h` 中的 `RINGO_AUDIO_ENABLED` 从 `0` 改成 `1`。未接音频模块时保持 `0`。
4. 在本目录运行以下命令；将 `COM3` 换成设备管理器中的实际串口：

```powershell
py -m platformio run --target upload --upload-port COM3
py -m platformio device monitor --port COM3 --baud 115200
```
这两个命令需要一起输入进去，不然可能会错过esp的ip信息！（使用前记得先修改COM）

串口出现 `Wi-Fi: connected, IP=...` 后，记下 ESP32 的 IP。若 20 秒内连不上手机热点，设备回退到 `ESP32-RING-DEMO` 自建热点；检查热点名称、密码与频段，不必切换电脑的网络。串口若显示 `Audio: disabled`，检查音频启用开关和引脚配置。

## 运行与检查

电脑保持连接手机热点。在浏览器打开 `http://<ESP32的IP>/` 看摄像头与测距；单独视频流是 `http://<ESP32的IP>:81/stream`。`http://<ESP32的IP>/identity` 提供网页查找所需的设备身份，不包含电量。网页查找还需启动电脑端 `tools/device_bridge.py`，具体配置见项目根目录 README。寻物视觉程序需要手部关键点和物体分割两个模型；先安装 `requirements-vision.txt` 的依赖并下载模型，然后运行：

```powershell
py -m pip install -r requirements-vision.txt
py tools\download_models.py
py tools\calibrate_camera_intrinsics.py --host <ESP32的IP>
py tools\vision_depth_demo.py --host <ESP32的IP> --calibrate
py tools\vision_depth_demo.py --host <ESP32的IP>
```

语音需本地 Vosk 中文模型、FFmpeg、电脑能访问学校 API 和 Edge TTS。API Key 只在电脑上设置，不要写进代码。先测 API，再启动服务：

```powershell
py -m pip install -r requirements-voice.txt
py tools\voice_server.py --tts-test '你好，这是电脑语音测试'
$env:RINGO_API_KEY = '你的密钥'
py tools\voice_server.py --text-test '你是谁？'
py tools\voice_server.py --host <电脑的热点IP> --vosk-model 'D:\vosk\vosk-model-small-cn-0.22'
```

电脑防火墙需允许手机热点网络入站 TCP 2700。串口出现 `Audio: computer connected` 后，对着麦克风说话并停顿，电脑应打印识别内容与回复，扬声器应播报。视频或语音连不上时，先确认两个 IP、热点设备互访和 VPN 的局域网访问权限。

先启动语音服务，再启动视觉程序，然后说“帮我找杯子”等自然话语；视觉程序未运行时不会启动寻物。支持杯子、瓶子、手机、键盘、鼠标、书、椅子、桌子、笔记本电脑、遥控器、水槽；其他类别不会交给视觉程序。说“请记住……”会把内容保存到本机 `tools/ringo_memory.db`，近期聊天也保存在该文件中，重启后仍可引用相关记忆；普通聊天不会自动形成长期记忆。数据库是未加密的本地文件，不会提交到 Git；不再需要时可在停止服务后删除。

相机内参需 9×6 内角点棋盘格；TOF 标定需在三个不同距离采集可见且确实对应光轴的标记，不能凭不可见的红外光斑猜测。`--preview` 只用于无标定预览，不播报方向。标定完成、TOF 读数有效且选到目标后，设备会以至少约 3 秒的间隔重复“往左一些”等短句；视觉判断对齐后播报一次“已对齐”。引导持续期间设备暂停麦克风监听，不能用语音中途喊停；目标丢失、视觉程序退出或更新超时后恢复。方向表示移动相机/TOF 光轴靠近画面目标，**不表示手指已经安全对准或可以触碰**。

当前语音是单用户半双工演示；TOF 仅测传感器光锥内的表面距离，二维手指指向不能当作安全触碰的精确定位。
