extends CanvasLayer

signal resumed
signal tavern_requested


var can_open: Callable
var font: Font

var _pause: Button
var _overlay: ColorRect
var _resume: Button
var _paused_here := false


func _ready() -> void:
	layer = 50
	process_mode = Node.PROCESS_MODE_ALWAYS
	var root := Control.new()
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)

	_pause = _button("", 46)
	_pause.name = "PauseButton"
	_pause.focus_mode = Control.FOCUS_NONE
	_pause.tooltip_text = "Pause (P / Esc)"
	_pause.icon = _pause_icon()
	_pause.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_pause.pressed.connect(_open)
	root.add_child(_pause)
	_pause.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT)
	_pause.offset_left = -65.0
	_pause.offset_right = -19.0
	_pause.offset_top = 62.0
	_pause.offset_bottom = 108.0
	_pause.hide()

	_overlay = ColorRect.new()
	_overlay.name = "PauseOverlay"
	_overlay.color = Color("#160f1dd4")
	_overlay.mouse_filter = Control.MOUSE_FILTER_STOP
	root.add_child(_overlay)
	_overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_overlay.hide()
	var center := CenterContainer.new()
	_overlay.add_child(center)
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var frame := PanelContainer.new()
	frame.add_theme_stylebox_override("panel", _box(Color("#2a1c2d"), Color("#9e6454"), 22.0, 18.0))
	center.add_child(frame)
	var content := _column()
	frame.add_child(content)
	var heading := Label.new()
	heading.text = "Paused"
	heading.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	heading.add_theme_font_override("font", font)
	heading.add_theme_font_size_override("font_size", 34)
	heading.add_theme_color_override("font_color", Color("#f9e7c4"))
	content.add_child(heading)

	_resume = _button("Resume game", 50)
	_resume.name = "ResumeButton"
	_resume.pressed.connect(_resume_game)
	content.add_child(_resume)
	var tavern := _button("Return to tavern", 50)
	tavern.name = "TavernButton"
	tavern.pressed.connect(_return_to_tavern)
	content.add_child(tavern)


func _process(_delta: float) -> void:
	_pause.visible = not _paused_here and not get_tree().paused and can_open.call()


func _input(event: InputEvent) -> void:
	var key := event as InputEventKey
	if key == null or not key.pressed or key.echo:
		return
	var plain_p := key.keycode == KEY_P and not (key.shift_pressed or key.ctrl_pressed or key.alt_pressed or key.meta_pressed)
	if key.keycode != KEY_ESCAPE and not plain_p:
		return
	if _paused_here:
		get_viewport().set_input_as_handled()
		_resume_game()
	elif _pause.visible:
		get_viewport().set_input_as_handled()
		_open()


func _exit_tree() -> void:
	if _paused_here:
		get_tree().paused = false


func _open() -> void:
	if get_tree().paused or not can_open.call():
		return
	_paused_here = true
	get_tree().paused = true
	_pause.hide()
	_overlay.show()
	_resume.grab_focus()


func _close() -> void:
	var focus := get_viewport().gui_get_focus_owner()
	if focus != null and _overlay.is_ancestor_of(focus):
		focus.release_focus()
	_overlay.hide()
	_paused_here = false
	get_tree().paused = false


func _resume_game() -> void:
	_close()
	resumed.emit()


func _return_to_tavern() -> void:
	_close()
	tavern_requested.emit()


func _column() -> VBoxContainer:
	var column := VBoxContainer.new()
	column.custom_minimum_size.x = 470
	column.add_theme_constant_override("separation", 8)
	return column


func _button(label: String, height: float) -> Button:
	var button := Button.new()
	button.text = label
	button.custom_minimum_size.y = height
	button.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	button.add_theme_font_override("font", font)
	button.add_theme_font_size_override("font_size", 20)
	button.add_theme_color_override("font_color", Color("#f9e7c4"))
	button.add_theme_color_override("font_hover_color", Color("#fff4da"))
	button.add_theme_color_override("font_focus_color", Color("#fff4da"))
	button.add_theme_constant_override("h_separation", 10)
	button.add_theme_stylebox_override("normal", _box(Color("#3c273a"), Color("#966372"), 12.0, 5.0))
	button.add_theme_stylebox_override("hover", _box(Color("#634052"), Color("#d29a79"), 12.0, 5.0))
	button.add_theme_stylebox_override("pressed", _box(Color("#271927"), Color("#e3ac87"), 12.0, 5.0))
	button.add_theme_stylebox_override("focus", _box(Color.TRANSPARENT, Color("#f9d88f"), 12.0, 5.0))
	return button


func _box(fill: Color, border: Color, horizontal: float, vertical: float) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = fill
	style.border_color = border
	style.set_border_width_all(2)
	style.set_content_margin(SIDE_LEFT, horizontal)
	style.set_content_margin(SIDE_RIGHT, horizontal)
	style.set_content_margin(SIDE_TOP, vertical)
	style.set_content_margin(SIDE_BOTTOM, vertical)
	return style


func _pause_icon() -> ImageTexture:
	var image := Image.create(20, 20, false, Image.FORMAT_RGBA8)
	image.fill_rect(Rect2i(3, 2, 5, 16), Color("#f9e7c4"))
	image.fill_rect(Rect2i(12, 2, 5, 16), Color("#f9e7c4"))
	return ImageTexture.create_from_image(image)
