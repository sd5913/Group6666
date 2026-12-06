# Slime Pub

**A pixel-art rhythm platformer where the song becomes the level.**

[**Play in your browser**](https://sd5913.github.io/Group6666/) · Made by **Group 6666** · Built with **Godot 4.7**

Walk into a record-filled tavern and follow a young slime looking for a friend. Pick a record, watch the needle drop, and run through a cave shaped by the music. Bass hits can become slam pads, short claps can become closing pillars, and sustained notes can become sections you ride by holding a key.

## How to play

1. Click **Enter the tavern**. Follow the dialogue or skip the intro.
2. Choose a record. The camera moves to the turntable and the needle drops before the level loads.
3. Read the controls shown for that level and press **Space** to start.
4. Follow the music and the prompts. For closing pillars, press **Shift** on the beat to get through. Missing that cue costs one life.
5. After a clear, press **Space** to return to the tavern and pick up the next record, or **R** to replay.

A desktop browser with a keyboard and sound on is recommended. The slime runs forward automatically; your job is to time jumps, dashes, and other moves.

| Key | Action |
| --- | --- |
| **Space** | Start the level or jump. Hold and release it when prompted to ride a sustained note. |
| **Shift** | Dash through walls, closing pillars, or across gaps where prompted. |
| **S** | Slam onto a pad or slide under a barrier, depending on the cue. |
| **Esc** | Pause or resume. The pause menu also lets you return to the tavern. |
| **R** | Restart or replay the level. |

## Five records, one set of rhythm rules

The first four stages use different songs to teach patterns that return in the fifth. Instead of memorizing a single chart, you learn to recognize cues you can use in a new song. The final stage, **Theme**, brings those patterns together and changes mechanics as the music moves between sections.

The tavern is the hub between levels. After each clear, the slime on the chair changes colour to match the next stage. After the fifth stage, the record sequence loops back to the first.

## A Blank Record: play your own music

1. Open the record picker in the web version and select **A blank record**.
2. Choose a local audio file of at least **20 seconds**. MP3, WAV, and OGG are examples; decoding depends on your browser.
3. Once it's ready, open **Level Preview** to inspect the chart, or select **Start game** to drop the needle and play.
4. Back in the tavern, replay the same song or select **Choose another song** to make a new level.

The preview shows a side view of the course and a timeline you can scrub. Select an obstacle to see where it sits in the chart. The preview is a guide: Godot checks clearance again when it builds the playable level.

Audio is analysed locally in the browser and is not uploaded. The selected song lasts for the current page session and is cleared when you refresh. Playing a custom record does not advance or reset the built-in campaign.

## How music becomes a level

- **Audio analysis.** A JavaScript web worker estimates tempo and bar boundaries, detects note onsets, and looks for rhythmic and melodic features such as kick hits, claps, bass, and lead notes.
- **Chart planning.** The planner uses those features to place obstacles in time. Low hits can become drum or slam pads, claps can become dash walls or closing pillars, and melodic notes can become steps or glide sections. It leaves space between actions that would otherwise overlap.
- **Level building.** Godot reads the chart and builds the terrain, obstacles, and visual cues. The player's horizontal position follows the song clock, so a speed change can spread the obstacles farther apart without moving them to a different beat.
- **Visuals.** The cave floor borrows its shape from a piano roll and an audio spectrum display. Notes and terrain give the player something to read ahead of the next input, while the pixel-art tavern gives each run a place to start and end.

The five built-in stages use preprocessed music data. **A Blank Record** runs the analysis in the browser instead and hands the audio, chart, and loudness data to Godot.

## Run locally

### Play the prebuilt web version

From a terminal with Python 3:

```bash
git clone https://github.com/sd5913/Group6666.git
cd Group6666
python -m http.server 8000
```

Open [http://localhost:8000/](http://localhost:8000/) and keep the terminal running. Use `python3` instead of `python` if that's how Python is installed. Serve the repository over HTTP rather than opening `index.html` as a local file.

To preview the tavern after a clear, append `?previewAfterLevel=1` to the game URL. The number is the level just completed.

### Open the editable game

Import [`godot/project.godot`](godot/project.godot) in **Godot 4.7.2** and press **F5**. This opens the tavern scene. Use the browser version to test the complete local audio picker, analysis, and chart preview flow.

### Run a headless check

From the repository root, with the Godot executable on your path:

```bash
godot --headless --path godot --script tools/autoplay_check.gd -- --level=1
```

For generated songs, install **Node.js** and **FFmpeg**, set `GODOT` to the full path to your Godot executable, then run:

```bash
node analyzer/test/regen.mjs
```

Look for each song's `RESULT` in the output. The regression script can finish even when a song fails, and it does not run `sync.mjs` for cue timing. See the [custom record test instructions](BLANK_RECORD_TEAM.md) and [Godot test tools](godot/tools/README.md) for separate checks.

## Repository guide

| Path | What's inside |
| --- | --- |
| [`index.html`](index.html), [`tavern-ui.js`](tavern-ui.js) | Browser entry point, record picker, and custom-song flow. |
| [`midi-runner.html`](midi-runner.html) | Loads the prebuilt Godot web game. |
| [`record-preview.js`](record-preview.js) | Interactive chart preview and obstacle labels. |
| [`analyzer/`](analyzer/) | Music analysis, chart planning, and regression scripts used by this build. |
| [`godot/`](godot/) | Game scenes, mechanics, audio, shaders, and in-game UI. |

**Team process:** [Progress log, ownership and testing](PROCESS.md)

**Design notes:** [Music-to-level pipeline](process_en.md) · [Pixel art](pixel_art_en.md) · [Tavern scene](TAVERN_SCENE.md) · [Custom record development](BLANK_RECORD_STATUS.md)

## Team process and progress

- **Board and progress notes:**
  - [**PROCESS.md**](PROCESS.md): weekly progress, who owns what, review and testing evidence, and how the plan changed.
  - [**Issues**](https://github.com/sd5913/Group6666/issues): feedback and tasks.
  - [Team plan](BLANK_RECORD_TEAM.md), [status and to-do](BLANK_RECORD_STATUS.md), [next-step plan](BLANK_RECORD_STEP1_PLAN.md).
- **Branches:**
  - `custom-record-combo-chains`: work in progress on obstacle chains for custom songs.
  - `tavern-backup-20261119`: a saved tavern version.
- **Access:** the repository and the [web build](https://sd5913.github.io/Group6666/) are public. No account is needed to read any of these records.

## Credits and AI use

**Code:**
- The game and the web pages are our own work, except for the items below.
- Built with [Godot Engine](https://godotengine.org) 4.7.2 (MIT licence). The web export files `index.js`, `index.wasm` and the audio worklets are Godot's.
- [`reference/custom-record-patch/`](reference/custom-record-patch/) keeps a copy of drum-detection code from [hear-score](https://github.com/LiRenTech/hear-score) (Apache-2.0), with its `LICENSE` and `NOTICE`. It is kept for reference and is not part of the build.

**Music:**
- The four training levels use excerpts of CC0 (public domain) tracks from OpenGameArt. We chose CC0 so we needed no permission, could edit freely, and would not run into Content ID claims. Attribution is not required, but we give it anyway:

  | Level | Track | Author | Licence |
  |---|---|---|---|
  | 1 | [Tuesday Morning](https://opengameart.org/content/tuesday-morning) | Pro Sensory | CC0 |
  | 2 | [Hypnotic Chill (Extended 4 minute mix)](https://opengameart.org/content/hypnotic-chill-extended-4-minute-mix) | The Cynic Project | CC0 |
  | 3 | [April's Finale v2 (loop) Electronic](https://opengameart.org/content/aprils-finale-v2-loop-electronic) | Pro Sensory | CC0 |
  | 4 | [The Moon Synth](https://opengameart.org/content/the-moon-synth) | Pro Sensory | CC0 |
- Level 5 uses "Theme #02", the theme track its organisers provided for participants to build games on. It is credited in [godot/README.md](godot/README.md#credits).
- In "A Blank Record" the player supplies the song. It stays in their browser and is never uploaded.

**Test music:** `Bubblegum Boing.mp3` at the repository root is a track we generated with [Suno](https://suno.com) (AI music). It is used only to test the analyzer and is not part of the game.

**Art:**
- The tavern art and sprites were generated by Zhao Xichen (Kris) with OpenAI Codex.
- We made the in-game pixel look with our own shaders (see [pixel_art_en.md](pixel_art_en.md)).

**Font:** Upheaval by Brian Kent, freeware. Its readme is kept in [`godot/assets/fonts/upheaval/`](godot/assets/fonts/upheaval/).

**Data:**
- We derived the MIDI transcriptions and level data in `godot/data/` and `godot/assets/music/levels/*.mid` from the tracks above for this project.
- We generate the analyzer's test results locally and do not commit them.

**Tools:** Godot 4.7.2, Node.js, FFmpeg (only used to decode audio in the tests), Python 3 (only used to serve the files locally), Git and GitHub.

**AI use:**

| Member | Tool | What it was used for | How the output was checked |
|---|---|---|---|
| Zhou Zhiyu | Claude Code (Anthropic) | Writing and revising GDScript for mechanics and level planning, the JavaScript analyzer, the test scripts, and drafts of the design and process documents. | We made the design decisions and did the play-testing ourselves. We ran every code change through headless autoplay and the regression script before committing it, and read and corrected the documents by hand. |
| Dachuan Yu | OpenAI Codex | Most of his part: the web build, integrating the game into the tavern flow, cave environments and backgrounds, transitions and record art, and the obstacle chains for custom songs. | Checked in play: the play tests and reviews in [PROCESS.md](PROCESS.md) cover these parts. |
| Zhao Xichen (Kris) | OpenAI Codex | Generating the tavern art and sprites, and most of his code: the tavern scene, record previews, controls (pause menu) and the closing-pillar rule. | Checked in play: the play tests and reviews in [PROCESS.md](PROCESS.md) cover these parts. |
| All of us | Suno | Generating the `Bubblegum Boing.mp3` test track. | Only used as test input, not shipped as part of the game. |

## Keys and secrets

- **No keys are needed.** The game, the analyzer and the tests need no API keys, accounts, tokens or signing keys. The analysis runs locally in the browser, and the web export is unsigned.
- **We commit nothing secret.** There are no passwords, API tokens, signing keys or personal data in the repository.
- **If you ever add a key:** keep it in an environment variable or a local file listed in `.gitignore`, never in the code. The only environment variables the tests read are `GODOT` and, optionally, `BUBBLEGUM`, and both are file paths.
