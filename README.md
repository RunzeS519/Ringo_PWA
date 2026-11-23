# Ringo Web · 简洁读屏界面

页面使用常规纵向布局，按阅读顺序排列按钮。标题、操作、状态和说明均可聚焦与激活，文字说明可重复听取。沿用 VoiceOver／TalkBack 的触摸探索与双击激活。返回按钮位于标题下方，回到上一页时，焦点直接回到对应入口。

## 本机预览

双击 `Start-Ringo.cmd`，打开 [本机预览](http://127.0.0.1:5181/)。新克隆先执行 `npm ci`。也可以运行 `npm run dev` 使用默认端口 5173。

同一 Wi-Fi 下可用 `Start-Ringo-Phone.cmd` 查看页面。手机使用普通局域网 HTTP 地址时，浏览器通常不开放麦克风和摄像头。录音请使用电脑本机预览，或在手机上使用受信任的 HTTPS 地址。[浏览器媒体权限说明](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)

## 四项任务

| 首页入口 | 操作 |
|---|---|
| 连接设备 | 查找、取消或重新查找演示设备，听取连接状态与电量。 |
| 请求协助 | 直接呼叫演示联系人或请求志愿者，省去选人中间页。可进入本机摄像头预览；离页或切后台会释放视频轨道。 |
| 日常练习 | 五个事项直接列出，选中即呈现并播报完整提示。再次激活同一按钮可重听，无需开始、下一步或完成确认。保留常用事项。 |
| 语音反馈 | 首页入口提示进入后开启麦克风录音。首次激活时请求麦克风权限，获得授权后开始录音，选择“结束录音”结束。直接打开反馈网址或刷新需要手动开始录音。 |

录音完成后，同一页提供回听、分享、保存和重录。支持文件分享时可打开系统面板，自行选择接收人。其他浏览器提供音频下载。取消分享仍可回听。录音留在当前网页会话，刷新或关闭前请保存。已有录音时，从首页再次进入会先打开回听。重录成功后才替换原声，重录失败时选择“回听上一段”即可播放。离开反馈页会停止录音或播放，切到后台也会停止。网页不转写语音，也不自行上传音频。

默认不播放网站语音，由系统读屏朗读按钮及状态。未使用系统读屏时，可在首页“语音设置”中主动启用 Ringo 语音。录音和回听时暂停网站播报；系统读屏的语音由操作系统控制。

设备查找、85% 电量和亲友呼叫属于本地演示。摄像头仅在本机预览，不请求麦克风。语音反馈只请求音频。常用事项、设备演示结果和模式偏好沿用原来的本地存储键，兼容已有数据。

## shadcn/ui 组件

已按[官方 Vite 接入方式](https://ui.shadcn.com/docs/installation/vite)配置 Tailwind CSS v4、`@/` 路径别名和 shadcn/ui（Radix Nova）。页面复用 `src/components/ui/button.tsx` 的基础 `Button`：

```tsx
import { Button } from '@/components/ui/button'

<Button type="button" className="min-h-12">确认</Button>
```

手机端返回按钮至少 48 px 高，其他按钮至少 56 px 高。组件样式集中在 `src/shadcn.css`，页面样式在 `src/styles.css`。原生控件的字体继承规则放在 `base` 层，让组件自己的 Tailwind 工具类生效。

后续按需添加组件：`npx shadcn@4.23.0 add dialog`。本次执行过官方 `eject`，已将共享样式内联并移除项目中的 CLI 依赖；CLI 后续的共享样式更新需单独审核同步。初始化生成的 Geist 字体依赖已移除，沿用原有中文字体。

启动开发服务器后运行 `npm run verify:shadcn`，检查组件加载、样式、键盘操作、禁用状态、链接语义和 axe。该检查通过 Vite 加载源码；沿用下方的 Playwright 路径、浏览器与 URL 环境变量。

## 验证

启动预览后运行 `npm run typecheck`、`npm run build`、`npm run verify:ui`。自动化复用已有 Playwright、Chrome/Edge 和仓库内 axe。可通过 `RINGO_QA_MODULES` 指定 Playwright 目录，`RINGO_QA_BROWSER=msedge` 选择 Edge，`RINGO_QA_URL` 指定预览地址。

结果与实际页面截图保存在 `artifacts/simple-reader/<browser>/`。设备语音用替身验证调度；音频录制、回听和视频预览使用浏览器生成的媒体源。手机 VoiceOver/TalkBack、系统分享面板、实体麦克风回听和盲人用户任务测试仍需真机完成。此前的 [C1 验收记录](docs/STAGE_C1_REVIEW.md) 保留为历史。
