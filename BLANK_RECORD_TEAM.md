# 空白唱片：两人分工（到 12 月 6 日）

**目标：** 玩家在酒馆里选 “A blank record”，上传任何一首歌，在浏览器里生成一关。交付时玩家要能看出三点：
1. 不同的歌，关卡明显不一样。
2. 主歌和副歌不一样；安静的地方平、激烈的地方密；同样的音乐回来，关卡也一样。
3. 每一下按键、每一次落地都对着一个听得见的声音。

**背景和细节：**
- `BLANK_RECORD_STATUS.md`：现状和历史。
- `BLANK_RECORD_STEP1_PLAN.md`：第 1 步的施工方案。

**现在的问题：** 用户试玩后说，生成的关卡全是“几级踏板 + 一堵墙”，和音乐没关系。原因是规则：每层固定只用一两种机关，而墙在三首歌里占到 63–79%。

## 甲：背景、地形、机关（游戏这边，`godot/`）

负责把生成的关卡“演”出来。不能改坏游戏原来的五关。

1. **地形按段落起伏（11/30–12/1）**
   - 乙会在 `level.json` 里写 `sections: [{id, t, end_t, tier, loud}]`：
     - `id` 是 S1、S2……
     - `tier`：0 空段，1 满段，2 高潮。
     - `loud` 是 0..1 的响度。
   - 游戏现在已经读 `data.sections`，`MECHANIC_SECTIONS`、`TERRACE_SECTIONS` 都按 id 找段落，多加字段不影响原来五关。
   - 做法：加一个调参项，比如 `SECTION_GROUND`（0 = 关），只在自定义关卡里打开。每段的地面基准高度跟 `loud` / `tier` 走：满段高，空段低，高潮最高。段落交界处做成坡，叠在现在的琴键高度（`level.gd` 的 `_build_keys()`）上面。
   - 不要用 `CONTOUR_SECTIONS`：它是“地面跟旋律音高”，而且要开梯田，梯田会自己多加下砸、弹簧这些按键。
2. **背景跟段落（12/1）**
   - 天空现在已经按 `sky`（低音进出）变冷暖，远景按 `far_loud` 跟着响度。
   - 再加：每段换一套背景色调，高潮更亮、更满。读同一份 `sections`。
3. **动作落在拍子上（12/2–12/3）**
   - 踏板的滞空改成 1 或 2 拍，起跳速度从速度反推。现在是固定的 `STEP_V`。
   - 滑翔、冲锋后追回节拍的时间，也改成按拍数算。
   - 只用在自定义关卡上。
   - `tools/autoplay_check.gd` 里加上落地时刻的记录，标准是 ≥ 90% 的落地离拍子 ≤ 25 ms。
4. **有空再接新机关：翻转 flip、下潜 plunge**
   - 照 `GLIDE_TRACK` / `SLAM_TRACK` 的写法，每种机关读自己的音轨 `g_flip` / `g_plunge`，调参项叫 `FLIP_TRACK` / `PLUNGE_TRACK`，在 `config/tuning.csv` 里写说明。
   - 告诉乙每种机关按下前后各要空多少秒，乙要填进 `analyzer/plan.js` 的 `room()`。
5. **网页版导出（12/4）**
   - 步骤见 `BLANK_RECORD_STATUS.md` 待办第 4 条：只换 `index.pck`，改 `midi-runner.html` 里的 `mainPack` 和 `fileSizes`，把 `index.html` 的 `?v=` 加一。
   - 有空再做网页的声音延迟校准（`AUDIO_OFFSET`）。

**验收：**
- 原来五关照样自动通关。
- 用 `node analyzer/test/regen.mjs` 生成的六首照样通关。

## 乙：音乐分析和关卡搭配（`analyzer/`）

负责“这首歌该放什么、放在哪”。代码是 `analyzer/` 里的 `analyze.js`、`plan.js`、`dsp.js`、`wav.js`；`worker.js` 是网页调用它们的入口。

