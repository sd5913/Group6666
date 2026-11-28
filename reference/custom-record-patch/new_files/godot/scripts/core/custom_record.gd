extends RefCounted
## The imported audio and chart stay available across restarts of the custom scene.

const SCENE := "res://scenes/level_custom.tscn"
const MAX_DURATION := 60.0
const MIN_DURATION := 5.0
const MIN_GAP := 1.5
const TAKEOFF_START := 1.5
const FINISH_MARGIN := 1.25
const FLIGHT_TIME := 0.9
const BAND_DT := 1.0 / 32.0
const BAND_COUNT := 12

static var chart: Dictionary = {}
static var tracks: Dictionary = {}
static var stream: AudioStream


static func prepare(title: String, duration: float, kicks: Array, audio: AudioStream,
        snares: Array = [], glides: Array = [], flips: Array = [], bands: Array = [],
        snare_candidates: Array = []) -> bool:
	if audio == null or not is_finite(duration):
		return false
	duration = minf(duration, minf(audio.get_length(), MAX_DURATION))
	if duration < MIN_DURATION:
		return false
	var events: Array = []
	var notes: Array = []
	var last := -INF
	for hit in kicks:
		if not (hit is Array and hit.size() == 2 and _number(hit[0]) and _number(hit[1])):
			continue
		var time := float(hit[0])
		if time < TAKEOFF_START or time > duration - FINISH_MARGIN or time - last < MIN_GAP - 0.0001:
			continue
		events.append({"t": time, "branch": "1a"})
		notes.append([time, 0.06, 36, roundi(clampf(float(hit[1]), 0.0, 1.0) * 127.0)])
		last = time
	var clap_notes := _snare_notes(snares, duration)
	var lead_notes: Array = []
	for passage in glides.slice(0, 4):
		if not (passage is Array and passage.size() == 2 and _number(passage[0]) and _number(passage[1])):
			continue
		var time := float(passage[0])
		var length := float(passage[1])
		if time >= 2.0 and length >= 1.0 and length <= 3.0 and time + length <= duration - 1.0:
			lead_notes.append([time, length, 60, 100])
	lead_notes.sort_custom(func(a, b): return a[0] < b[0])
	var flip_times: Array = []
	for pair in flips.slice(0, 4):
		if not (pair is Array and pair.size() == 2 and _number(pair[0]) and _number(pair[1])):
			continue
		var up := float(pair[0])
		var down := float(pair[1])
		if up >= 2.0 and down - up >= 2.0 and down - up <= 4.0 and down <= duration - 1.5:
			flip_times.append(up)
			flip_times.append(down)
	if events.is_empty() and clap_notes.is_empty() and lead_notes.is_empty():
		return false
	var name := title.strip_edges().replace("\n", " ").replace("\r", " ").left(64)
	chart = {
		"level": 1, "letter": "CUSTOM", "song": name if not name.is_empty() else "Custom Record",
		"author": "", "section": "", "dur": duration, "first_bar_at": 0.0,
		# The drum solver uses two beats as its flight time. Takeoffs use the detected timestamps directly.
		"beat_sec": FLIGHT_TIME / 2.0, "bar_sec": FLIGHT_TIME * 2.0,
		"events": events, "lead": [], "bands": _band_frames(bands, duration), "loud_dt": BAND_DT,
		"flip_times": flip_times,
	}
	tracks = {"kick": notes, "clap": clap_notes, "lead": lead_notes,
		"custom_clap": _snare_notes(snare_candidates, duration)}
	stream = audio
	return true


static func _snare_notes(hits: Array, duration: float) -> Array:
	var notes: Array = []
	for hit in hits.slice(0, 768):
		if not (hit is Array and hit.size() == 2 and _number(hit[0]) and _number(hit[1])):
			continue
		var time := float(hit[0])
		if time >= TAKEOFF_START and time <= duration - FINISH_MARGIN:
			var velocity := roundi(clampf(float(hit[1]), 0.0, 1.0) * 127.0)
			notes.append([time, 0.06, 38, velocity])
	notes.sort_custom(func(a, b): return a[0] < b[0])
	return notes


static func _band_frames(bands: Array, duration: float) -> Array:
	var silent := PackedFloat32Array()
	silent.resize(BAND_COUNT)
	var count := ceili(duration / BAND_DT) + 1
	var frames: Array = []
	for row in bands.slice(0, count):
		if not row is Array or row.size() != BAND_COUNT:
			return [silent, silent]
		var frame := PackedFloat32Array()
		for value in row:
			if not _number(value):
				return [silent, silent]
			frame.append(clampf(float(value), 0.0, 1.0))
		frames.append(frame)
	return frames if frames.size() >= 2 else [silent, silent]


static func clear() -> void:
	chart = {}
	tracks = {}
	stream = null


static func _number(value: Variant) -> bool:
	return (value is float or value is int) and is_finite(float(value))