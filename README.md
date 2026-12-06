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

**Design notes:** [Music-to-level pipeline](process_en.md) · [Pixel art](pixel_art_en.md) · [Tavern scene](TAVERN_SCENE.md) · [Custom record development](BLANK_RECORD_STATUS.md)