1. **先写 `sections`（11/30）**
   - 第 1 步本来就要切段落，切好就写进 `level.json`，甲要用。
   - 字段见上面甲的第 1 条。
2. **第 1 步，改机关的选法（11/30–12/1）**
   - 按 `BLANK_RECORD_STEP1_PLAN.md` 全部做完：每段一套机关组合，墙只放在重音和加花上，安静段留平地，两层同时重音时做成组合，加上新的硬标准。
   - 地形先用方案第 5 条的应急做法（改写 4a 事件）。等甲的段落地形做好，关掉应急做法，留一个开关，别让两种同时生效。
3. **第 2 步，对拍修回 ≥ 90%（12/2–12/3）**
   - 现在 Bubblegum 是 83%。
   - 怀疑是旋律的按键放在了 16 分音符网格上，没放在起音的真实时间上。用 `analyzer/test/sync.mjs` 按机关分开看是哪种偏了。
4. **接甲做好的新机关**
   - 加进组合里，比如旋律往下走用下潜或翻转。
   - 在 `room()` 里填上每种机关前后要空的时间。

**验收（六首都要过，`regen.mjs` 最后会打出来）：**
- 全部通关。
- 任何一种机关 ≤ 35%。
- 相邻段落用的组合不一样。
- 同样的布局键，≥ 80% 的小节按键一样。
- 对拍 ≥ 90%（第 2 步做完以后）。

## 两个人之间的约定

- **接口只有两个文件：**
  - `level.json`：`tuning`、`sections`、`events`、`sky`、`far_loud`。
  - `level_midi.json`：每种机关一条音轨 `g_*`，一个音符 `[t, dur, midi, vel]` 就是一下按键。
  - 改字段名或改含义之前，先告诉对方。
- **新机关：** 甲定调参项名和音轨名，乙往音轨里写。
- **谁改完都要跑一遍：** `node analyzer/test/regen.mjs`，六首都要通关才算完。
- **同一台电脑一次只能跑一首自动通关：** 所有自定义关卡共用 `user://custom`。两个人各用自己的电脑就没有这个问题。
- **游戏工程不要直接在 `godot/` 里跑自动通关：** `regen.mjs` 会自己拷一份到 `analyzer/test/out/game`，在副本里跑（`out/` 已经加进 `.gitignore`）。
- **换行：** 仓库里的文件都是 CRLF。

## 日程

| 日期 | 甲 | 乙 |
|---|---|---|
| 11/30 | 读 `level.gd` 的地面和天空代码；先拿手写的 `sections` 试地形 | 输出 `sections`；开始第 1 步 |
| 12/1 | 地形按段落起伏；背景按段落变化 | 第 1 步做完，六首过标准 |
| 12/2–12/3 | 动作落在拍子上；有空接翻转 / 下潜 | 对拍 ≥ 90%；接新机关 |
| 12/4 | 导出网页版，找人从酒馆完整玩两首 | 修试玩中发现的问题 |
| 12/5 | 冻结：只修 bug，更新文档 | 同左 |
| 12/6 | 交 | |

## 测试怎么跑

需要 node、ffmpeg（放在 PATH 里）和 Godot 4.7.2 的 console 版。

```
set GODOT=<Godot_v4.7.2-stable_win64_console.exe 的路径>
（Bubblegum 用仓库根目录的 Bubblegum Boing.mp3，regen.mjs 会自动带上）
node analyzer/test/regen.mjs
node analyzer/test/sync.mjs <歌> analyzer/test/out/gen_<名字>
node analyzer/test/layout_diff.mjs analyzer/test/out/gen_<名字>
```

- `regen.mjs` 每首歌打一行 RESULT，最后打布局检查。
- `sync.mjs` 看对拍。
- `layout_diff.mjs` 看同一组的布局是计划时就不一样，还是游戏丢掉了。
- 只跑一首：`node analyzer/test/regen.mjs tuesday=godot/assets/music/levels/level1_intro_oga_tuesday_morning.ogg`
- 2026-11-29 用 Tuesday 跑过一遍：通关，同组布局一样 85%。
