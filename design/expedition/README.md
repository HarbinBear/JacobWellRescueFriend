# 雅各布井 · 深潜调查

2026-12-13 · 连续世界单人试玩。当前主线是完成四份洞穴调查，第三站和第四站需要管理耗气。营救和捕鱼仍能玩，旧夜晚与家中对话不参与解锁。

## 第一趟怎么玩

1. 在主界面选「进入营地」，点右上角「下潜」直达井口。也能从竹椅旁往右步行下水。拖动空白处游泳，桌面可用 WASD。先向右下方游，再沿金色箭头找 6 米岩芯。
2. 靠近矿物自动收取。矿袋装满后，金砂可替换多余的荧石，已有的两颗荧石会留给配方。岩芯单独封存，满袋也能拿。
3. 点左下「回岸」。首站的 40 金奖励刚好够把气瓶从 120 升到 180。如果这趟带回 2 颗荧石和 1 份金砂，先制作一份备用气，再卖金砂，升级后还能带着 32 金出发。
4. 进「潜点」选择回声长廊，确认换洞，在新营地点「下潜」。同一站能分趟交付岩芯。完成任意一站后再潜，最深处会出现蓝色复测样本。按蓝色箭头游回浅滩才有复测奖金，右侧 ↑ 和 ↓ 可调节游戏中的浮力背心。

## 调查与成长

每站使用独立的种子和同一套三维洞穴。箭头按角色可走的路径逐段引导，采集会检查岩壁阻挡。初次调查奖金每站只发一次，后续复测可重复领奖。除第一站外还须完成上一站。

| 潜点 | 岩芯深度 | 新的装备条件 | 玩法变化 | 首次 / 每次复测 |
| --- | --- | --- | --- | --- |
| 林泉井口 | 6 m | 无 | 入水、收集和交付 | 40 / 20 金 |
| 回声长廊 | 7、14 m | 气瓶 1 级 | 两处岩芯可分批送回 | 80 / 40 金 |
| 冷泉断层 | 12、23 m | 矿袋 1 级 | 超过 10 米后冷泉每秒多耗 2.3 气 | 140 / 70 金 |
| 黑潮深井 | 13、29、48 m | 气瓶 2 级 | 10 米起每 12 秒有 3 秒涌潮，红灯时主动游动每秒多耗 9 气 | 240 / 120 金 |

| 装备 | 初始 → 1 级 → 2 级 → 3 级 | 每次升级费用 |
| --- | --- | --- |
| 气瓶容量 | 120 → 180 → 260 → 360 | 40 / 110 / 220 金 |
| 矿袋格数 | 3 → 5 → 8 → 12 | 35 / 90 / 165 金 |
| 自动采集半径（世界坐标） | 62 → 84 → 108 → 136 | 30 / 75 / 150 金 |

- 荧石每颗 12 金，金砂每份 32 金。加工台的「卖出」一次出售仓库中的所有矿物。有补给需求时先用两颗荧石做一份备用气，最多带两份，气量降到 20% 时自动消耗一份补 60。
- 将绑在腰绳上的活鱼牵回浅滩，站稳后在营地逐条交鱼。五类鱼的价格为 30、45、65、85、110 金。快速回岸会松开牵引，鱼留在原处。
- 快速回岸能交矿和岩芯。亲自游回还可交复测样本和活鱼。遇险会失去这趟未交的货物，已经入库的材料、装备、金币与岩芯进度都保留。离开当前洞穴或重新生成时会重置当地的鱼、绳网和探索轨迹。
- 新进度随连续世界一起保存。过往连续世界存档沿用原地图和位置，从首站调查开始。主界面的「重新开始」要二次确认，会清除连续世界的主档和备份。旧撤离经济与夜晚剧情存档独立。

## 本机和局域网

安装依赖后运行 `npm run expedition:play`，在同一可信网络内用手机访问终端打印的地址。默认端口 60973。设置 `HOST=127.0.0.1` 可限本机，端口冲突可设置 `PORT=60974`。改代码后重启命令。服务只提供当次构建的网页、运行脚本和清单资源。存档跟随浏览器和访问地址，各设备独立。

- `npm run expedition:check` 用摇杆输入走四个潜点，覆盖分趟交付、缺氧、配方、装备、复测、换洞、存档损坏与拒写、五种鱼的收购和绳网恢复。
- `npm run expedition:browser` 启动本机临时服务和隔离的 Chrome，用触摸和键盘跑通首站、购买、换洞、旋屏续档。也可通过 `JWR_PREVIEW_URL` 指定已启动的预览。截图在 `node_modules/.cache/expedition/`。
- [数值与解锁](../../src/world/continuous/Expedition.ts) · [路径与矿点](../../src/world/continuous/SurveyRoute.ts) · [鱼档报价](../../src/world/continuous/FishTrade.ts) · [运行与结算](../../src/world/continuous/Runtime.ts) · [营地界面](../../src/world/continuous/ExpeditionHUD.ts)

## 美术与声音

主角沿用二维骨架和附件位置，改画为三十多岁、短发宽肩的救援员。动作包括站立、行走、游泳、持灯和休息。营地界面、矿物、岩芯与水流提示用 Canvas 绘制。保留三维岩壁、实体鱼与绳网。八种事件提示音用 Web Audio 合成，见 [ExpeditionCues.ts](../../src/audio/ExpeditionCues.ts)。

[标题背景](../../images/shore/expedition.jpg) 使用内置 imagegen 从文字生成，转换为 JPEG 后加入资源清单，游戏中另绘文字与按钮。完整提示词如下。

```text
Horizontal widescreen 16:9 full bleed, no text. A striking cinematic painted background for the opening of an original atmospheric Chinese indie game about cave diving. We are just inside a vast submerged limestone cavern, looking diagonally up at a brilliant pale jade sunlit sinkhole on the upper RIGHT at x=70%, rays of light penetrating deep rich turquoise water. Framed by dark layers of scalloped eroded limestone overhangs and a few tapering stalactites and vines. Far away a small lone human cave diver in dark blue work clothes and fins silhouetted swimming diagonally down to the left with a tank, a delicate trail of bubbles and a thin amber guide rope in an elegant curve receding toward the right. Keep diver small (12% of frame) and on right at x=70%, y=47%, clearly separated from rocks, his little warm torch cutting into the void. A school of tiny silvery fish along the edge of the light. Deep ink-blue, petrol teal, celadon with just a glint of ochre. Gouache film background painting, subtle grain, sophisticated angular brushwork, tactile, enigmatic, contemplative, very legible large shapes and strong depth, dramatic chiaroscuro, no cartoon outline, no 3d graphics, no photorealism. The ENTIRE LEFT 42% is quiet extremely dark negative space in the shadow of a massive near-black cliff, subdued mineral texture only, where the game will overlay typography later. No writing, no letters, no graphics, no borders, no logos.
```
