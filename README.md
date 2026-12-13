# JacobWellRescueFriend
雅各布井营救好友

## 深潜调查 · 单人试玩

先运行 `npm install`，再用 `npm run expedition:play` 启动本机和局域网预览。浏览器打开 [本机试玩](http://localhost:60973/)，同一 Wi-Fi 的手机用终端打印的局域网地址。不同设备和地址各自存档，修改代码后重启预览。

点「进入营地」→「下潜」，拖动空白处或用 WASD 游动。跟随金色箭头取回 6 米岩芯，点「回岸」。两颗荧石可在加工台做一份备用气，剩下的矿卖掉。在装备铺花 40 金升级气瓶，再去「潜点」解锁回声长廊。四站全部完成后，仍可取蓝色样本游回岸边赚取复测奖金。

见[四站任务、装备价格与存档规则](design/expedition/README.md)。本版沿用三维溶洞，主角、营地和调查界面采用二维绘制，旧夜晚剧情不参与进度。

## 资源与发布

`npm run release:build` 生成独立纯代码小游戏候选（约 2.18 MiB），位置是 `node_modules/.cache/wechat-release/`。根目录保留制作素材。21 项资源的上传文件已备好，尚未完成云上传与实际下载验证，步骤见[资源发布说明](design/assets/README.md)。

## 连续世界操作

- BCD 在岸上、水面和水下均可充排气。充满后按住向下箭头排气再下潜，向上箭头充气。充气按用量扣气。
- 水下「回岸」保留当前地图、探索和固定绳网。牵引会解开，活鱼和救援对象需亲自拖回。
- 左下角「菜单」可暂停、快速回岸、保存并回主界面或重新生成当前潜点。桌面预览可按 Esc 开关。
- 「保存并回主界面」之后，主界面的「继续调查」原位恢复。同一张图上下岸不会重建。
- 换洞和重新生成都需要确认。保留金币、装备、已入库材料和已交岩芯，重置当前洞穴的探索、鱼与绳网。

## 微信开发者工具黑屏

2026-11-12 排查到一次模拟器及调试器同时黑屏：工具日志反复停在 `LoadApp: waiting for previous app to dispose`，普通重新编译无效。通过工具菜单“项目 → 重新打开此项目”恢复主界面和 WebGL 初始化，未清除用户存档。若再次遇到相同现象，先重新打开项目；这不是手机端性能或兼容性验收结论。

源码同时补上连续章节生命周期对 `window.addEventListener` 的检查，兼容存在 `window` 但没有 DOM 事件接口的小游戏运行环境。

## 本地回归

先安装依赖并生成着色器：`npm install`、`npm run shaders`。运行 `npm run world:preview` 生成真实手机版源码预览；在项目根目录用本地静态服务器监听 60972。预览地址为 `/node_modules/.cache/continuous-gameplay/game.html`。

- `npm run expedition:check` 验证四关采集、交货、成长、复测与存档。
- `npm run expedition:browser` 自带临时本机服务，验证真实触摸、键盘与换洞续档。
- `npm run typecheck`：类型检查。
- `npm run bcd:check`：真实岸水物理、BCD 气量与耗气、气泡、旧迷宫行为。
- `npm run bcd:browser`：隔离浏览器中真实触摸充排气、横竖屏和排空后下潜。
- `npm run world:navigation`：真实触摸回岸、暂停、保存续档、换图确认及小屏布局。
- `npm run native:check`：无 DOM 的小游戏接口模拟，检查首画布、WebGL 失败回退、菜单首帧与进入章节；不替代微信真机测试。
- `npm run world:regression`、`npm run world:browser`：岸水边界、休息、遇险回岸、主流程与存档。
- `npm run package:check`：构建纯代码候选并检查4MiB主包预算，官方大小以微信工具编译结果为准。
- `npm run assets:check`、`npm run assets:browser`：资源缓存/失败恢复/暂停保存与真实游戏图像回归。
- `npm run release:check`：纯代码候选与无DOM启动验证。

浏览器回归使用隔离用户目录，不操作日常预览页面或微信存档；报告和截图写入已忽略的 `node_modules/.cache/` 下各自的测试目录。
