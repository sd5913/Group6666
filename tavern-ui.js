/* The backup's home, story and record controls around the current Godot art. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const home = $('home');
  const enter = $('enter-tavern');
  const status = $('boot-status');
  const prologue = $('prologue');
  const skip = $('skip-intro');
  const caption = $('intro-caption');
  const tavern = $('tavern');
  const conversation = $('conversation');
  const dialogue = $('dialogue');
  const next = $('continue');
  const turntable = $('counter-record');
  const picker = $('record-picker');
  const close = $('close-picker');
  const play = $('play-record');
  const error = $('launch-error');
  const game = $('game');
  let gameReady = false;
  let hasEntered = false;
  let hasLaunched = false;
  const heardStories = new Set();
  let storyStep = 0;
  let nextLevel = 1;
  const previewAfterLevel = Number(new URLSearchParams(location.search).get('previewAfterLevel'));

  const story = [
    'At my bar, every guest picks a favorite record.',
    'I set it spinning and let the music tell a story.',
    'Where will this one take us?'
  ];

  const levelStories = [
    [
      "I used to think my little jumps couldn't help anyone.",
      'Then a friend got stranded in the Jelly Grotto, and I was the only one who could reach them.',
    ],
    [
      'I found my friend’s scarf in the grotto. The stream must have carried it into the flooded cave.',
      'The water was too dark to see through. Then I noticed the ripples: they kept breaking against the same stones.',
    ],
    [
      'The stream led me to a wall of purple crystals. From the other side, I heard our old knock. Two quick taps, then one slow one.',
      'Every crystal echoed it back. I waited for the echoes to fade, then followed the one that knew when to stop.',
    ],
    [
      'Their tracks stopped at the ice. I thought I’d lost them again until I saw a little wave in the reflection above me.',
      'I waved back and nearly slipped. We both laughed. It was the first time I’d heard them laugh since they went missing.',
    ],
    [
      'They’re just past the ember caves. I can see them by the glow, tapping our tune on a warm stone.',
      'I know the tune now. When we get back, I’ll ask the keeper to play it for both of us.',
    ],
  ];

  function showTavern() {
    document.body.classList.remove('playing', 'prologue-active');
    game.inert = true;
    game.setAttribute('aria-hidden', 'true');
    home.hidden = true;
    prologue.hidden = true;
    tavern.hidden = false;
    if (heardStories.has(nextLevel)) {
      conversation.hidden = true;
      turntable.disabled = false;
      turntable.focus();
    } else {
      storyStep = 0;
      dialogue.textContent = levelStories[nextLevel - 1][storyStep];
      next.textContent = 'Continue ▸';
      conversation.hidden = false;
      turntable.disabled = true;
      next.focus();
    }
  }

  function updateRecord(info) {
    const level = Number(info.nextLevel);
    nextLevel = Number.isInteger(level) && level >= 1 && level <= levelStories.length ? level : 1;
    $('record-title').textContent = nextLevel === 1 ? 'The Jelly Grotto' : `Record ${nextLevel}`;
    $('record-level').textContent = `Level ${nextLevel}`;
    window.drawRecordCover?.(nextLevel);
  }

  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== game.contentWindow) return;
    if (event.data?.type === 'tavern-ready') {
      gameReady = true;
      enter.disabled = false;
      status.textContent = '';
      updateRecord(event.data);
      if (!hasEntered && Number.isInteger(previewAfterLevel) && previewAfterLevel >= 1 && previewAfterLevel <= levelStories.length) {
        hasEntered = true;
        hasLaunched = true;
      }
      if (hasEntered && hasLaunched) showTavern();
    } else if (event.data?.type === 'game-error') {
      status.textContent = event.data.message || 'The game could not load.';
      error.textContent = status.textContent;
      error.hidden = false;
    }
  });

  function playPrologue() {
    prologue.hidden = false;
    document.body.classList.add('prologue-active');
    skip.focus();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reduced ? 1200 : 7500;
    const start = performance.now();
    return new Promise(resolve => {
      let frame = 0;
      function finish() {
        cancelAnimationFrame(frame);
        skip.removeEventListener('click', finish);
        prologue.hidden = true;
        document.body.classList.remove('prologue-active');
        resolve();
      }
      function tick(now) {
        const progress = Math.min((now - start) / duration, 1);
        caption.textContent = story[Math.min(2, Math.floor(progress * 3))];
        if (progress >= 1) finish();
        else frame = requestAnimationFrame(tick);
      }
      skip.addEventListener('click', finish, { once: true });
      tick(start);
    });
  }

  enter.addEventListener('click', async () => {
    if (!gameReady || hasEntered) return;
    hasEntered = true;
    home.hidden = true;
    await playPrologue();
    showTavern();
  });

  function showRecords() {
    if (!gameReady || picker.open) return;
    heardStories.add(nextLevel);
    conversation.hidden = true;
    error.hidden = true;
    picker.showModal();
  }

  next.addEventListener('click', () => {
    const lines = levelStories[nextLevel - 1];
    if (storyStep + 1 >= lines.length) {
      showRecords();
      return;
    }
    dialogue.textContent = lines[++storyStep];
    if (storyStep + 1 === lines.length) {
      next.textContent = 'Choose a record ▸';
      turntable.disabled = false;
    }
  });
  turntable.addEventListener('click', showRecords);
  close.addEventListener('click', () => picker.close());

  // The needle drop: on the next level's record, or (record 'custom') on the blank one, the song the game was sent last.
  function launch(record) {
    if (!gameReady || typeof game.contentWindow.openTavernRecords !== 'function') {
      error.textContent = 'The record player is still loading.';
      error.hidden = false;
      return;
    }
    play.disabled = true;
    picker.close();
    try {
      if (record) game.contentWindow.openTavernRecords(record);
      else game.contentWindow.openTavernRecords();
      hasLaunched = true;
      tavern.hidden = true;
      document.body.classList.add('playing');
      game.inert = false;
      game.removeAttribute('aria-hidden');
      game.contentWindow.focus();
      const canvas = game.contentDocument?.getElementById('canvas');
      canvas?.focus();
    } catch (cause) {
      console.error(cause);
      showTavern();
      error.textContent = 'The record could not start. Please try again.';
      error.hidden = false;
      picker.showModal();
    } finally {
      play.disabled = false;
    }
  }
  play.addEventListener('click', () => launch());

  // ---- the blank record: the player's own song, made into a level right here (analyzer/worker.js, nothing uploaded)
  const blank = $('blank-record');
  const blankFile = $('blank-file');
  const blankChange = $('blank-change');
  const blankTitle = $('blank-title');
  const blankNote = $('blank-note');
  const blankLabel = $('blank-label');
  const blankBar = $('blank-progress');
  const blankPreview = $('blank-preview');
  const levelPreview = window.createRecordPreview(picker, blankPreview);
  const STAGES = {
    decode: 'Listening', resample: 'Listening', spectrum: 'Listening', separate: 'Finding the drums',
    tempo: 'Finding the beat', harmony: 'Finding the bars', drums: 'Finding the drums', notes: 'Finding the melody',
    chords: 'Finding the chords', structure: 'Finding the parts', events: 'Placing the level', write: 'Placing the level',
    done: 'Placing the level', wav: 'Pressing the record',
  };
  let blankState = 'empty';   // 'empty' | 'busy' | 'sending' | 'ready' (the game holds the song)
  let blankSong = '';
  let worker = null;

  function blankShow(note, label, frac = null) {
    blankNote.textContent = note;
    blankLabel.textContent = label;
    blankBar.hidden = frac === null;
    if (frac !== null) blankBar.firstElementChild.style.width = `${Math.round(100 * Math.max(0, Math.min(1, frac)))}%`;
    blank.setAttribute('aria-busy', blankState === 'busy' || blankState === 'sending' ? 'true' : 'false');
    blank.classList.toggle('has-song', blankState === 'ready');
    blankTitle.textContent = blankSong || 'A blank record';
    blankChange.hidden = blankState !== 'ready';
    blankPreview.hidden = blankState !== 'ready';
  }

  function blankReset(note = 'Bring any song. The tavern turns it into a level.') {
    levelPreview.clear();
    blankState = 'empty';
    blankSong = '';
    blankShow(note, '▶ Choose a song');
  }

  function blankFail(message) {
    blankReset('That song did not work. Try another one (mp3, wav, ogg).');
    error.textContent = message;
    error.hidden = false;
  }

  async function decodeSong(file) {
    const bytes = await file.arrayBuffer();
    const ctx = new OfflineAudioContext(2, 1, 44100);   // decodeAudioData resamples to the context's rate
    const audio = await ctx.decodeAudioData(bytes);
    const channels = [];
    for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) channels.push(new Float32Array(audio.getChannelData(c)));
    return channels;
  }

  async function makeLevel(file) {
    if (blankState === 'busy' || blankState === 'sending') return;
    error.hidden = true;
    levelPreview.clear();
    blankState = 'busy';
    blankSong = file.name.replace(/\.[^.]+$/, '');
    blankShow('Listening…', 'One moment', 0.02);
    let channels;
    try {
      channels = await decodeSong(file);
      if (!channels.length || channels[0].length < 44100 * 20) throw new Error('shorter than 20 seconds');
    } catch (cause) {
      console.error(cause);
      blankFail(`The browser could not read "${file.name}" (${cause.message || cause}).`);
      return;
    }
    if (!worker) {
      worker = new Worker('analyzer/worker.js?v=mandatory-jaws', { type: 'module' });
      worker.onerror = event => { worker = null; blankFail('The song could not be analyzed: ' + (event.message || 'worker error')); };
    }
    worker.onmessage = event => {
      const m = event.data;
      if (m.type === 'progress') {
        blankShow((STAGES[m.stage] || 'Listening') + '…', 'One moment', 0.05 + 0.9 * m.f);
      } else if (m.type === 'error') {
        console.error(m.message);
        blankFail('The song could not be analyzed: ' + m.message.split('\n')[0]);
      } else if (m.type === 'done') {
        if (!gameReady) { blankFail('The record player is still loading. Try again in a moment.'); return; }
        try {
          levelPreview.setChart(JSON.parse(m.json), JSON.parse(m.midi));
        } catch (cause) {
          console.error(cause);
          blankFail('The generated chart could not be read.');
          return;
        }
        blankState = 'sending';
        blankShow('Pressing the record…', 'One moment', 1);
        game.contentWindow.mrCustomLevel = { json: m.json, midi: m.midi, rms: m.rms, wav: m.wav };
      }
    };
    worker.postMessage({ type: 'analyze', channels, sampleRate: 44100, opts: { title: blankSong, audioPath: 'song.wav' } },
      channels.map(c => c.buffer));
  }

  // From the game (godot/scripts/custom_inbox.gd): the song is in, or it was refused.
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== game.contentWindow) return;
    if (event.data?.type === 'mr-level-ready' && blankState === 'sending') {
      blankState = 'ready';
      blankShow('Your song is ready to preview or play.', '▶ Start game');
      if (picker.open) blankPreview.focus();
    } else if (event.data?.type === 'mr-error' && blankState === 'sending') {
      blankFail('The game could not take that song: ' + event.data.message);
    } else if (event.data?.type === 'game-error' || event.data?.type === 'webgl-lost') {
      if (blankState !== 'empty') blankReset();   // (a reloaded game has lost the song)
    }
  });

  blank.addEventListener('click', () => {
    if (blankState === 'ready') launch('custom');
    else if (blankState === 'empty') blankFile.click();
  });
  blankChange.addEventListener('click', () => blankFile.click());
  blankFile.addEventListener('change', () => {
    const file = blankFile.files[0];
    blankFile.value = '';
    if (file) makeLevel(file);
  });

  if (location.protocol === 'file:') {
    status.textContent = 'Open Play_Midi_Runner.cmd to start the local game server.';
  } else {
    setTimeout(() => {
      if (!gameReady) status.textContent = 'The game is taking longer to load. Please refresh this page.';
    }, 30000);
  }
})();
