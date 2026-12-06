# Slime Pub: Team Process and Progress Log

This is our shared record of how we planned, divided, tested and re-planned the work. We built it from our repository history ([commits](https://github.com/sd5913/Group6666/commits/main), [issues](https://github.com/sd5913/Group6666/issues), branches), the plan documents we keep in the repository, and our play-test notes.

- **Progress and plan notes:**
  - [BLANK_RECORD_STATUS.md](BLANK_RECORD_STATUS.md): status and to-do list for the custom-song feature.
  - [BLANK_RECORD_TEAM.md](BLANK_RECORD_TEAM.md): roles, interface contract, schedule and test baseline.
  - [BLANK_RECORD_STEP1_PLAN.md](BLANK_RECORD_STEP1_PLAN.md): the next step, with its acceptance gates.
- **Design notes:**
  - [process_en.md](process_en.md): how the music-to-level pipeline works.
  - [pixel_art_en.md](pixel_art_en.md): the pixel-art look.
  - [TAVERN_SCENE.md](TAVERN_SCENE.md): the tavern scene.

## 1. Team and ownership

| Member (GitHub) | Owned areas | Commits on `main` (and branches) |
|---|---|---|
| **Zhou Zhiyu** ([@AndyZhouA2222](https://github.com/AndyZhouA2222)) | **Level prototype:** the original Midi Runner game, in which levels are built from a song's MIDI and audio data: song-time clock, mechanics, five levels, tutorial, lives and checkpoints. **Design notes.** **The "A Blank Record" analyzer and its test harness.** **Team plan documents.** **Level 1 tuning:** coyote time for the closing pillars. | [30a1d1a](https://github.com/sd5913/Group6666/commit/30a1d1a) design notes · [5879d9a](https://github.com/sd5913/Group6666/commit/5879d9a) analyzer, tests, plans · [41e8e1f](https://github.com/sd5913/Group6666/commit/41e8e1f) team split and review of the Custom Record patch · [a23b6f7](https://github.com/sd5913/Group6666/commit/a23b6f7) merge · [c4a7589](https://github.com/sd5913/Group6666/commit/c4a7589) level 1 coyote time |
| **Dachuan Yu** ([@Ookawa-Yu](https://github.com/Ookawa-Yu)) | **Web build.** **Integrating the Godot game into the animated tavern flow.** **Cave environments, landing and backgrounds.** **Transitions and record art.** **Rhythm-driven obstacle chains for custom songs.** | [6337a00](https://github.com/sd5913/Group6666/commit/6337a00) web game · [896a1b9](https://github.com/sd5913/Group6666/commit/896a1b9) integration · [b1ed6d9](https://github.com/sd5913/Group6666/commit/b1ed6d9) caves · [0e16175](https://github.com/sd5913/Group6666/commit/0e16175) transitions · [2ac298d](https://github.com/sd5913/Group6666/commit/2ac298d) on branch `custom-record-combo-chains` |
| **Zhao Xichen / Kris** ([@Kr1xx-shaw](https://github.com/Kr1xx-shaw)) | **Repository setup.** **Tavern scene, Slime Pub cover and bartender.** **Tavern backup.** **Custom record previews.** **Controls:** pause menu, input sounds. **Mandatory closing-pillar rule.** **README.** | [a7e81df](https://github.com/sd5913/Group6666/commit/a7e81df) setup · [f8b7d49](https://github.com/sd5913/Group6666/commit/f8b7d49) on branch `tavern-backup-20261119` · [e57759e](https://github.com/sd5913/Group6666/commit/e57759e) cover and bartender · [96fd729](https://github.com/sd5913/Group6666/commit/96fd729) record previews · [022df8f](https://github.com/sd5913/Group6666/commit/022df8f) controls and pillars · [36b575a](https://github.com/sd5913/Group6666/commit/36b575a) README |

**How the work was split.** From 28 Nov we split the custom-song work between two owners: one for the game side (background, terrain, mechanics) and one for the music side (analysis and level matching). The two sides talk only through two files, `level.json` and `level_midi.json`, which has one note track per mechanic. We announce any change to either file's format first, and only one of us exports the binary `index.pck`. The full split and schedule are in [BLANK_RECORD_TEAM.md](BLANK_RECORD_TEAM.md).

## 2. Weekly progress

Zhou built the level prototype in a separate Godot project before we brought it into this repository, so that work shows up here as one web build on 16 Nov and as the design notes.

| Week | What happened | Evidence |
|---|---|---|
| **27 Oct – 2 Nov** | **Repository created.** **Music chosen:** four CC0 tracks whose initials spell T-H-A-T, each one training a section of the final song. **Level prototype started** (Zhou): everything runs on the song's clock; music events map to moves; mechanics are plug-ins. | [a7e81df](https://github.com/sd5913/Group6666/commit/a7e81df), [godot/assets/music/CANDIDATES.md](godot/assets/music/CANDIDATES.md) |
| **3 – 16 Nov** | **Prototype grown into five levels,** with a no-music tutorial before each training level, lives and checkpoints. **Prototype exported for the web** and added to the repository (Dachuan). | [6337a00](https://github.com/sd5913/Group6666/commit/6337a00) |
| **17 – 23 Nov** | **Tavern backup saved** on its own branch (Kris). **Design notes written** (Zhou). **Instructor feedback ([issue #1](https://github.com/sd5913/Group6666/issues/1)):** a first-time player could not find how to start from the README. | [f8b7d49](https://github.com/sd5913/Group6666/commit/f8b7d49), [30a1d1a](https://github.com/sd5913/Group6666/commit/30a1d1a) |
| **24 – 30 Nov** | **Game merged into the animated tavern;** caves, landing and backgrounds; cover and bartender; transitions and record art. **One of us shared a Custom Record prototype** as a patch (26 Nov). **"A Blank Record" analyzer,** regression tests and the two-person plan (Zhou, 28 Nov). **Play tests:** by us (28 Nov) and by an outside tester (29 Nov). **Custom record previews** (Kris). | [896a1b9](https://github.com/sd5913/Group6666/commit/896a1b9), [e57759e](https://github.com/sd5913/Group6666/commit/e57759e), [b1ed6d9](https://github.com/sd5913/Group6666/commit/b1ed6d9), [0e16175](https://github.com/sd5913/Group6666/commit/0e16175), [5879d9a](https://github.com/sd5913/Group6666/commit/5879d9a), [41e8e1f](https://github.com/sd5913/Group6666/commit/41e8e1f), [96fd729](https://github.com/sd5913/Group6666/commit/96fd729) |
| **1 – 6 Dec** | **Obstacle chains for custom songs** on a branch (Dachuan). **Keyboard pause menu and mandatory closing pillars** (Kris). **README expanded** to answer issue #1 (Kris). **Coyote time for the closing pillars** (Zhou). | [2ac298d](https://github.com/sd5913/Group6666/commit/2ac298d), [022df8f](https://github.com/sd5913/Group6666/commit/022df8f), [36b575a](https://github.com/sd5913/Group6666/commit/36b575a), [c4a7589](https://github.com/sd5913/Group6666/commit/c4a7589) |

## 3. Review and testing evidence

**Automated checks** (commands in the [README](README.md#run-a-headless-check)):
- `godot/tools/autoplay_check.gd` plays a level headless and prints `RESULT win` or `RESULT fail`. Its modes are on the beat, `--late`, `--dashonly` and `--noinput`.
- `analyzer/test/regen.mjs` generates six songs with the analyzer, autoplays each one, then checks the layouts:
  - every song must be cleared;
  - no mechanic may be more than 35% of a level;
  - bars of the same group must get the same layout in at least 80% of cases.
- `analyzer/test/sync.mjs` measures how far presses land from the song's real onsets.

**Baseline before the next analyzer step** (29 Nov, all six songs cleared):

| Song | Presses | Most used mechanic | Same layout in same group |
|---|---|---|---|
| Bubblegum | 96 | steps 46% | 100% |
| Tuesday | 20 | slam 35% | 85% |
| Hypnotic | 14 | glide 57% | 96% |
| Aprils | 24 | walls 62% | 93% |
| Moon | 18 | walls 72% | 100% |
| Theme | 24 | walls 79% | 95% |

**Code review:**
- We reviewed the Custom Record patch before merging it (see [reference/custom-record-patch/README.md](reference/custom-record-patch/README.md)).
- Our review found four reasons it conflicted with `main` or broke loading:
  1. line-ending-only rewrites of whole files;
  2. a binary `index.pck` delta against an old build;
  3. a partial copy that leaves `level.gd` preloading a missing script;
  4. a scene file with the same name as an existing one.
- So we did not merge it as a whole. We listed the usable parts (flip, ceiling smash, hear-score drum detection), each to go in behind a switch that is off by default.

**Human play tests:**

| Date | Tester | Feedback | What we did |
|---|---|---|---|
| 28 Nov | Us (Zhou) | Our generated levels felt like "a few steps and a wall" with no link to the music. Measured: walls are 63–79% of three songs' levels. | We wrote a plan to choose mechanics per section, with a 35% cap per mechanic ([plan](BLANK_RECORD_STEP1_PLAN.md)). |
| 29 Nov | Outside tester | Expected music before the level starts. Wanted a keyboard key for pause instead of the mouse. Asked whether the level was built from the music. Died several times in level 1 ("is level 1 already this challenging?"). Suggested sound on the 3-2-1 countdown. | **Pause:** Esc now opens a pause menu. **Countdown:** key presses play a short blip, also during the countdown. **Level 1:** we made it easier, see section 4. **Music before the start:** we have not done this yet. |
| early Dec | Instructor (Gio) | The closing pillars in level 1 never seem to hit the player, so there is little reason to press Shift. Then, after the next change, level 1 became too hard. | See section 4. |

## 4. Worked example: tuning level 1's closing pillars

Level 1 teaches the dash: a pair of pillars closes on the clap, and Shift dashes through them.

1. **Too hard for a new player (29 Nov tester).** We made the pillars harmless: missing one cost no life, so a player could clear the level without pressing anything.
2. **No threat (instructor).** Kris changed the pillars so they hold the player in the gap and crush the slime unless Shift is pressed within ±0.16 s of the clap (±0.08 s for accent pillars). That made 44 required presses, about one a second ([022df8f](https://github.com/sd5913/Group6666/commit/022df8f)).
3. **Too hard again.** In our test where Shift is pressed 0.25 s early, the slime is crushed at the very first pillar.
4. **Coyote time (Zhou, [c4a7589](https://github.com/sd5913/Group6666/commit/c4a7589)).**
   - Shift now counts up to 0.3 s before the pillar (`JAW_EARLY`). Early presses are judged GOOD. The early side never reaches back into the previous pillar's window, so one press can't be counted for two pillars.
   - The late side stays at the level's window.
   - Accent pillars in level 1 widen from ±0.08 s to ±0.12 s.
   - Both values are rows in `godot/config/tuning.csv`, so we can tune them without touching code.

| Test (headless autoplay, level 1) | Before | After |
|---|---|---|
| Shift 0.25 s early on every pillar | crushed at the first pillar | cleared, all 44 pillars |
| Shift 0.35 s early | crushed | crushed (the pillars still threaten) |
| Shift on the beat / late | cleared | cleared |
| Level 5 and a generated level (Tuesday) | cleared | cleared |

**What we learned:** how much a pillar threatens and how much timing it forgives are separate settings. Making a level easier by removing the threat took away the reason to play it. Keeping the threat and widening the timing kept both.

## 5. How the plan changed as we learned

- **Fixed levels → any song.** The five built-in levels use preprocessed music data. "A Blank Record" runs the analysis in the browser, so any song becomes a level.
- **Bar by bar → group by group.** Version 1 placed presses bar by bar, so repeated music did not repeat its level. Version 2 groups bars that sound alike and gives each group one layout, by a vote across its bars. The same music now gets the same level 85–100% of the time.
- **Better analysis → better rules first.** Play tests showed the levels were monotonous because of the rules (one or two mechanics per layer), not because the analysis was inaccurate. We decided to change the rules first. In-browser stem separation (Demucs) and AI charting models were set aside: they need large models or a server. Teammate-sourced hear-score drum detection stays an option, to be adopted only if it measures better.
- **Whole patches → parts behind switches.** After the Custom Record patch conflicted, we made a rule: anything new goes in behind a switch that is off by default. It is switched on only if all six test songs still clear and no baseline number gets worse.
- **Workflow.**
  - After binary `index.pck` conflicts, we agreed that only one of us exports the web build at a time.
  - After line-ending rewrites, we proposed normalising line endings with `.gitattributes`.
- **Still open:**
  - choosing mechanics per section;
  - press timing ≥ 90% within 25 ms (Bubblegum measured 83%);
  - web audio latency calibration;
  - music before a level starts (tester request).

## 6. Where the records are

- **Issues:** [github.com/sd5913/Group6666/issues](https://github.com/sd5913/Group6666/issues). The instructor's feedback is issue #1.
- **Progress and plans:** this file, and the three plan documents listed at the top.
- **Branches:**
  - `custom-record-combo-chains`: obstacle chains, not yet merged;
  - `tavern-backup-20261119`: the tavern backup.
- Our repository is public, so the instructor can open all of these without an account.
