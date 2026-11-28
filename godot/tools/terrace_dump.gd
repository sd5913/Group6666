extends SceneTree
## The terrace steps, pits and ground of a generated level over a window, for finding why a run falls.
##   godot --headless --path . --script tools/terrace_dump.gd -- --custom=<dir> --window=2,6

const CustomLevel := preload("res://scripts/core/custom_level.gd")

var level: Node
var frames := 0
var w0 := 0.0
var w1 := 10.0


func _initialize() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--window="):
			w0 = float(a.substr(9).split(",")[0])
			w1 = float(a.substr(9).split(",")[1])
	var err := CustomLevel.copy_from(CustomLevel.arg_dir())
	if err != "":
		print("ERR ", err)
		quit(1)
		return
	level = load(CustomLevel.SCENE).instantiate()
	root.add_child(level)


func _process(_d: float) -> bool:
	frames += 1
	if frames < 3:
		return false
	var L = level
	print("phrases ", L.phrases.slice(0, 4), " contour t0 ", L.contour.get("t0", "-"), " t1 ", L.contour.get("t1", "-"))
	for st in L.terrace:
		if st.t >= w0 - 2.0 and st.t <= w1:
			print("step ", st)
	for p in L.pits:
		if p[1] >= w0 and p[0] <= w1:
			print("pit ", p)
	print("contacts ", L.contacts.filter(func(c): return c >= w0 and c <= w1))
	print("key_contacts ", L.key_contacts.filter(func(c): return c >= w0 and c <= w1))
	for s in L.mech:
		if s.tb >= w0 and s.ta <= w1:
			print("mech ", s)
	for f in L.free_spans:
		if f[1] >= w0 and f[0] <= w1:
			print("free ", f)
	for k in L.key_pts:
		if k[0] >= w0 - 1.0 and k[0] <= w1:
			print("key ", k)
	var t := w0
	while t <= w1:
		print("t=%.3f plat=%.2f ground=%.2f" % [t, L.plat_h(t), L.ground_h(t)])
		t += 0.05
	quit()
	return true
