# Group6666

Slime Pub 的 Godot 项目源码在 [`godot/`](godot/)。仓库根目录的 `index.html` 是网页入口，`midi-runner.html` 加载同目录的 `index.js`、`index.wasm` 和 `index.pck`。首页使用程序生成的像素酒馆背景和实时绘制的淡蓝色酒保。序章和酒馆场景始终由 Godot 绘制，沿用现有对话和唱片选择流程。

进入酒馆并选择唱片后，镜头拉近到唱片机，唱臂抬起、移向唱片并落针，随后进入对应关卡。每关结束后返回酒馆，椅子上的史莱姆显示接下来要玩的关卡颜色；第 5 关结算后从第 1 关重新开始，椅子也恢复第 1 关的粉色。

无需通关即可预览某关结束后的酒馆：打开本地游戏网址，在 `index.html` 后加 `?previewAfterLevel=1`。数字为刚完成的关卡；`1` 会显示下一关的椅子颜色与酒馆动画。去掉参数即可恢复正常首页。

酒馆的绘制方式和关卡切换逻辑见 [`TAVERN_SCENE.md`](TAVERN_SCENE.md)。本地编辑时用 Godot 4.7.2 打开 `godot/project.godot`。

## 空白唱片：玩家自己的歌

现状、设计方向和待办（含试玩反馈和下一步）见 `BLANK_RECORD_STATUS.md`。分析器的源码和测试脚本不在这个仓库里，在 `Documents/MidiRunner_analyzer`；这里的 `analyzer/` 是它的拷贝。

唱片选择框里，下一关的唱片下面多了一张“A blank record”。点它选一首本地的歌（mp3 / wav / ogg 等），页面在浏览器里分析这首歌、生成关卡（`analyzer/`：`worker.js` 在后台线程里调 `analyze.js`），什么都不上传。分析完把关卡交给游戏，随后照常落针，进入这首歌的关卡。

- 网页和游戏之间的约定写在 `godot/scripts/custom_inbox.gd` 开头：页面把四个文件放进 `mrCustomLevel`，游戏写进内存里的 `/tmp/midi_runner_custom` 后回 `mr-level-ready`，页面再调 `openTavernRecords('custom')` 落针。
- 自己的歌不改变闯关进度：玩完或从暂停菜单回酒馆，椅子上还是原来的下一关。通关后 SPACE 回酒馆，R 再玩一遍。
- 歌留在这次打开的页面里：回到酒馆再点这张唱片直接开始；“Choose another song” 换一首。刷新页面就没了。
- 桌面版测试：`--custom=<文件夹>`（里面有 level.json、level_midi.json、level_rms.json、song.wav）会把那首歌放上唱片机，第一次落针就放它。无界面检查：`godot --headless --path godot --script tools/autoplay_check.gd -- --custom=<文件夹>`。
