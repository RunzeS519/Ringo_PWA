# Ringo Web — 阶段 B 验收报告

日期：2026-11-04（开发开始于 2026-11-03）。状态：实现完成，等待用户审核；本阶段结束后停止。

## 1. 实现范围

沿用 React + Vite + TypeScript + React Router、原有六页和导航结构，界面全部改为英文。保留 Logo、卡片、统一电量、大按钮及现有设计语言，没有增加一级页面或网站运行依赖。

- **设备查找**：Device 的 Find Device 进入 Searching，显示文字进度；同一个主按钮变为 Cancel search，取消后可 Try again。Demo search outcome 可确定性选择成功或失败，约 2.7 秒后给出相应结果并更新卡片状态。Home 的 Find Device 会进入 Device 并开始成功演示。取消、离页会清理计时器，不产生延迟结果；不联系硬件、不触发真实响铃或振动。
- **交互记忆**：初始建议来自三次成功操作的模拟数据；Run repeated-task demo 可再次模拟三次成功，提供文字进度、完成通知和建议。Review suggestion 弹窗展示建议名称、原因、完整步骤、Demo 说明和 Save / Cancel。仅明确点击 Save 才写入 localStorage；取消、Esc、重复演示、刷新均不会自动保存。已保存内容可打开查看，刷新或离页返回仍可读取。重复保存同一建议会提示已有记录，不新增副本。
- **存储异常**：读取、JSON 格式或结构错误、存储被禁用／容量不足均给出真实错误；不报告保存成功，不覆盖损坏数据，错误时弹窗保留并允许重试或取消。读取错误与“没有记忆”使用不同文案。监听其他标签页的 storage 变更。
- **英文朗读**：现有五页 Read 按钮用于页面摘要；亲友页沿用原设计不新增页头朗读。另提供查找状态、建议、保存结果、记忆详情及占位操作反馈的明确朗读入口。Read / Stop 和 pressed 状态清晰，所有按钮共用单一播放控制，切换朗读目标先取消旧播放。
- **基础反馈**：通知为明确空态；亲友演示请求可 Decline 并进入空态，可 Reset 恢复。其余真实功能未接通的入口提供具体的英文 Demo 提示，并可主动朗读／关闭。摄像头、麦克风、Respond、Call、授权及设置不会伪装成已连接或已发送。

原有三条记忆保留为 **Example memories**，与确认保存的 **Saved memories** 分开，不预先写入个人记忆。

## 2. 修改及新增文件

| 文件 | 内容 |
|---|---|
| `src/App.tsx` | 英文页面标题、切页焦点与语音清理、持久操作反馈及关闭后焦点恢复 |
| `src/components/UI.tsx` | 复用朗读按钮、反馈、英文导航、原生模态对话框与焦点管理 |
| `src/pages/Pages.tsx` | 六页英文文案及设备、记忆、请求与占位反馈交互 |
| `src/data/demo.ts` | 英文模拟账户、设备、重复成功建议、示例记忆 |
| `src/hooks/useSpeech.tsx`（新增） | 单一语音控制、声音选择、异步列表、停止、错误与生命周期管理 |
| `src/hooks/useDeviceFinder.ts`（新增） | 模拟查找状态、进度、取消与计时器清理 |
| `src/hooks/useMemories.ts`（新增） | 模拟成功事件、确认保存、持久化验证、去重及异常处理 |
| `src/styles.css` | 必要对比度修复、英文及放大文字重排、弹窗、动态反馈、减少动画与强制色支持 |
| `index.html` | `lang="en"`、英文标题与描述，保留页面缩放 |
| `scripts/verify-stage-b.cjs`（新增） | 功能、语音生命周期、存储故障、响应式、键盘、平台无障碍树及有限对比度检查 |
| `package.json` | `verify:ui` / `verify:stage-b` 指向本阶段验收脚本 |
| `README.md` | 当前启动、测试、演示与阶段边界 |
| `docs/RINGO_CONTEXT.md` | 追加本轮明确要求与必要修复的决策记录，保留历史决策 |
| `docs/STAGE_B_REVIEW.md`（新增） | 本报告 |
| `artifacts/stage-b/`（新增） | 当前测试报告和截图，Edge 单独保存到 `msedge/` |

