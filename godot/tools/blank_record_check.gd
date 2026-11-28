extends SceneTree
## Headless check of the tavern's blank record (scripts/core/custom_level.gd): with a generated level's four files
## (--custom=<dir>, which the WebTavernBridge autoload copies and arms), the needle drop plays scenes/level_custom.tscn
## instead of the next level, its win goes back to the tavern, and the run's next record is the same before and after.
##   godot --headless --path . --script tools/blank_record_check.gd -- --custom=<dir>

const CustomLevel := preload("res://scripts/core/custom_level.gd")
const MenuProgress := preload("res://scripts/core/menu_progress.gd")
const TAVERN := "res://scenes/tavern.tscn"

var step := 0
var clock := 0.0
var _mark := 0.0


func _initialize() -> void:
	if CustomLevel.arg_dir() == "":
		print("RESULT fail: no --custom=<dir>")
		quit(1)
		return
	MenuProgress.advance_from(2)  # (the next record: 3)
	change_scene_to_file(TAVERN)


func _scene() -> String:
	return current_scene.scene_file_path if current_scene != null else ""


func _done(ok: bool, what: String) -> void:
	print("RESULT %s: %s" % ["ok" if ok else "fail", what])
	quit(0 if ok else 1)


func _process(delta: float) -> bool:
	clock += delta
	if clock > 90.0:
		_done(false, "stuck at step %d in %s" % [step, _scene()])
		return true
	match step:
		0:  # in the tavern, the blank record armed (by the autoload, from --custom): drop the needle
			if _scene() == TAVERN and clock > 0.5:
				if not CustomLevel.armed:
					_done(false, "--custom did not arm the blank record")
					return true
				current_scene.call("_enter_records")
				step = 1
		1:  # the generated level, not level 3
			if _scene().begins_with("res://scenes/level_"):
				if _scene() != CustomLevel.SCENE:
					_done(false, "the needle drop went to %s" % _scene())
					return true
				print("in %s: %s, level column %d, %d mechanics" % [_scene(), current_scene.data.song,
					int(current_scene.data.level), current_scene.mechanics.size()])
				_mark = clock
				step = 2
		2:  # a moment in, a win, then on (SPACE): back to the tavern
			if clock - _mark > 1.0:
				current_scene.call("_win")
				current_scene.call("_next_level")
				step = 3
		3:
			if _scene() == TAVERN:
				if MenuProgress.next_level != 3:
					_done(false, "the next record became %d" % MenuProgress.next_level)
				elif CustomLevel.armed:
					_done(false, "still armed after the custom level")
				else:
					_done(true, "blank record -> %s -> tavern, next record still 3" % CustomLevel.SCENE)
				return true
	return false
