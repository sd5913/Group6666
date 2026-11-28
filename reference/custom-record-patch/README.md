# 队友的 Custom record 补丁：拆开存档，以及能用的部分怎么拿

原包是 `custom-record-feature.patch` 和 `ORIGINAL_README.md`。它基于 GitHub main 的提交 `0e1617502c59e338628e81384dc745408a7dc1e7`，没有合进现在的仓库。下面的文件都是从这个补丁里拆出来的，只供参考，游戏和网页都不会读这个文件夹。

## 最重要：主线先跑通，拿任何东西过来都不能变差

主线就是空白唱片：`analyzer/` 生成关卡，游戏照音轨把机关搭出来。验收命令是 `node analyzer/test/regen.mjs`，六首歌都要自动通关。

拿任何东西过来都照这三步做：
1. **先放在开关后面，默认关。** 游戏这边加一个调参项，默认空或 0；分析器这边在 `PLAN` 里加一个值，默认关。
2. **打开开关，跑 `regen.mjs`。**
3. **六首都通关，并且 `BLANK_RECORD_TEAM.md` 的“基准”一节里的数字一个都没变差，才把开关默认打开。** 否则保持关闭，并在这份文档里记下为什么。

## 这里有什么，用不用

| 文件 | 是什么 | 用不用 |
|---|---|---|
| `new_files/vendor/hear-score/drums.js`、`audio.js`、`LICENSE`、`NOTICE` | hear-score 的扒鼓。`analyzeDrums(samples)` 的输入是 22050 Hz 单声道的 `Float32Array`，输出 `[{time, kind, strength}]`，`kind` 是 kick / snare / hihat。纯 JS，node 里也能跑。 | **乙：** 用它的结果和我们分析器里的底鼓、拍手比，哪个准用哪个。要用就把 LICENSE 和 NOTICE 一起带上（Apache-2.0）。 |
| `new_files/custom-record-planner.js` | 选点规则：强底鼓之间至少隔 1.5 秒，军鼓至少隔 2.4 秒；翻转成对（两下强底鼓相隔 2–4 秒，大约每 20 秒最多一对）；持续响的段落做成滑翔。 | **乙：** 只拿“翻转成对”的选法，用来定组合 E 的进出点。按秒数隔开机关的做法不要，它不看拍子。 |
| `new_files/custom-record-bands.js` | 12 个频段的响度，每 1/32 秒一个值。 | 不用：`level.json` 里已经有 `bands`。 |
| `new_files/custom-record.js`、`custom-record-worker.js` | 网页上传歌曲，在 worker 里跑上面两个文件。 | 不用：空白唱片已经有 `analyzer/worker.js`。 |
| `new_files/godot/…/custom_record.gd`、`level_custom.tscn` | 在游戏里现场搭关卡。歌最长 60 秒，只有 1 条命。 | 不用：我们用分析器生成的 `level.json` 和音轨。 |
| `game_diffs/…flip.gd.diff`、`…smash.gd.diff`、`…jaws.gd.diff` | 在 `custom_record` 分支里加的三种东西：翻转、倒挂跑道上的撞墙、地面上补的合拢柱子。 | **甲：主要拿这个。** 做法见下面。 |
| `game_diffs/…level.gd.diff` | 自定义关卡的设置：机关表；更柔的弹起（`bar_height` 1.2、`pump_height` 0.3）；1 条命；补空档（`_fill_custom_gaps`，两个机关之间空出 1.5 秒以上就补一下）。 | **甲：** 弹起设置可以放在开关后面试。补空档不要，它和“安静段留平地”正好相反。 |
| `game_diffs/…song.gd.diff` | 把 `load_tracks()` 拆成单独的函数。 | 可以拿，不影响别的。 |
| `game_diffs/…autoplay_check.gd.diff` | 让自动通关能跑他的方案（`--custom-plan` / `--custom-audio`）。 | 只在要跑他的原版时用。 |
| `game_diffs/…hud.gd.diff`、`…tavern_scene.gd.diff`、`…web_tavern_bridge.gd.diff`，`web_diffs/*` | 酒馆里的入口和标题。 | 不用：和空白唱片的入口冲突。 |
| `index.pck` 的二进制增量 | 网页游戏包的改动。 | 没有拆出来，只在原包里。 |

## 甲：把翻转和撞墙接成音轨

1. **翻转。** 看 `flip.gd.diff`：在 `custom_record` 分支里，翻转时刻来自 `data.flip_times`，并且整段倒挂跑道都占住（`busy_spans`），别的机关不会放进去。
   - 改成：`FLIP_TRACK` 不是空的时候，从这条音轨读翻转时刻，一对是一次翻上去和一次翻回来，同样占住整段。
2. **撞墙。** 看 `smash.gd.diff` 里的 `plan_custom_wall()`：它在倒挂跑道上放墙，先检查墙的宽度和翻回来之前的恢复时间够不够。
   - 改成：`SMASH_TRACK` 不是空的时候，在音轨的每个时刻调用它。放不下的跳过，并在自动通关的输出里打出来，让乙知道哪些被丢了。
3. **怎么判断是生成的关卡：** 用 `data.custom == true`，不要再加一个 `custom_record` 场景。
4. **把这几个数告诉乙，乙要填进 `plan.js` 的 `room()`：**
   - 一对翻转前后各要空多少秒。
   - 翻上去以后多久能放第一面撞墙。
   - 最后一面墙离翻回来至少要多久。
5. **原来五关：** `FLIP_TRACK` 和 `SMASH_TRACK` 默认是空的，不受影响。改之前、改之后都跑一遍 `regen.mjs` 和原来五关的自动通关。

## 乙：组合 E“倒挂段”（甲接好翻转和撞墙以后再做）

- **选哪段：** 满段或高潮里、至少 4 小节长的一段。一首歌最多 1–2 段。
- **进出点：** 照 `flipPairs` 的思路，但要对到拍子上：在这一段第一小节的强底鼓上翻上去，在最后一小节的强底鼓上翻回来。
- **段里放什么：** 拍手层的重音放撞墙，规则和施工方案第 2 条一样。别的层这一段不放，因为倒挂跑道上别的机关用不了。
- **同组同布局照旧：** 倒挂段也按组定。一个组第一次出现时用的是哪套组合，以后回来一直用这套。

## 想看他的原版跑起来

在仓库外面另开一个工作区，不要动 main：
```
git worktree add ../Group6666-custom 0e1617502c59e338628e81384dc745408a7dc1e7
cd ../Group6666-custom
git apply --check <这个文件夹>/custom-record-feature.patch
git apply <这个文件夹>/custom-record-feature.patch
```
然后起一个本地 HTTP 服务打开 `index.html`，在酒馆里点唱片机，选 **Custom record → Choose song → Play custom record**。这只用来和空白唱片对比效果，不合进 main。
