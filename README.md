# Ringo Web · 全流程四区操作

ESP32-S3-CAM、TOF050F 与语音反馈的原型工程见 [硬件演示与接线说明](hardware/esp32-s3-cam/README.md)。网页的设备查找可通过电脑端服务核验 ESP 在线状态；识别和视频尚未接入网页。

首页的四个位置分别进入设备、协助、练习和语音反馈。进入任务后，左上执行当前主操作，右上选择另一项操作，左下返回，右下打开“位置与语音”。屏幕方向改变时顺序不变。每一区都是一个原生按钮或链接，读屏名称包含动作和位置。

## 本机预览

双击 `Start-Ringo.cmd`，打开 [本机预览](http://127.0.0.1:5181/)。新克隆先执行 `npm ci`。也可以运行 `npm run dev` 使用默认端口 5173。

同一 Wi-Fi 下可用 `Start-Ringo-Phone.cmd` 查看页面。手机使用普通局域网 HTTP 地址时，浏览器通常不开放麦克风和摄像头。录音请使用电脑本机预览，或在手机上使用受信任的 HTTPS 地址。[浏览器媒体权限说明](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)

## Netlify 自动部署

仓库根目录的 `netlify.toml` 已配置 Node.js 22、`npm run build` 和 `dist` 发布目录，并为 React Router 添加页面回退，直接打开或刷新 `/device` 等内页也能加载网页。Netlify 只发布构建后的前端；电脑端设备桥接、语音与视觉程序仍需在电脑上运行。

原来的 [测试站点](https://ringowebtest.netlify.app) 由同学通过他自己的仓库发布。项目负责人应使用自己的 Netlify 账号，从 `RunzeS519/Ringo_PWA` 新建站点，并让它跟随 `voice-test` 更新：

1. 使用自己的账号登录 [Netlify 后台](https://app.netlify.com)，选择 **Add new project → Import a Git repository**（部分界面显示 **Import an existing project**），然后选择 **GitHub**。
2. 按提示安装或配置 Netlify GitHub App，只授予 `RunzeS519/Ringo_PWA` 仓库访问权，然后在列表中选择这个仓库。
3. 当前测试内容在 `voice-test`，将 **Branch to deploy / Production branch** 设为 `voice-test`。**Base directory** 和 **Package directory** 留空（前端就在 Git 仓库根目录，本机外层的 `Ringo` 文件夹不是仓库根目录）。**Build command** 为 `npm run build`，**Publish directory** 为 `dist`；构建配置以仓库中的 `netlify.toml` 为准。
4. 如需真实设备查找，在项目的 **Environment variables** 中配置构建时可用的 `VITE_DEVICE_API_URL`，值为电脑设备桥接服务的受访问控制的 HTTPS 入口；保留已有有效配置。不要填 `localhost`、`127.0.0.1` 或 ESP 的局域网 HTTP 地址。无需设备联调时可以不设此变量，网页会明确提示接口未配置。学校 AI 的 `RINGO_API_KEY` 继续只在电脑端配置，不放入 `VITE_*`。
5. 点击 **Publish / Deploy** 创建站点并触发首次部署，在 **Deploys** 中确认来源分支为 `voice-test`、提交号正确且状态为 **Published**，再打开分配给新站点的 `*.netlify.app` 地址及 `/device` 内页验证。新地址与同学的原站点不同；后续可在 Netlify 设置可用的项目名称。

连接成功后，每次 **push 到 `voice-test`** 都会触发构建，成功后更新同一个网址；仅在电脑本地保存或 commit 不会更新，构建失败时也不会替换线上版本。环境变量变化需要重新部署，`VITE_*` 在构建时写入页面，并非运行时读取。无需额外添加 GitHub Actions、部署令牌或手动上传 `dist`。

其他分支不会自动覆盖这个测试站点。长期发布若改为跟随 `main`，先将前端改动及 `netlify.toml` 合并到 `main`，再在 Netlify 修改 Production branch；其他分支的独立预览可在后台另行开启 Branch deploys，PR 可使用 Deploy Previews。

设置入口与授权流程参考 [Netlify 从仓库部署文档](https://docs.netlify.com/start/quickstarts/deploy-from-repository/)、[仓库连接文档](https://docs.netlify.com/build/git-workflows/repo-permissions-linking/) 和 [Vite 部署文档](https://docs.netlify.com/build/frameworks/framework-setup-guides/vite/)。

## 查找真实设备

网页未配置设备接口时仍可正常预览，但不会显示虚假的连接和电量。要查找 ESP：

1. 更新并烧录本仓库的 ESP 固件，确认电脑能打开 `http://<ESP的IP>/identity`，看到 `ringo-esp32-s3-cam` 身份信息。电脑与 ESP 需在允许互访的局域网；ESP IP 可从串口日志查看。
2. 电脑运行 `py hardware\esp32-s3-cam\tools\device_bridge.py --esp-host <ESP的IP> --origin http://127.0.0.1:5173`。服务只监听电脑本机 `127.0.0.1:2702`，访问 `http://127.0.0.1:2702/device` 可检查结果。
3. 复制 `.env.example` 为 `.env.local`，本机保持 `VITE_DEVICE_API_URL=http://127.0.0.1:2702`，重启 `npm run dev`。点击网页“查找设备”后才进行探测；找到后约每 5 秒复核，设备断开则清除在线状态。旧演示数据不会作为真实连接使用，也不显示没有硬件来源的电量。

这里的“在线”只说明电脑可以核验设备身份，不代表已经配对、接通语音或启动识别。Netlify 网页不能访问访客电脑的 `127.0.0.1`；部署时需为电脑服务配置**受访问控制的 HTTPS 入口**，将其地址设为 Netlify 的 `VITE_DEVICE_API_URL`，并用 `--origin https://<你的站点>.netlify.app` 精确允许该网页来源。前端环境变量会公开在网页中，不能放密钥。CORS 来源限制不是身份验证；没有访问控制前，不要把电脑服务通过公网隧道暴露。设备关闭或电脑服务离线时，网页和手机摄像头预览仍可独立使用。

## 四项任务

| 首页位置 | 操作 |
|---|---|
| 左上 · 连接设备 | 左上查找、取消或重新查找设备。右上听在线状态；未配置电脑接口时明确提示不可用。 |
| 右上 · 请求协助 | 左上选择亲友或志愿者，右上进入本机摄像头。预览页左上控制开关；离页或切后台会释放视频轨道。 |
| 左下 · 练习重复事项 | 右上依次切换事项，左上进入。可加入常用事项，开始两步练习，重听当前步骤，或从左下退出。 |
| 右下 · 语音反馈 | 首页明确提示“进入即录音”。首次点入请求麦克风权限，获得授权后即可说话，左上结束。直接打开反馈网址或刷新不会自行打开麦克风。 |

录音完成后，左上回听，右上处理原声。支持文件分享时可打开系统面板，自行选择接收人，也可以保存音频；其他浏览器提供音频下载。取消分享仍可回听。录音留在当前网页会话，刷新或关闭前请保存。已有录音时，从首页再次进入会先打开回听。重录成功后才替换上一段。离开反馈任务或将页面切到后台会停止录音。网页不转写语音，也不自行上传音频。

使用系统读屏时网站保持静音。需要网站引导时，从任务右下进入“位置与语音”，再选右上“启用 Ringo 语音”。左上可重听任务位置。录音和回听时暂停网站播报。系统读屏的语音由操作系统控制。

亲友呼叫仍属于本地演示。摄像头仅在本机预览，不请求麦克风。语音反馈只请求音频。常用事项和模式偏好沿用原来的本地存储键；旧设备演示结果不会恢复为真实在线状态。

## 验证

启动预览后运行 `npm run typecheck`、`npm run build`、`npm run verify:ui`。`npm run verify:device` 会自行启动带模拟设备接口的临时预览，验证在线、断线和刷新状态；电脑端测试使用 `py -m unittest discover -s hardware/esp32-s3-cam/tests -p test_device_bridge.py`。自动化复用已有 Playwright、Chrome/Edge 和仓库内 axe。可通过 `RINGO_QA_MODULES` 指定 Playwright 目录，`RINGO_QA_BROWSER=msedge` 选择 Edge，`RINGO_QA_URL` 指定预览地址。

结果与实际页面截图保存在 `artifacts/spatial-voice/<browser>/`。设备语音用替身验证调度；音频录制、回听和视频预览使用浏览器生成的媒体源。手机 VoiceOver/TalkBack、系统分享面板、实体麦克风回听和盲人用户任务测试仍需真机完成。此前的 [C1 验收记录](docs/STAGE_C1_REVIEW.md) 保留为历史。
