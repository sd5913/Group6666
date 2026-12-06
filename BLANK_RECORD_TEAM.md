# 空白唱片：两人分工（到 12 月 6 日）

**目标：** 玩家在酒馆里选 “A blank record”，上传任何一首歌，在浏览器里生成一关。交付时玩家要能看出三点：
1. 不同的歌，关卡明显不一样。
2. 主歌和副歌不一样；安静的地方平、激烈的地方密；同样的音乐回来，关卡也一样。
3. 每一下按键、每一次落地都对着一个听得见的声音。

**背景和细节：**
- `BLANK_RECORD_STATUS.md`：现状和历史。
- `BLANK_RECORD_STEP1_PLAN.md`：第 1 步的施工方案。

**现在的问题：** 用户试玩后说，生成的关卡全是“几级踏板 + 一堵墙”，和音乐没关系。原因是规则：每层固定只用一两种机关，而墙在三首歌里占到 63–79%。

**最重要的一条：主线要一直跑得通，改了以后不能变差。**
- 主线：`node analyzer/test/regen.mjs` 跑六首歌，全部自动通关。
- 任何新东西，包括从队友补丁里拿过来的，都先放在一个默认关着的开关后面。
- 打开开关后，六首照样通关、文末“基准”一节里的数字一个都没变差，才把开关默认打开。做不到就保持关闭，并写下原因。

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
4. **接新机关：先接翻转 flip 和倒挂跑道上的撞墙 smash（12/2 起）**
   - 队友的 Custom record 补丁里这两种已经能跑，代码按下面“队友之前的补丁”一节拿过来，改成读音轨。
   - 照 `GLIDE_TRACK` / `SLAM_TRACK` 的写法：翻转读 `g_flip`（成对：翻上去、翻回来），撞墙读 `g_smash`；调参项叫 `FLIP_TRACK` / `SMASH_TRACK`，在 `config/tuning.csv` 里写说明。
   - 下潜 plunge 排在这两种之后。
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
   - 加一套组合 E，“倒挂段”：满段或高潮的一整段，开头在强底鼓上翻上去，结尾翻回来，中间在拍手的重音上放撞墙。玩家一眼就能看出换段了。
   - 在 `room()` 里填上每种机关前后要空的时间。