构建更新 `dist/` 与 TypeScript 构建缓存。未修改阶段 A 的原始设计图、Logo、报告、截图或历史验收脚本。`scripts/verify-ui.cjs` 留作中文阶段 A 的历史材料，当前 npm 验收命令执行新的英文阶段 B 测试。

## 3. 使用及可重复演示

### 设备

1. 打开 `/device`，Demo search outcome 选择 Device found。
2. 点击 Find Device，确认有 Searching 文字和 3 步进度；Read 可朗读当前状态，Stop 停止。
3. 点击 Cancel search，确认取消提示，等待后不会偷偷变为成功。
4. Try again，约 2.7 秒后显示 Device found、模拟位置与 Demo 限制。
5. 选择 Device not found，再 Try again，确认失败提示并再次重试。
6. Home 的 Find Device 是同一演示入口；搜索离页后计时器会清理。

### 记忆

1. Device → My Memories。Saved memories 首次为空，下面的三条 Example memories 只是示例。
2. 点击 Run repeated-task demo，等待三次模拟成功；这个过程不写入存储。
3. 点击 Review suggestion，阅读完整内容，或点击弹窗内 Read。
4. Cancel / Esc：关闭弹窗、焦点返回 Review suggestion、提示未新增保存。
5. 再次审阅并 Save：提示已保存，在 Saved memories 查看 Metro accessible elevator。刷新页面后仍可查看详情和朗读。
6. 再运行演示并 Save：提示 already saved，不增加重复记录。

存储键为 `ringo.demo.memories.v1`。数据仅位于当前浏览器与站点来源（协议、主机和端口）；换浏览器或换端口不会共享，也不会上传服务器。浏览器清除站点数据会删除这些记忆。若需从空白重新演示，可在开发者工具中仅删除这个键后刷新；这会删除此来源下已确认的演示记忆。数据损坏或被禁用时，先修复／开放该来源存储后再重试。

### 其余页面

- Welcome：选择角色、Continue。两种身份分别进入 Home 或 Trusted connection。
- Notifications：No new notifications 空态。
- Support：尝试摄像头、麦克风、亲友和志愿者按钮，均有具体的未接入说明，无权限请求。
- Trusted connection：Decline → 空态 → Reset demo request。Respond / Call 只说明尚未连接，不发出真实请求。
- 未实现的资料、学习、反馈、设置、授权入口均有可见和可访问的 Demo 提示，提示保持到关闭或离页，不限时消失。

## 4. 语音机制

使用浏览器原生 `speechSynthesis` / `SpeechSynthesisUtterance`，不接付费配音或第三方语音服务。

- 用户点击 Read 才调用 `speak()`，与点击同步，适应移动端用户激活要求；普通操作、状态变化、路由切换不会主动启动合成。
- 优先可用的 en-US 声音，再选其他英语；同一语言内参考 Natural / Enhanced / Premium / Neural 名称及本机声音。声音名只是选择线索，无法保证任何平台都有同名、相同自然度或特定厂商声音。
- 初始化读取 `getVoices()`，监听 `voiceschanged`，每次主动朗读时再次获取。列表暂为空时使用 `lang="en-US"` 请求浏览器默认英语，不在异步回调中擅自重播。
- 单一控制器先 cancel 再播放；重复点击同一目标停止，避免排队叠加。界面区分 Starting、Playing、Stop、Finished、Stopped。
- 使用播放代次隔离旧事件，保留 utterance 引用；结束、错误、启动超时（12 秒）、卸载时清理。切页在浏览器绘制前停止；弹窗打开、关闭、页面隐藏或 pagehide 也停止相关播放。
- 不支持接口、合成错误、启动超时提供文字与可访问的降级说明。弹窗内也能看到降级信息；可继续使用文字与系统屏幕阅读器。
- 动态业务结果通过 `role="status"` / polite live region 通知；不会同时自动调用 speechSynthesis。播放正常状态以按钮和普通文字表示，仅错误使用 live region，减少与系统读屏重复。长建议通过语义段落浏览，额外朗读由用户自行选择。

平台语音引擎可能依赖已安装的语言包或网络；本项目不保证离线语音。原生 API 存在并不代表发声、音色或英语资源已经验证。

参考：[MDN SpeechSynthesis](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis)。

## 5. 无障碍优化清单

