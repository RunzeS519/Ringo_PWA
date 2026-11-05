# 阶段 B 第二轮定向优化验收记录

日期：2026-11-04。基于已有工程继续修改，未重建项目，未部署，未接硬件或远程服务。

## 1. 范围与九项修改

本轮已阅读 README、项目上下文、阶段 A/B/B+/首轮优化报告以及页面、路由、语音、设备和常用操作代码。视觉参考继续使用 `design-reference/02_Home.png` 和 `05_TrustedConnection.png`。Logo、品牌蓝 #01A6EB、原有字体、圆角、卡片、按钮及图标系统保留。

用户要求中存在“保留双语”与末尾“去除 English、纯简体中文”的冲突，按末尾明确要求实施纯简体中文：不再显示语言选择页，`/language` 兼容跳转欢迎页，所有界面、语音、可访问名称及 HTML lang 使用中文。旧语言偏好数据不删除。

| 要求 | 实现与操作方法 |
|---|---|
| 1 协助精简 | 删除介绍小字和麦克风按钮；沿用原摄像头卡片，最小高度由 310px 调至 390px。亲友／志愿者有选中背景、边框和勾选图标，`aria-pressed` 同步，通知为“已选择亲友协助／志愿者协助”。选亲友后沿原路径进入杰米页面。 |
| 2 设备查找 | 查找 → 正在查找 → 约 1.6 秒后找到 Ringo0374。期间主按钮为取消，结束后为重新查找。无结果下拉框、不可用说明或复杂详情。取消后不会被迟到结果覆盖。 |
| 3 底部导航 | 用户端改为首页／设备／记忆，第三项直达 `/memories` 并正确高亮。协助仍可从首页进入。删除设备页常用操作入口；反馈按钮最小高度 72px。保持原导航样式、间距和安全区规则；修正旧自动列规则在 320px 将第三项换行的问题，明确为三列。 |
| 4 首页状态 | 全局设备状态驱动首页与设备页；找到后首页圆环中央 85%，无电量说明小字。圆环宽高一致（通常 280×280px，窄屏随宽度收缩）。通知恢复为页面顶部原有胶囊样式。 |
| 5 Welcome | 删除语音及读屏解释小字，保留 Logo、标题、角色选择、继续和语音控制。 |
| 6 杰米 | 找到了旧设计截图与现有 relationship-card、avatar、authorization、call-button 样式，复用恢复杰米卡片和设备授权区域。点击呼叫展示约 1.2 秒本地连接状态，按钮及语音同步，无真实呼叫。 |
| 7 iOS 无障碍 | 修复状态通知依赖网站语音开关、弹窗触发点捕获、开发模式讲解中止、隐藏标题焦点等问题；完成静态与浏览器检查。iPhone VoiceOver 仍待真机验收，详见后文。 |
| 8 记忆精简 | 保留记忆主标题、我的常用操作、任务模板、任务名称、图标、增删和了解按钮。移除说明段落及整个引导偏好模块。卡片只收紧内边距、卡片间距和操作区间距。 |
| 9 了解操作 | 复用原生 dialog，保留名称、讲解／停止、开始练习和关闭。点击了解触发简短中文讲解；关闭或 Escape 停止对应讲解并返回原按钮。练习为三个简短本地引导步骤，结束明确未启动设备或检测实际操作。 |

未顺便改动其他页面架构或加入大型说明卡片。亲友端保留原有首页／请求／设置导航结构。

## 2. 状态、数据与语音机制

`DeviceSearchController` 位于应用 Provider 中，不随页面卸载。通信适配器与 UI 分离；本轮默认 `presetDeviceService`，未来可注入真实适配器。`AbortSignal` 和递增请求版本共同防止取消后的旧响应生效。连接状态、产品名和电量只有一份；已连接后再次搜索或取消不会抹掉原连接。跨页面搜索结果仍会进入全局通知。

设备预设存储键：`ringo.presentation.device.v1`，字段为 `version:1, source:'preset', name:'Ringo0374', connected:true, battery:85`。读取时校验；存储失败时本次连接仍可见，并通知刷新后可能需要重新查找。不会将它标记为真实硬件数据。

常用操作继续使用 `ringo.activities.v1`：`version`、任务 `id/source/addedAt`、旧 `promptStyle`。删除偏好模块不删除已保存的偏好字段。旧 `ringo.demo.memories.v1` 按模板 ID 迁移读取，原记录保留；旧文本、固定角度或坐标不用于当前引导。用户添加／移除后才写新模型。损坏数据不覆盖，写入失败不声称保存成功。

现有全局语音调度器继续管理 Web Speech：页面提示优先级 10、操作过程 20、主动讲解 25、关键结果 30；同一时间只播放一个 utterance，结果优先。同任务的新状态淘汰过期提示，路由切换保留结果。异步语音列表、异常、后台停止、开始超时和主动重试机制保留；不通过隐藏点击或循环重试绕过浏览器限制。

