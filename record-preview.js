/* Side view of the generated chart, in the same level time used by its MIDI tracks. */
(() => {
  'use strict';

  const tracks = [
    { id: 'g_drums', label: 'Drum pad', color: '#f4ac7d', key: 'Space · Jump' },
    { id: 'g_slam', label: 'Slam pad', color: '#f189a0', key: 'S or ↓ · Slam' },
    { id: 'g_walls', label: 'Dash wall', color: '#91dfd9', key: 'Shift · Dash' },
    { id: 'g_jaws', label: 'Closing pillars', color: '#c8a6f0', key: 'Shift · Dash' },
    { id: 'g_steps', label: 'Step platform', color: '#f2c17e', key: 'Space · Jump' },
    { id: 'g_glide', label: 'Glide ribbon', color: '#e6a4eb', key: 'Space · Hold, then release' },
    { id: 'g_slide', label: 'Slide curtain', color: '#8ce2ac', key: 'S or ↓ · Slide' },
    { id: 'g_air_jaw', label: 'Midair pillars', color: '#ffb57e', key: 'Shift · Dash in the air' },
    { id: 'g_air_glide', label: 'Slam to glide', color: '#a89cf9', key: 'Space · Catch and hold' },
    { id: 'g_plunge', label: 'Drop landing', color: '#c6a6f0', key: 'Automatic · Then jump on the drum' },
  ];
  const sounds = { kick: 'Kick', clap: 'Snare / clap', bass: 'Bass note', lead: 'Melody note', arp: 'Arpeggio' };
  const windowSeconds = 12;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  function time(seconds, milliseconds = false) {
    const ms = Math.round(Math.max(0, seconds) * 1000);
    const minute = Math.floor(ms / 60000);
    const second = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
    return minute + ':' + second + (milliseconds ? '.' + String(ms % 1000).padStart(3, '0') : '');
  }

  function elevation(level) {
    const lead = level.lead.map(note => note.midi).sort((a, b) => a - b);
    const median = lead[Math.floor(lead.length / 2)] ?? 72;
    const keys = level.events.filter(event => ['4a', '4c', '4d'].includes(event.branch))
      .map(event => ({ ...event, at: event.t + (event.branch === '4c' ? 2 * level.beat_sec : 0) }))
      .sort((a, b) => a.at - b.at);
    const points = [[0, 0]];
    let height = 0;
    for (const key of keys) {
      const target = key.branch === '4a' ? clamp((key.midi - median) * .15, -1.2, 2.4)
        : height + (key.branch === '4c' ? .6 : -.6);
      height = clamp(target, -1.2, 2.4);
      points.push([key.at, height]);
    }
    return points;
  }

  function sampleHeight(points, seconds) {
    let lo = 0, hi = points.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid][0] <= seconds) lo = mid;
      else hi = mid;
    }
    return points[lo][1];
  }

  function canvasContext(canvas) {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    return { ctx, width, height };
  }

  function line(ctx, x, y, toX, toY, color) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(toX, toY);
    ctx.stroke();
  }

  function marker(ctx, note, x, y, groundLimit, ribbonWidth) {
    ctx.fillStyle = note.track.color;
    switch (note.track.id) {
      case 'g_walls':
        for (let i = 0; i < 4; i++) ctx.fillRect(x - 7, y - 32 + i * 8, 14, 6);
        break;
      case 'g_air_jaw':
      case 'g_jaws':
        ctx.globalAlpha = .47;
        ctx.fillRect(x - 9, y - 65, 18, 43);
        ctx.fillRect(x - 9, y, 18, groundLimit - y);
        ctx.globalAlpha = 1;
        ctx.fillRect(x - 9, y - 25, 18, 4);
        ctx.fillRect(x - 9, y, 18, 4);
        break;
      case 'g_slide':
        ctx.fillRect(x - 8, y - 42, 16, 29);
        break;
      case 'g_plunge':
        ctx.fillRect(x - 7, y - 4, 14, 3);
        ctx.fillRect(x - 1, y - 17, 2, 10);
        break;
      case 'g_steps':
        for (let i = 0; i < 3; i++) ctx.fillRect(x - 12 + i * 7, y - 5 - i * 5, 7, 5 + i * 5);
        break;
      case 'g_air_glide':
      case 'g_glide':
        ctx.beginPath();
        ctx.moveTo(x, y - 14);
        ctx.quadraticCurveTo(x + ribbonWidth / 2, y - 39, x + ribbonWidth, y - 24);
        ctx.lineWidth = 4;
        ctx.strokeStyle = note.track.color;
        ctx.stroke();
        ctx.lineWidth = 1;
        break;
      case 'g_slam':
        ctx.fillRect(x - 10, y - 3, 20, 5);
        ctx.fillRect(x - 1, y - 28, 2, 17);
        ctx.beginPath();
        ctx.moveTo(x - 5, y - 15);
        ctx.lineTo(x + 5, y - 15);
        ctx.lineTo(x, y - 8);
        ctx.fill();
        break;
      case 'g_drums':
        ctx.fillRect(x - 10, y - 3, 20, 7);
        break;
    }
  }

  window.createRecordPreview = (dialog, trigger) => {
    const $ = id => document.getElementById(id);
    const panel = $('level-preview'), map = $('preview-map'), overview = $('preview-overview');
    const slider = $('preview-window'), picker = $('preview-obstacle'), detail = $('preview-detail');
    let chart, active, windowStart = 0, frame = 0;
    let visible = [], plotted = [];

    function setChart(level, midi) {
      if (!Number.isFinite(level.dur) || level.dur <= 0 || !midi.tracks) throw new Error('Invalid chart');
      const sources = new Map((level.cue_sources || []).map(([track, at, sound]) => [track + ':' + at, sounds[sound]]));
      const rises = new Map(level.wall_rises || []);
      const chains = new Map();
      const names = new Map(tracks.map(track => [track.id, track.label]));
      names.set('g_air_glide', 'Glide ribbon');
      for (const steps of level.combo_chains || []) {
        const label = steps.map(([track]) => names.get(track)).join(' → ');
        for (const [track, at] of steps) chains.set(track + ':' + at, label);
      }
      if (!level.combo_chains) {
        for (const combo of level.air_combos || []) {
          const start = combo.kind === 'air_jaw' ? 'g_drums' : 'g_slam';
          const label = combo.kind === 'air_jaw' ? 'Drum → midair dash' : 'Slam → glide';
          chains.set(start + ':' + combo.start, label);
          chains.set('g_' + combo.kind + ':' + combo.cue, label);
        }
      }
      const notes = tracks.flatMap(track => (midi.tracks[track.id] || []).map(([at, length, pitch, velocity]) =>
        ({ track, at, length, pitch, velocity, source: sources.get(track.id + ':' + at),
          rise: track.id === 'g_walls' ? rises.get(at) : undefined, chain: chains.get(track.id + ':' + at) }))).sort((a, b) => a.at - b.at);
      chart = { level, notes, ground: elevation(level), span: Math.min(windowSeconds, level.dur) };
      windowStart = 0;
      active = undefined;
      slider.max = Math.max(0, level.dur - chart.span);
      slider.value = 0;
      slider.disabled = Number(slider.max) === 0;
      $('preview-summary').textContent = level.song + ' · ' + Math.round(level.bpm) + ' BPM · ' +
        notes.length + (notes.length === 1 ? ' chart marker' : ' chart markers');
    }

    function hide(restoreFocus = true) {
      panel.hidden = true;
      dialog.classList.remove('show-preview');
      trigger.setAttribute('aria-expanded', 'false');
      if (restoreFocus && dialog.open && !trigger.hidden) trigger.focus();
    }

    function updateDetail() {
      detail.textContent = active
        ? [time(active.at, true), active.track.label, active.track.key, active.source,
          active.rise === undefined ? '' : 'Kick cue ' + time(active.rise, true), active.chain].filter(Boolean).join(' · ')
        : 'No obstacle selected.';
    }

    function seek(start) {
      windowStart = clamp(start, 0, Number(slider.max));
      slider.value = windowStart;
      const end = windowStart + chart.span;
      visible = chart.notes.filter(note => note.at < end && note.at + note.length >= windowStart);
      if (!visible.includes(active)) active = undefined;
      picker.replaceChildren(new Option(visible.length ? 'Choose a marker' : 'No markers in this section', ''));
      for (const [index, note] of visible.entries()) {
        picker.add(new Option(time(note.at, true) + ' · ' + note.track.label, index));
      }
      picker.value = active ? String(visible.indexOf(active)) : '';
      picker.disabled = !visible.length;
      $('preview-time').textContent = time(windowStart) + '–' + time(end) + ' / ' + time(chart.level.dur);
      slider.setAttribute('aria-valuetext', 'From ' + time(windowStart) + ' to ' + time(end));
      updateDetail();
      schedule();
    }

    function select(note) {
      active = note;
      picker.value = note ? String(visible.indexOf(note)) : '';
      updateDetail();
      schedule();
    }

    function drawMap() {
      const context = canvasContext(map);
      if (!context) return;
      const { ctx, width, height } = context;
      const start = windowStart, end = start + chart.span;
      const left = width < 500 ? 94 : 122, right = width - 20;
      const x = t => left + (right - left) * (t - start) / chart.span;
      const floorBottom = 192, ground = 153;
      const { level } = chart;
      const clampX = t => clamp(x(t), left, right);
      plotted = [];
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillStyle = '#d0b9ce';
      ctx.fillText('COURSE', 12, 26);
      ctx.fillText('MIDI TRACKS', 12, 232);
      const beat = level.beat_sec;
      const barStart = level.first_bar_at;
      if (beat > 0) {
        for (let n = Math.ceil((start - barStart) / beat); barStart + n * beat < end; n++) {
          const at = x(barStart + n * beat);
          line(ctx, at, 22, at, height - 5, n % 4 === 0 ? '#49354f' : '#302539');
        }
      }
      for (const y of [52, 103, 153, 192]) line(ctx, left, y, right, y, '#35263e');
      const floorY = t => {
        const row = level.bands[Math.floor(t / level.loud_dt)] || [0, 0, 0];
        const bass = (row[0] + row[1] + row[2]) / 3;
        const slam = visible.some(note => note.track.id === 'g_slam' && Math.abs(t - note.at) <= .22);
        const drop = (level.rhythm_drops || []).find(cue => t >= cue.t && t <= cue.drum + .15);
        return ground - 10 * sampleHeight(chart.ground, t) - bass * 14 + (slam ? 25 : 0) + (drop ? drop.height * 10 : 0);
      };
      for (let col = left; col < right; col += 5) {
        const y = Math.round(floorY(start + (col - left) * chart.span / (right - left)));
        ctx.fillStyle = '#3a2a4c';
        ctx.fillRect(col, y, Math.min(4, right - col), floorBottom - y);
        ctx.fillStyle = '#9f7ebb';
        ctx.fillRect(col, y, Math.min(5, right - col), 2);
      }
      for (let n = Math.ceil(start / 2); n * 2 <= end; n++) {
        const at = x(n * 2);
        ctx.fillStyle = '#c4abc4';
        ctx.textAlign = 'center';
        ctx.fillText(time(n * 2), at, 210);
      }
      ctx.textAlign = 'start';
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, 25, right - left, floorBottom - 25);
      ctx.clip();
      for (const note of visible) {
        const at = clampX(note.at), y = floorY(note.at);
        marker(ctx, note, at, y, floorBottom, Math.max(7, clampX(note.at + note.length) - at));
        plotted.push({ note, x: at, top: y - 66, bottom: Math.min(floorBottom, y + 9) });
      }
      ctx.restore();
      for (const [index, track] of tracks.entries()) {
        const y = 242 + index * 21;
        ctx.fillStyle = '#292034';
        ctx.fillRect(left, y, right - left, 16);
        ctx.fillStyle = track.color;
        ctx.fillText(track.label, 12, y + 12);
        for (const note of visible) {
          if (note.track !== track) continue;
          const at = clampX(note.at);
          const size = clamp(clampX(note.at + note.length) - at, 4, Math.max(4, right - at));
          ctx.fillRect(at, y + 4, Math.min(size, right - at), 8);
          plotted.push({ note, x: at, top: y, bottom: y + 16, length: size });
        }
      }
      if (active) {
        ctx.setLineDash([4, 4]);
        line(ctx, clampX(active.at), 24, clampX(active.at), height - 5, '#ffe5c8');
        ctx.setLineDash([]);
      }
    }

    function drawOverview() {
      const context = canvasContext(overview);
      if (!context) return;
      const { ctx, width, height } = context;
      const length = chart.level.dur;
      const loud = chart.level.loud;
      for (let i = 0; i < width; i += 3) {
        const band = loud[Math.floor(i * loud.length / width)] || 0;
        line(ctx, i, 33 - band * 10, i, 33 + band * 10, '#765775');
      }
      for (const note of chart.notes) {
        const at = note.at * width / length;
        ctx.fillStyle = note.track.color;
        ctx.fillRect(at, 4 + 3 * tracks.indexOf(note.track), 2, 2);
      }
      ctx.strokeStyle = '#edb576';
      ctx.strokeRect(windowStart * width / length + 1, 1, chart.span * width / length - 2, height - 2);
    }

    function schedule() {
      cancelAnimationFrame(frame);
      if (!panel.hidden) frame = requestAnimationFrame(() => { drawMap(); drawOverview(); });
    }

    trigger.addEventListener('click', () => {
      if (!chart) return;
      if (!panel.hidden) { hide(); return; }
      panel.hidden = false;
      dialog.classList.add('show-preview');
      trigger.setAttribute('aria-expanded', 'true');
      seek(windowStart);
      $('preview-title').focus();
    });
    $('preview-close').addEventListener('click', () => hide());
    dialog.addEventListener('cancel', event => {
      if (panel.hidden) return;
      event.preventDefault();
      hide();
    });
    dialog.addEventListener('close', () => { if (!dialog.open) hide(false); });
    picker.addEventListener('change', () => select(picker.value === '' ? undefined : visible[Number(picker.value)]));
    slider.addEventListener('input', () => seek(Number(slider.value)));
    map.addEventListener('click', event => {
      const bounds = map.getBoundingClientRect();
      const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
      let closest, distance = 17;
      for (const item of plotted) {
        const dx = Math.abs(x - clamp(x, item.x, item.x + (item.length ?? 0)));
        if (y >= item.top && y <= item.bottom && dx < distance) {
          closest = item.note;
          distance = dx;
        }
      }
      if (closest) select(closest);
    });
    overview.addEventListener('click', event => {
      const bounds = overview.getBoundingClientRect();
      const at = (event.clientX - bounds.left) / bounds.width * chart.level.dur;
      seek(at - chart.span / 2);
    });
    new ResizeObserver(schedule).observe(map);

    return {
      setChart,
      clear() {
        chart = active = undefined;
        hide(false);
      },
    };
  };
})();
