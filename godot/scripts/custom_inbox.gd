extends Node
## The web build's mailbox for generated levels: on the tree's root once the game runs in the tavern page (made by
## scripts/core/web_tavern_bridge.gd), so a song can come in at any time. The page around the game (an iframe) talks
## to it like this:
##   game -> page   {type: 'mr-ready'}                                    once, when it starts listening
##   page -> game   iframe.contentWindow.mrCustomLevel = {json: <string>, midi: <string>, rms: <string>,
##                                                       wav: <Uint8Array or ArrayBuffer>}
##   game           takes it on its next frame and sets window.mrCustomLevel back to null; the four files go to
##                  /tmp/midi_runner_custom (scripts/core/custom_level.gd)
##   game -> page   {type: 'mr-level-ready'} once they are written (nothing starts: the page then drops the needle on
##                  the blank record with openTavernRecords('custom')),
##                  or {type: 'mr-error', message: <string>} if the files could not be taken (nothing changes then)
## The bytes cross as a Uint8Array made in this window over the page's buffer (JavaScriptBridge.eval hands a Uint8Array
## back as a PackedByteArray in one copy).

const CustomLevel := preload("res://scripts/core/custom_level.gd")
const NAME := "CustomInbox"

const HAS := "(window.mrCustomLevel ? 1 : 0)"
const TEXT := "(function (v) { return v == null ? '' : String(v); })(window.mrCustomLevel.%s)"
const BYTES := """(function (w) {
	if (w == null) return null;
	if (ArrayBuffer.isView(w)) return new Uint8Array(w.buffer, w.byteOffset, w.byteLength);
	if (typeof w.byteLength === 'number' && typeof w.slice === 'function') return new Uint8Array(w);
	return null;
})(window.mrCustomLevel.wav)"""


static func ensure(tree: SceneTree) -> void:
	if not OS.has_feature("web") or tree.root.has_node(NAME):
		return
	var inbox := Node.new()
	inbox.set_script(load("res://scripts/custom_inbox.gd"))
	inbox.name = NAME
	tree.root.add_child.call_deferred(inbox)


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	post("{type: 'mr-ready'}")


## A message to the page around the game (same origin only, as the tavern's own messages; nothing if not in one).
static func post(object_js: String) -> void:
	JavaScriptBridge.eval("if (window.parent && window.parent !== window) window.parent.postMessage(%s, window.location.origin);" % object_js, true)


func _process(_delta: float) -> void:
	if not JavaScriptBridge.eval(HAS, true):
		return
	var json = JavaScriptBridge.eval(TEXT % "json", true)
	var midi = JavaScriptBridge.eval(TEXT % "midi", true)
	var rms = JavaScriptBridge.eval(TEXT % "rms", true)
	var wav = JavaScriptBridge.eval(BYTES, true)
	JavaScriptBridge.eval("window.mrCustomLevel = null;", true)
	var err := ""
	if typeof(wav) != TYPE_PACKED_BYTE_ARRAY or wav.is_empty():
		err = "wav is not a Uint8Array / ArrayBuffer with bytes in it"
	elif typeof(json) != TYPE_STRING or json == "" or typeof(midi) != TYPE_STRING or midi == "" or typeof(rms) != TYPE_STRING or rms == "":
		err = "json, midi and rms must be non-empty strings"
	else:
		err = CustomLevel.write(json, midi, rms, wav)
	if err != "":
		push_error("custom level: " + err)
		post("{type: 'mr-error', message: %s}" % JSON.stringify(err))
		return
	print("custom level: %d bytes of song.wav in %s" % [wav.size(), CustomLevel.dir()])
	post("{type: 'mr-level-ready'}")