持续语音默认关闭，偏好存于 `ringo.voice-guidance.v1`。刷新保留偏好，但必须主动启用本次播放。中文语音优先 zh-CN，缺少中文语音时给出提示，不使用英文声线冒充成功。“了解操作”是明确的单次播放请求，即使持续引导关闭仍可使用，不把持续引导偏好改成开启。讲解统一在 `activity-session` 范围内替换／停止，关闭弹窗会清理该讲解。系统读屏优先模式关闭网站持续语音，系统读屏通知仍可用。

主要新增文案：正在查找 Ringo 设备；已找到设备，Ringo0374；已选择亲友协助／志愿者协助；停止讲解；开始练习；本地引导结束，未启动设备或检测实际操作。五种任务都有独立的短讲解，统一在 `src/i18n/zh-CN.ts` 管理。

## 3. VoiceOver 排查和修复记录

未发现把主要操作写成可点击 div、全屏双击／触摸拦截、正数 tabindex、隐藏可操作按钮或常驻遮罩阻塞主页面。图标使用 `aria-hidden`，主操作使用原生 button、link、radio。`preventDefault` 仅用于表单路由处理、弹窗 Escape 和 Tab 边界，不拦截系统触摸手势。没有检测 VoiceOver／TalkBack 是否启用的逻辑。

以下是代码中确认的风险与修复，不是对此前真机故障单一根因的断言：

- 旧全局通知曾在网站语音开启时关闭 live region，可能让依赖读屏的用户漏掉状态。本轮使用永久挂载的 polite `role=status`，不依赖网站语音。可见反馈正文不另设重复 live region。模态中提供对话框内可访问的状态区域，背景由原生 dialog 隔离。
- iOS 点击按钮未必更新 `document.activeElement`；旧弹窗仅依赖它记录触发位置。本轮显式传入 `event.currentTarget`，关闭返回实际按钮，仍支持 Escape／关闭退出；Tab 不逃出对话框。
- React StrictMode 的挂载清理曾取消刚请求的单次讲解。本轮移除弹窗通用清理中的全局语音取消，改由任务关闭处理停止讲解；还防止模拟卸载时错误把焦点拉回背景按钮。
- 首页隐藏标题不再作为裁切的焦点目标，进入首页聚焦有名称的 main；其他页聚焦主标题，更新 document.title。关闭提示后也明确把焦点交回页面。
- 扫描发现连接勾选 span 上的 aria-label 不适用于该语义；改为装饰，连接及电量由外层具名区域表达。
- 纯中文后 HTML lang 固定 zh-CN，避免旧英文偏好导致中文界面按英文识别。

网站无法确认用户 iPhone 上“按钮没有声音”究竟来自系统 VoiceOver 设置、标准双击激活方式、音频路由或网页具体行为。必须用下一节步骤复验。静态语义和 Chromium AX 树正确不能代替 iOS 的辅助功能树测试。

## 4. 已执行检查与边界

执行命令：`npm run typecheck`、`npm run build`、`node scripts/verify-refinement.cjs`；Edge 额外设置 `RINGO_QA_BROWSER=msedge`。详细结果在下列机器报告，报告中的 passed 字段为最终判断依据：

- [Chrome 结果](../artifacts/refinement/chrome/results.json)
- [Edge 结果](../artifacts/refinement/msedge/results.json)

每套包含 13 项场景：中文入口与六路由、设备查找取消重试和持久化、全局语音与跨路由结果、协助选中和杰米连接、记忆增删和旧数据、弹窗讲解与练习、读屏优先设置、语音失败降级、存储失败／损坏、设备适配器迟到响应／错误、axe 扫描、响应式布局、键盘流程。

最终结果：Chrome 和 Edge 均为 13/13 项通过、43 个布局组合通过、13 个 axe 状态扫描无 violations、页面运行错误 0。TypeScript 检查和生产构建通过。浏览器版本和人工复核项在机器报告中保留。axe-core 4.11.0 检查 WCAG 2/2.1 A/AA 及 2.2 AA 标签，覆盖六页和保存、选中、连接、讲解、练习、设置共 13 个状态。每个浏览器各有 1 项 `incomplete`：练习弹窗 `.practice-step` 的 color-contrast，保留供人工复核；零 violations 不代表完整 WCAG 合规。

布局检查每套 43 个组合：320／360／390／412／480px 六页（30），320／390px 六页 200% 字体（12），844×390 横屏协助（1）；另检查大字弹窗、页面溢出、按钮名称、44px 触控目标、单一主标题和语音按钮、圆环宽高。底部安全区沿用 `env(safe-area-inset-bottom)`，真实 iPhone 地址栏和横屏刘海区域待人工确认。浏览器模拟字体放大不等同于实际 Safari 捏合缩放。