5. **有空再做：用 hear-score 换掉旋律层**
   - [hear-score](https://github.com/LiRenTech/hear-score) 是队友之前做的扒谱工具（Apache-2.0），在浏览器里跑 Spotify Basic Pitch。
   - 第 1、2 步都过了以后再做：关卡单调是规则的问题，不是扒谱精度的问题。
   - 接法：`analyze()` 多收一个可选参数 `opts.notes`，格式 `[{t, dur, midi, vel}]`，时间以秒计。
     - 有它时，旋律层用它：同一时刻只取最高的音，并限在主旋律的音域里。
     - 没有它时，照旧用现在自己的音高跟踪。
   - 先在 node 测试里试：把 hear-score 导出的 MIDI 转成 JSON 喂进去，比较 `layout.mjs` 和 `sync.mjs` 的数字。变好了再接进网页。
   - 局限：Basic Pitch 对整首混音（有鼓、有人声）会出错音和八度错，它的 README 自己也这么写。
   - 它的扒鼓页（HPSS 加频带起音）和我们现在的做法差不多，不用换。
   - 网页的代价：TensorFlow.js、模型和 WASM 要随网站一起打包，分析时间也会变长。做成酒馆里可选的“精细分析”。

**验收（六首都要过，`regen.mjs` 最后会打出来）：**
- 全部通关。
- 任何一种机关 ≤ 35%。
- 相邻段落用的组合不一样。
- 同样的布局键，≥ 80% 的小节按键一样。
- 对拍 ≥ 90%（第 2 步做完以后）。

## 队友之前的 Custom record 补丁怎么用

原包和拆出来的文件都在 `reference/custom-record-patch/`。那里的 README 写了每个文件用不用、甲和乙各拿什么、怎么单独跑起他的原版。

`Slime-Pub-GitHub-Feature-Patch.zip` 是另一条“歌 → 关卡”的路。它基于 GitHub main 的旧提交 0e16175，现在的仓库里没有合进去。
- **找鼓：** 网页里用 hear-score 的扒鼓功能找底鼓和军鼓：先把鼓声和别的声音分开，再按频段找起音。
- **搭关卡：** 在 Godot 里现场搭（`custom_record.gd`、`level_custom.tscn`）。歌最长 60 秒，只有 1 条命。
- **机关：** 固定是 flip、glide、drums、walls、jaws、smash。
  - 在强底鼓上成对翻转：翻上倒挂跑道，再翻回来，大约每 16–20 秒一对。
  - 持续响的段落用滑翔。
  - 两个机关之间空出 1.5 秒以上就补一下：地面上补合拢柱子，倒挂跑道上补撞墙。
- **弹起更柔：** `bar_height` 1.2、`pump_height` 0.3。

**不整包合入，原因：**
- 它改了 `index.html`、`midi-runner.html`、`tavern-ui.js`、`tavern.css`，还带着旧 `index.pck` 的二进制增量，和现在空白唱片的接法冲突。酒馆里出现两个“上传歌曲”的入口，玩家也会糊涂。
- 它按秒数隔开机关，没有拍子和小节，做不到“同样的音乐，同样的关卡”。

**要拿过来的：**
- 甲：
  - 翻转，以及倒挂跑道上的撞墙：`flip.gd`、`smash.gd`、`jaws.gd` 里 `custom_record` 分支的改动。改成读 `g_flip` / `g_smash` 音轨。
  - `custom_record` 这个判断换成“这是生成的关卡”，也就是 `level.json` 里的 `custom: true`。
  - 更柔的弹起设置，可以在生成的关卡上试试。
- 乙：
  - 倒挂段的思路，见乙的第 4 条。
  - `vendor/hear-score/drums.js` 可以在 node 测试里和我们自己的底鼓、拍手检测比一比，哪个准用哪个。

## 改背景、改游戏为什么会冲突、打不开（甲先读）

查队友的 Custom record 补丁时找到三个原因。

1. **换行把整个文件都改了。**
   - 补丁里的 `midi-runner.html`、`tavern.css`、`index.html`，每一行都是“删掉 LF 结尾的一行，加上 CRLF 结尾的一行”，分别是 233/233、237/242、57/66 行。内容几乎没变，但 git 认为整个文件都改了，所以别人对这些文件的任何改动都会冲突。
   - **修法：统一换行。**
     1. 在仓库根目录加一个 `.gitattributes`，内容如下。
     2. 一个人执行一次 `git add --renormalize .` 并提交。
     3. 其他人先提交手上的改动，再拉取。

     这之后，不管谁的编辑器用什么换行，都不会再因为换行冲突。
   ```
   * text=auto
   *.pck binary
   *.wasm binary
   *.png binary
   *.mp3 binary
   *.ogg binary
   ```
2. **`index.pck` 是二进制文件，没法合并。**
   - 补丁里带的是对旧 `index.pck`（blob `49fa277`）的二进制增量。现在仓库里的 `index.pck` 已经换成空白唱片导出的那一版，所以整个补丁 `git apply` 都打不上。
   - 两个人各自导出 `index.pck` 也一定冲突，选哪一份都会丢掉另一个人的改动。
   - **修法：**
     - 平时谁都不提交 `index.pck`，只提交 `godot/` 里的源码。
     - 只由甲在 12/4 用合好的源码导出一次，步骤见 `BLANK_RECORD_STATUS.md` 待办第 4 条。导出后同时改 `midi-runner.html` 里的 `mainPack`（`?v=` 加一）和 `fileSizes`。
     - 导出一定要用 Godot 4.7.2 和仓库里的 Web 预设，否则和 `index.wasm` 对不上，网页打不开。
3. **只拿了补丁的一部分。**
   - 补丁里的 `level.gd` 和 `autoplay_check.gd` 一开头就 `preload("res://scripts/core/custom_record.gd")`。如果只拷了 `level.gd` 的改动，没拷这个新文件和它的 `.uid`，`level.gd` 就会解析失败，所有关卡都打不开。
   - **修法：** 照 `reference/custom-record-patch/README.md` 一块一块地拿。每拿一块，先在编辑器里按 F5 跑一关，再跑一遍 `regen.mjs`。

4. **两边有一个同名文件：`godot/scenes/level_custom.tscn`。**
   - 现在仓库里的这个文件是空白唱片用的：`level_path = "custom"`。补丁里把它当新文件又建了一个：节点叫 `CustomRecord`，`level_path` 指向 `res://data/levels/level_custom.json`，加了 `custom_record = true`。
   - 结果是补丁打不上（文件已经存在）。如果硬拷过去，空白唱片的场景就被换掉了，它要找的 `level_custom.json` 并不存在，所以打不开。
   - **修法：** 他的场景要改个名字，比如 `level_custom_record.tscn`，或者干脆不用，照 `reference/custom-record-patch/README.md` 只拿机关部分。

**改背景时：**
- 只动 `godot/` 里的背景代码和素材，不动 `index.html`、`midi-runner.html`、`tavern.css`、`index.pck`。
- 在编辑器里按 F5，或者用 `regen.mjs` 看效果，不要用网页版看。
- 打不开时，先看 Godot 输出面板里的第一条红字（SCRIPT ERROR 或 Parse Error），它会写出是哪个文件的哪一行。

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

## 基准（2026-11-29，现在仓库里的 v2，用 `regen.mjs` 跑出来）

以后每次改完都和这张表比，任何一项都不能变差。机关占比和布局一样的标准，第 1 步做完之后才要求过线；在那之前只要求不比这张表差。

| 歌 | 自动通关 | 按键数 | 用得最多的机关 | 同组同档布局一样 |
|---|---|---|---|---|
| Bubblegum | 通关 | 96 | 踏板 46% | 100% |
| Tuesday | 通关 | 20 | 下砸 35% | 85% |
| Hypnotic | 通关 | 14 | 滑翔 57% | 96% |
| Aprils | 通关 | 24 | 墙 62% | 93% |
| Moon | 通关 | 18 | 墙 72% | 100% |
| Theme | 通关 | 24 | 墙 79% | 95% |

- 对拍（按键离起音 ≤ 25 ms）：Bubblegum 83%（11/28 量的），另外五首还没量过。用 `analyzer/test/sync.mjs` 量。
- 目标：用得最多的机关 ≤ 35%，布局一样 ≥ 80%，对拍 ≥ 90%。
