extends RefCounted
## A generated level (made in the browser from an uploaded song): four files in one folder, which
## scenes/level_custom.tscn plays (scripts/level.gd with level_path "custom" reads level.json there; the song's MIDI and
## loudness are found next to it as level_midi.json and level_rms.json, its audio is song.wav in the same folder).
## The web build keeps the folder in the page's memory (Emscripten MEMFS, /tmp: nothing written to IndexedDB); the
## desktop build and the tools in user://custom. Both fill it through write(): the web build from the page
## (scripts/custom_inbox.gd), the desktop build and the tools by copying a folder (--custom=<dir>).
## In the tavern it is the blank record: the page asks for it with openTavernRecords('custom')
## (scripts/core/web_tavern_bridge.gd), which arms it, and the needle drop (scripts/tavern_scene.gd) plays it instead
## of the next level. The run's own progress (MenuProgress, Results) is never touched by it.

const RunState := preload("res://scripts/core/run_state.gd")
const Iris := preload("res://scripts/view/iris.gd")

const MARK := "custom"                       # level_path of scenes/level_custom.tscn: the level is in dir()
const SCENE := "res://scenes/level_custom.tscn"
const WEB_DIR := "/tmp/midi_runner_custom"   # (MEMFS: gone with the page)
const DESKTOP_DIR := "user://custom"
const FILES := ["level.json", "level_midi.json", "level_rms.json", "song.wav"]

static var _dir := ""                        # where the files went (set by write(); a fallback if WEB_DIR failed)
static var armed := false                    # the next needle drop plays the generated level (taken by take())


static func dir() -> String:
	if _dir == "":
		_dir = WEB_DIR if OS.has_feature("web") else DESKTOP_DIR
	return _dir


static func level_path() -> String:
	return dir().path_join("level.json")


static func has_level() -> bool:
	return FileAccess.file_exists(level_path())


## Whether the needle drop should play the generated level (once: it disarms).
static func take() -> bool:
	var was := armed and has_level()
	armed = false
	return was


## The four files into dir() ("" when done, else what went wrong). On the web, user:// if /tmp can't be written.
static func write(json: String, midi: String, rms: String, wav: PackedByteArray) -> String:
	var err := _write_to(dir(), json, midi, rms, wav)
	if err != "" and OS.has_feature("web") and _dir != DESKTOP_DIR:
		push_warning("custom level: %s; writing to %s instead" % [err, DESKTOP_DIR])
		_dir = DESKTOP_DIR
		err = _write_to(_dir, json, midi, rms, wav)
	return err


static func _write_to(d: String, json: String, midi: String, rms: String, wav: PackedByteArray) -> String:
	if JSON.parse_string(json) == null:
		return "level.json is not JSON"
	DirAccess.make_dir_recursive_absolute(d)
	for pair in [["level.json", json], ["level_midi.json", midi], ["level_rms.json", rms]]:
		var f := FileAccess.open(d.path_join(pair[0]), FileAccess.WRITE)
		if f == null:
			return "can't write %s (%s)" % [d.path_join(pair[0]), error_string(FileAccess.get_open_error())]
		f.store_string(pair[1])
		f.close()
	var w := FileAccess.open(d.path_join("song.wav"), FileAccess.WRITE)
	if w == null:
		return "can't write %s (%s)" % [d.path_join("song.wav"), error_string(FileAccess.get_open_error())]
	w.store_buffer(wav)
	w.close()
	var check := FileAccess.open(d.path_join("song.wav"), FileAccess.READ)
	if check == null or check.get_length() != wav.size():
		return "song.wav came out %d bytes, not %d" % [check.get_length() if check != null else -1, wav.size()]
	return ""


## The four files of a folder on disk, through write() ("" when done).
static func copy_from(src: String) -> String:
	var texts := []
	for name in FILES.slice(0, 3):
		var p := src.path_join(name)
		if not FileAccess.file_exists(p):
			return "no %s" % p
		texts.append(FileAccess.get_file_as_string(p))
	var wav := FileAccess.get_file_as_bytes(src.path_join("song.wav"))
	if wav.is_empty():
		return "no %s" % src.path_join("song.wav")
	return write(texts[0], texts[1], texts[2], wav)


## The --custom=<dir> user argument ("" if none).
static func arg_dir() -> String:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--custom="):
			return a.substr(9)
	return ""


## The way in, from the needle drop: its intro panel, no tutorial (the tutorial courses teach the game's own levels).
static func enter(tree: SceneTree) -> void:
	RunState.clear()
	RunState.intro_due = true
	RunState.tutorial_due = false
	print("custom level: playing %s" % level_path())
	Iris.start(tree, SCENE)