原生 dialog 的背景链接在 Chrome/Edge 辅助功能树中不可访问；键盘焦点约束与返回通过浏览器验证。语音使用测试替身验证内容、zh-CN 声线选择、停止、顺序与错误，不验证扬声器实际发声。

| 验收层级 | 结论 |
|---|---|
| 静态代码、TS、构建 | 已执行通过 |
| Chrome／Edge 浏览器自动化、axe | 详见最终 results.json；属于桌面 Chromium 及手机尺寸模拟 |
| WebKit／Firefox | 本机无可执行浏览器，未测试 |
| 真实 iOS Safari | 未执行，待人工 |
| iPhone VoiceOver／安卓 TalkBack | 未执行，待人工；不宣称真机故障已完全解决 |

## 5. 截图位置

改动前：`artifacts/refinement/before/`，包含 welcome、home、device、support、trusted、memories 六张 PNG。

改动后：`artifacts/refinement/chrome/screenshots/` 和 `msedge/screenshots/`：

- 六页同名截图；`home-connected.png`、`device-connected.png` 展示联动。
- `support-selected.png`、`jamie-connected.png` 展示选择与复用的杰米卡片。
- `memories-saved.png`、`learn-pour-water.png`、`practice-end.png` 展示记忆和简化弹窗。
- `320-*.png` 为窄屏六页；`320-learn-large.png`、`390-learn-large.png` 为放大文字弹窗。

已查看首页连接、协助选中、320px 记忆和讲解弹窗截图。全页截图中模态遮罩仅覆盖当前视口属于浏览器截取方式，不能据此判断背景可操作；已另用 AX 树及 Tab 检查隔离。

## 6. iPhone 人工验收步骤

1. 电脑运行 Start-Ringo-Phone.cmd，将完整局域网地址在 Safari 打开；校园 Wi-Fi 隔离时需双方可互通的网络。保持电脑及服务运行，不在手机使用 127.0.0.1。
2. Safari 内先关闭网站语音（右上角按钮或语音设置→系统读屏优先）。在 iPhone 设置→辅助功能→VoiceOver 打开，也可让 Siri 开启 VoiceOver。确保系统音量、语音语言及音频输出正常。
3. 用单指左右轻扫逐项浏览，用双击激活当前项；单击仅选中时没有业务操作是标准读屏行为。检查标题、角色、继续、底部导航名称与记忆选中状态。
4. 设备页双击查找，检查“正在查找”和取消按钮；取消后重试，等待 Ringo0374，回首页检查读出连接和 85%，刷新确认保留。
5. 首页进入协助，检查两个按钮可发现且能读出选中；进入杰米页面，呼叫后状态同步，返回协助焦点可继续浏览。
6. 记忆页添加倒水、刷新、移除；了解操作弹窗打开后检查标题、讲解、停止、开始练习、关闭，焦点不能滑到背景；关闭返回原按钮。练习只读出本地步骤，不应声称已完成真实任务。
7. 关闭 VoiceOver后单独启用网站语音，验证实际中文发声、Home→Device→Home→Support 连续引导、无叠加、停止和错误提示。再同时开启两者检查音频竞争；讲解是用户主动播放，可能与读屏同时发声，可用停止讲解并继续读屏。这种实际音频仲裁尚未真机验证。
8. 测试 Safari 文字放大、捏合缩放、横屏、地址栏展开收起、底部安全区、后台返回及无中文语音资源时的反馈。记录 iOS 版本、机型、浏览器、网站语音是否开启及具体故障操作。

退出 VoiceOver 可让 Siri 关闭，或在系统设置按标准选中后双击操作；若配置了辅助功能快捷键，也可连按侧边按钮三次。

## 7. 修改文件

修改：`src/App.tsx`、`src/pages/Pages.tsx`、`src/components/UI.tsx`、`src/hooks/useSpeech.tsx`、`src/hooks/useDeviceFinder.tsx`、`src/services/deviceFinder.ts`、`src/i18n/index.tsx`、`src/i18n/zh-CN.ts`、`src/styles.css`、`index.html`、`package.json`、`README.md`、`docs/RINGO_CONTEXT.md`。

新增：`src/components/VoiceSettings.tsx`、`src/state/Assistance.tsx`、`scripts/verify-refinement.cjs`、本报告及 `artifacts/refinement/` 截图／结果／axe 工具和来源完整性记录。

删除：`src/components/Language.tsx`、`src/i18n/en-US.ts`。历史验收文档与原始数据、任务模型及模板保留；未新增运行依赖或改动锁文件。

## 8. 未实现与停止范围

真实硬件发现／连接／电量、真实定位、真实练习检测、摄像头共享、远程音视频、志愿者分配和反馈后端均未接入。杰米和设备成功状态为本轮明确授权的预设产品展示，不代表这些能力完成。设备适配器保留未来接入位置；本轮不接入、不部署、不实现 PWA 安装。完成后停止，等待审核。
