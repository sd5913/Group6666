# Slime Pub 自定义唱片功能补丁

此 ZIP 用于合入 [sd5913/Group6666](https://github.com/sd5913/Group6666) 的现有游戏。补丁基于 GitHub `main` 提交 `0e1617502c59e338628e81384dc745408a7dc1e7`。

包含自定义 MP3/WAV 导入、音频驱动的地图起伏、机关规划，以及每段至少 1.5 秒操作空档的补墙规则。地面可补上下合拢墙，倒挂跑道可补冲刺破墙。补丁含 Godot 源码、网页版接入代码及现有 `index.pck` 的二进制增量。

## 合入

在现有仓库根目录打开终端。从上述提交开始，把 ZIP 解压到任意位置，将命令中的路径替换为解压后的实际路径。

```sh
git switch -c feature/custom-record
git apply --check "/path/to/custom-record-feature.patch"
git apply "/path/to/custom-record-feature.patch"
git status --short
```

从本地 HTTP 预览或现有 GitHub Pages 预览点开酒馆唱片机，选择 **Custom record → Choose song → Play custom record**。空格开始，Shift 冲刺。补丁已经包含新版网页资源增量，可沿用原项目的网页发布流程。