- HTML 语言为英文；每页单一 h1，标题层级、main、header、nav、表单、列表、按钮和链接有正确语义。
- 切页设置 document.title、将焦点移至该页标题并回到页首；包含 Skip to main content。修复旧代码会先选中整个 main 而不是标题的问题。
- 图标 SVG 保持 `aria-hidden` 和不可聚焦；Logo 有名称，其余装饰图片为空 alt；可操作项有文本或明确 accessible name。
- 状态有文字，不依赖动画或颜色；搜索进度不每一步都反复 live 播报；结果与取消仅做适当状态通知。
- 原生 `<dialog>.showModal()` 提供背景不可操作性；开窗焦点到标题，Tab / Shift+Tab 限于弹窗，Cancel / Esc / Close 可退出。关闭回到原触发按钮，失败保持在对话框内。平台无障碍树检查背景被排除。
- 主要触控目标约 44–56 CSS px 或更大；单选框整个角色卡片可点击。可键盘完成导航、搜索、审阅、取消及保存。焦点可见，没有正 tabindex。
- 字号与正文行高改用 rem，固定高度改为可增长的最小高度；英文可换行，放大后页头和导航可重排；页面可正常纵向滚动，底栏处于文档流中不覆盖内容。viewport 没有限制缩放。
- 适配 `prefers-reduced-motion`，减少不必要动效；强制颜色模式增加控件边界。
- 必要小幅色彩修复：按钮背景由 `#01A6EB` 改为同色系 `#0079AD`；白字从约 2.7:1 改善到 **4.84:1**。Logo 和装饰电量环保留原色。正文约 15.26:1、浅灰底辅助文字约 5.53:1、朗读按钮约 5.34:1、Demo 标签约 6.40:1。

对比度仅核验主要已用色组合；不等于完整 WCAG 2.2 AA 认证。Logo 亮蓝保留原设计，装饰电量环仍较浅，电量和就绪信息始终同时提供深色文字。建议后续结合真实视障用户评估是否需要高对比度主题；这类较大视觉决策本阶段未擅自实施。

依据：[W3C 模态对话框交互模式](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)、[WCAG 2.2 文字对比度说明](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)。

## 6. 自动化测试结果

`npm run typecheck` 与 `npm run build` 均通过。Playwright 使用本机已安装的 **Chrome 156.0.8078.80** 和 **Edge 156.0.4314.58**，每个浏览器 **13 / 13 组通过**、页面运行异常 **0**。

| 检查范围 | 结果与边界 |
|---|---|
| 六路由、角色选择、标题与切页焦点、导航链路 | 通过 |
| 设备 Loading / Cancel / Success / Error / Retry、Home 入口与离页清理 | 通过 |
| 建议完整显示、确认／取消、刷新读取、详情、重复演示和去重 | 通过 |
| 存储被禁用、容量不足、损坏内容 | 通过；不会错误报告成功或覆盖损坏记录 |
| 语音语言选择、异步声音列表、停止／无叠加、结束／错误／超时、切页／弹窗／pagehide 清理、不支持降级 | 通过；主要使用可控 Speech API 模拟对象验证生命周期 |
| 键盘主流程、焦点可见、弹窗 Tab / Shift+Tab / Esc 和焦点恢复 | 通过；CDP 平台无障碍树确认模态背景排除，未使用读屏软件实际收听 |
| 320 / 360 / 390 / 412 / 480 / 1024 px，六页各测；320 / 390 px 下 200% 根字号，六页各测 | 每个浏览器 48 个布局组合，无检测到的横向页面溢出、文本框溢出或小于 44 px 的独立按钮／链接／选择框；200% 根字号不是浏览器真实缩放 |
| 320 px 触控模拟、844 × 390 横屏、放大弹窗、按钮名称及装饰图标隐藏 | 通过；不等同于手机真机 |
| 主要文字色组合 | 通过，5 组均 ≥ 4.5:1；有限色彩检查，不是全站 WCAG 认证 |
| 原生 Speech API 冒烟 | 两个浏览器均检测到本机 en-US 声音并收到 Playing 状态，Stop 可点击；没有录音或人工听音，不据此宣称真机发声与音色验收通过 |

浏览器环境最初受沙箱本机网络隔离影响，无法连接本地服务；将测试浏览器与开发服务放在可相互访问的本机环境后完成上述结果。Firefox 和 WebKit 运行文件未安装，未列为通过。自动化工具使用隔离的临时浏览器上下文，不改动用户日常浏览器数据。

机器证据：[Chrome report](../artifacts/stage-b/report.json)、[Edge report](../artifacts/stage-b/msedge/report.json)。补充的[状态区域检查](../artifacts/stage-b/live-region-report.json)在两个浏览器中验证空状态区域在第一条消息出现前已暴露，保存结果正常更新；避免先隐藏区域再同时显示消息导致读屏漏报。六页实际运行截图、320 px 放大截图和弹窗截图分别保存在各自 `screenshots/` 下，已做人工图像复查。

## 7. 尚需人工真机验收

本阶段没有声称通过 iOS Safari、Android Chrome、VoiceOver、TalkBack 或 NVDA 真机验收。以下必须人工检查：

- iPhone Safari + VoiceOver、Android Chrome + TalkBack：划读顺序、名称、标题、角色切换、动态提示次数，检查是否与用户主动朗读互相遮蔽。
- 真机模态弹窗：打开、阅读全部建议、浏览模式与表单模式、转子／快速导航、Cancel / Esc / 返回、焦点恢复和背景隔离。
- 原生英语发声：首次点击的用户激活、设备音量和静音、语言包、可用音色、异步声音列表、播放中停止、快速点击、切页／锁屏／回到前台、来电或音频中断。
- iOS 页面缩放、Android 字体大小及系统最大字号、浏览器 200%／400% 真正缩放、横屏、地址栏变化和安全区。自动化的 200% 根字号缩放不能替代这些测试。
- localStorage 在无痕／隐私模式、清理站点数据、受限容量下的实际持久性。
- 低视力与全盲用户完成查找、取消、审阅和保存的实际可理解性；对比度、触控准确率、阅读负担及长页面滚动。

## 8. 已知兼容性边界

- 当前直接依赖原生 dialog 的模态行为，需支持 `showModal()` 的现代浏览器（旧 Safari / 旧内嵌 WebView 需另作适配）；未引入 polyfill。当前的 Vite 构建不是旧浏览器兼容构建。
- Web Speech 的可用声音、发声时机、错误表现及是否使用网络因浏览器、系统语言包和用户设置而异。接口存在但没有英语声音或无法启动时，使用文字／系统读屏降级。
- localStorage 按站点来源隔离；隐私模式数据可能短期有效，浏览器阻止存储时保存会失败；已有损坏数据不会被静默覆盖。
- Firefox / WebKit 自动化执行文件本机未安装，没有这两个引擎的测试结果。桌面 Edge 与 Chrome 同为 Chromium，不代表 Safari 已被覆盖；触控及移动视口模拟也不等于真机验证。
- 本机预览是 HTTP 回环地址，仅供本地验收。未部署 HTTPS，不可将该回环地址当作手机链接或正式服务。

## 9. 未实现项及后续建议

- 不接入硬件、真实 AI 感知、定位、触觉、配对、实时状态、电量更新或真实重复成功检测；查找结果和三次成功事件均由模拟数据生成。设备搜索状态、建议演示进度和亲友请求操作仅为当前页面会话状态。
- 不接入账户、云端记忆、跨设备同步、授权、远程协助、视频、麦克风采集、呼叫、真实反馈提交、学习内容或设置编辑。占位入口均明确说明未接入。
- 记忆只演示一个确认保存的建议及三个只读示例；尚未增加个人记忆编辑、删除、分类或导入导出。
- 不实现 manifest、Service Worker、安装、离线缓存，不部署正式网站。
- 先由用户审核本阶段视觉与流程，再进行真机读屏和发声验收；任何硬件、部署、PWA 或更大视觉调整均待下一次明确授权。

## 10. 本地预览

本阶段服务运行于 **[http://127.0.0.1:5181/](http://127.0.0.1:5181/)**。原 5173 端口已被占用，因此用 5181 启动当前项目。关闭服务后可按 README 中的指定端口命令重启。

2026-11-04 预览修复：原临时开发进程退出，导致 `ERR_CONNECTION_REFUSED`。新增 `scripts/start-preview.ps1`，使用独立的隐藏后台进程启动预览并检查 HTTP 响应；已运行服务时直接复用。恢复后从新的 Chrome 进程验证首页 HTTP 200、欢迎页到设备页导航正常、页面运行异常为 0，见 `artifacts/dev-server/access-check.json`。重启命令与日志位置已补充到 README；电脑关闭后需重新启动本地服务。

本阶段交付后立即停止，等待用户审核，不自动进入后续阶段。
