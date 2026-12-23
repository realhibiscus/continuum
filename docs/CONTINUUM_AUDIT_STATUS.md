# Continuum audit status

Checked against `CONTINUUM_MASTER_AUDIT.md`, 24 December 2026. Commands and measurements are in [CONTINUUM_TEST_REPORT.md](CONTINUUM_TEST_REPORT.md).

PASS means a test or a measurement shows it. Nobody has listened to the result as part of this audit, so nothing here says how good it sounds.
The directive gives no priority to the ARC items or to some others; those are counted by the part they belong to.

| Priority | PASS | IMPLEMENTED_UNVERIFIED | PARTIAL | DEFERRED |
|---|---|---|---|---|
| P0 | 35 | 1 | 1 | 0 |
| P1 | 24 | 0 | 3 | 0 |
| P2 | 3 | 1 | 10 | 0 |
| P3 | 0 | 1 | 0 | 1 |

## Release gates

| Gate | Result | Why |
|---|---|---|
| P0 | UNVERIFIED | No known data loss, crash, stuck note or bad export. Open: changing the audio device for real (PLY-05), and no device list inside the program (PER-02) |
| P1 | FAIL | Useful and tested, but INS-03, INS-04 and ARR-04 are not complete |
| P2 | FAIL | Many parts are there; see the table |
| P3 | Optional | VST3 only, not tried with a plugin |

## Requirements

Tests: `engine`, `server` and `muse` are `tests/test_*.py`; `edit`, `page`, `song` and `stress` are `tests/*.test.js`. Files are under `continuum/`.

| ID | Priority | Status | What there is | Test | Files | Still open |
|---|---|---|---|---|---|---|
| ARC-01 | P0 | PASS | One song object in the page. Sound, saving and export all read it. Tracks and regions have lasting ids; notes are kept by place in their region | page: random edits; server: test_everything_comes_back | ui/app.js, server.py | Nothing |
| ARC-02 | P0 | PASS | Times are quarter notes with fractions; notes count from their region. No drift over 900 tempo changes | engine: Time; edit: tempo | tempo.py, ui/tempo.js | Nothing |
| ARC-03 | P0 | PASS | Everything is checked on arrival, with ranges in the message (listed below) | engine: Checks; server: test_random_songs_are_played_or_explained | server.py | Nothing |
| ARC-04 | P0 | PASS | There is no audio callback of our own: tracks are rendered ahead from a copy of the song and the browser's audio thread plays them. Saves take turns | page: E2E-07; server: test_two_saves_at_once | sound.py, ui/audio.js | Nothing |
| ARC-05 | P0 | PASS | Suggestions and human timing use seeds; what you hear is what you keep. 25 songs opened and closed leave nothing behind | edit: parts repeatable; page: E2E-03; stress: PER-05 | ui/parts.js, ui/suggest.js | Nothing |
| PRJ-01 | P0 | PASS | New, open, rename, save, save as, name and Saved / Not saved in the title, question before leaving | page: E2E-08 and 09 | ui/files.js | Nothing |
| PRJ-02 | P0 | PASS | All song data comes back the same. Not kept in the song: playhead, zoom, selection | server: test_everything_comes_back; song: E2E-02 | server.py | Nothing |
| PRJ-03 | P0 | PASS | Written beside the old file, then swapped. Unsaved work is kept every 1.2 s after a change and offered at the next start | server: test_a_failed_write_leaves_the_old_song, Recovery; page: recovery after a kill | server.py, ui/files.js | Nothing |
| PRJ-04 | P0 | PASS | Format 2. Older songs open, newer ones are refused with a reason, a missing sound keeps its name and notes | server: test_old_newer_and_damaged_songs; muse: test_a_sound_that_went_away | server.py, instruments.py | Nothing |
| PRJ-05 | P1 | PASS | Search, listen, rename, copy, length, date. Removed songs move to songs/removed | page: library | ui/files.js | Nothing |
| PRJ-06 | P2 | PARTIAL | Notes about the song, .continuum package with recordings, save as for versions | server: Carrying | server.py, ui/files.js | Tags, and versions listed under one song |
| INS-01 | P0 | PASS | Sorted by type, folds, searched. Choosing plays the sound and keeps the notes. All installed Muse Sounds are listed | page: library is sorted by type; muse: Catalogue | instruments.py, ui/app.js | Nothing |
| INS-02 | P0 | PASS | Louder when harder, right pitch, 24-note chords complete, held to the end and then let go, on built-in instruments; every velocity also counts on Muse Sounds. No voice limit, because sound is rendered ahead. Repeats of one key overlap | engine: Playing; muse: test_every_velocity_counts | sound.py | Listening |
| INS-03 | P1 | PARTIAL | Piano, strings (slow, trembling, solo), pads, organ, harp, guitar, winds, voices, bells, plus Muse Sounds. Park, river, birds, wind, tape | engine: Playing; muse: Played | instruments.py, ambience.py | No rain, sea or fire recording and no granular textures are included. You can add your own recordings |
| INS-04 | P1 | PARTIAL | Volume, pan, attack, release, soft, space, echo, chorus, warmth, swell, tape, EQ, expression curve, transpose of regions | engine: Curves; page: E2E-06 | effects.py | No vibrato or articulation control |
| INS-05 | P2 | PARTIAL | Own sound presets. VST3 hosting | page: E2E-06 | ui/app.js | No articulation switching and no SoundFont import |
| ARR-01 | P0 | PASS | All track actions, several solos at once, copies share nothing | page: tracks; engine: test_gain_pan_mute_solo | ui/app.js | Nothing |
| ARR-02 | P0 | PASS | Move, copy, cut, paste, split, join, trim, repeat. A note over a cut ends there, and joining makes it whole again. Trimming hides, never deletes | page: E2E-04; edit: splitting, trimming | ui/edit.js, ui/app.js | Nothing |
| ARR-03 | P0 | PASS | Zoom, scroll, ruler, cycle bar, one playhead for both editors. Bar numbers only move the playhead | page: E2E-07, bar numbers, E2E-17 | ui/app.js | Nothing |
| ARR-04 | P1 | PARTIAL | Markers, colours, low rows, lock, groups, fit, zoom at the mouse | page: tracks | ui/app.js | Typing a bar number to jump there; the Library cannot be made wider |
| ARR-05 | P2 | PARTIAL | Recordings as ambience tracks with fades and volume curves | page: E2E-06 | ambience.py | No free audio regions, crossfades or trimming |
| EDT-01 | P0 | PASS | Pointer, pencil, move, resize, note names, hearing a note while editing | page: E2E-01, notes | ui/app.js | Nothing |
| EDT-02 | P0 | PASS | Box selection, moving 100 notes, clipboard, transpose that refuses to pass the edge | page: notes; edit: transposing | ui/app.js, ui/edit.js | Nothing |
| EDT-03 | P0 | PASS | All divisions with triplets and dots, automatic grid, strength, lengths | edit: quantize; page: quantize | ui/edit.js | Nothing |
| EDT-04 | P0 | PASS | 1 to 127, survives saving and MIDI, changes loudness | edit: velocities; engine: test_harder_is_louder, test_every_velocity_survives | ui/edit.js | Nothing |
| EDT-05 | P1 | PASS | Velocity lane, growing and fading, humanise, notes of other tracks, in key | page: notes; edit: ramp | ui/app.js | Nothing |
| EDT-06 | P1 | PASS | Backwards, upside down, stretch, connect, doubles, chord names | edit: reverse twice, stretch | ui/edit.js, ui/suggest.js | Nothing |
| EDT-07 | P2 | PARTIAL | Exact start, length and pitch of one note | page: notes | ui/app.js | Step entry and controller lanes |
| KEY-01 | P0 | PASS | 20 to 240 BPM, any meter. Tempo never moves notes; the key never rewrites them | page: E2E-05 | ui/app.js | Nothing |
| KEY-02 | P1 | PASS | 12 scales with the right notes in all 12 keys, flats where they belong | edit: every scale | ui/edit.js, compose.py | Nothing |
| KEY-03 | P1 | PASS | Naming the key, moving the song and moving notes into the key are three separate actions | page: E2E-05 | ui/app.js | Nothing |
| KEY-04 | P1 | PASS | Chord names, inversions by bass note, palettes, progressions with borrowed chords. "Close to" when unsure | edit: progressions | ui/chords.js | Nothing |
| KEY-05 | P2 | PARTIAL | Tempo curves agree in ruler, click, MIDI and export | engine: Time, Midi; page: E2E-10 | tempo.py | No change of meter or key inside a song |
| GEN-01 | P1 | PASS | Auto chord, Add strings and Suggest a part all write ordinary notes | page: E2E-03 | ui/suggest.js | Nothing |
| GEN-02 | P1 | PASS | Follows melody, chords, rests and out-of-key notes; small steps between voices; no semitone rub with the melody | edit: held voices, second melody | ui/parts.js | How musical it is needs ears |
| GEN-03 | P1 | PASS | Seven kinds and a free idea, on a new track | edit: every kind makes a difference | ui/parts.js | Nothing |
| GEN-04 | P1 | PASS | Density, harmony, movement, register, sound, place, seed. Each changes the notes | edit: every knob | ui/parts.js | Nothing |
| GEN-05 | P1 | PASS | Listen, another one, keep, cancel. Keeping is one undo step | page: E2E-03 | ui/suggest.js | Nothing |
| ATM-01 | P1 | PASS | Real effects per track, saved and heard at once | engine: Curves, Mixing | effects.py | Listening |
| ATM-02 | P1 | PASS | Presets only turn the knobs, with undo | page: E2E-06 | ui/app.js | Nothing |
| ATM-03 | P1 | PASS | Recordings with volume, fades and loops without a gap | engine: Loops | ambience.py | Listening |
| ATM-04 | P2 | PARTIAL | Space, echo, chorus, tape, EQ, own presets | engine: Curves | effects.py | No shared space for several tracks |
| AUT-01 | P1 | PASS | Loudness, pan, space and softness curves: exact, straight, smooth, jump | engine: Curves; page: E2E-06 | ui/app.js, sound.py | Nothing |
| AUT-02 | P1 | PASS | The loudness curve is apart from velocity and shapes long notes. In the middle of a curve the level is right | engine: test_the_middle_of_a_curve_is_right | sound.py | Nothing |
| AUT-03 | P2 | PARTIAL | Tempo curves | engine: Time | tempo.py | Vibrato and pitch |
| MIX-01 | P0 | PASS | -6.02 dB at half volume, silence when muted or panned away, never above -1 dBFS and always finite | engine: Mixing | sound.py, polish.py | Nothing |
| MIX-02 | P1 | PASS | Mixer with peak meters after volume and pan, clip light, visible limiter, and Balance for a melody that drowns | page: E2E-07, Balance; engine: extremes, Balance | ui/mixer.js, ui/finish.js, sound.py | Nothing |
| MIX-03 | P2 | PARTIAL | EQ, echo, space, width, glue | engine: Mixing | effects.py | No switch to bypass all effects of a track |
| PLY-01 | P0 | PASS | Space, start, end, seek. The song rings out at the end | page: E2E-01, E2E-07 | ui/audio.js | Nothing |
| PLY-02 | P0 | PASS | Notes are placed on exact samples, apart from what the screen does | engine: Loops; song: PLY and EXP | sound.py | Nothing |
| PLY-03 | P0 | PASS | Seeking lands inside the rendered sound, so held notes and curves are exactly right | page: E2E-07; engine: test_a_held_note_joins | ui/audio.js | Nothing |
| PLY-04 | P0 | PASS | A cycle is exactly its beats long; notes ring over the seam | engine: Loops | sound.py | Nothing |
| PLY-05 | P0 | IMPLEMENTED_UNVERIFIED | Silence everything, clean change of song. Audio restarts by itself after an interruption | page: E2E-07 | ui/audio.js | Pulling out real headphones was not tried |
| PLY-06 | P0 | PASS | Click with accents, own loudness, count-in; never exported | page: the metronome | ui/audio.js | Nothing |
| PLY-07 | P1 | PASS | Changes are swapped in while the song plays on | page: E2E-07 | ui/audio.js | Nothing |
| IO-01 | P0 | PASS | MIDI 0 and 1 with tempo, meter, key, pedal, volume and drums. Damaged files are explained | engine: Midi; page: E2E-10; muse: test_drums_in_midi_files | midi.py | Nothing |
| IO-02 | P1 | PASS | Keyboard piano with octave, strength, no repeats, released on losing focus | page: E2E-16 | ui/input.js | Nothing |
| IO-03 | P2 | IMPLEMENTED_UNVERIFIED | MIDI keyboards, pedal, recording, count-in, unplugging | page: E2E-16 with made-up MIDI messages | ui/input.js | No real MIDI keyboard was here. Step recording is missing |
| IO-04 | P2 | PARTIAL | WAV and other recordings as ambience, original untouched | server: Carrying | ambience.py | As ambience only, not as freely placed regions |
| IO-05 | P3 | DEFERRED | Microphone recording | Nothing | – | Optional in the directive |
| EXP-01 | P0 | PASS | Song or cycle, from a copy, with progress, Stop and a question before replacing. A failure leaves no file | server: Exporting; page: E2E-12 | server.py | Nothing |
| EXP-02 | P0 | PASS | 44.1, 48, 96 kHz; 16, 24 (dithered) and 32 bit. Quiet tail kept, silence removed | engine: Files | sound.py | Nothing |
| EXP-03 | P0 | PASS | Notes, velocities, tempo, meter, pedal and programs come back the same | engine: Midi | midi.py | Read back by Continuum's own reader and MuseScore's importer only |
| EXP-04 | P1 | PASS | Exact length, loop points in the WAV, end rings into start | engine: Loops, Files; page: E2E-12 | sound.py | Nothing |
| EXP-05 | P1 | PASS | Real OGG, FLAC and MP3 encoders, decoded again to check | engine: test_ogg_flac_mp3 | sound.py | MP3 is not for loops, and the export says so |
| EXP-06 | P2 | PASS | Tracks of the same length, before the finish of the whole song, and the export says so | page: E2E-12 and 13; server: Exporting | server.py | Nothing |
| EXP-07 | P2 | PASS | .continuum package, several kinds at once, Godot steps in the README | server: Carrying | server.py, README.md | The Godot steps were not run in Godot |
| UND-01 | P0 | PASS | Every kind of change; one drag is one step | page: random edits, E2E-04 | ui/app.js | Nothing |
| UND-02 | P0 | PASS | New change ends redo, no empty steps, 300 steps at most, Saved follows the saved version | page: notes, E2E-08 | ui/app.js | Nothing |
| UND-03 | P0 | PASS | Escape takes a drag back; stopped exports and refused suggestions leave nothing | page: notes, E2E-03, E2E-12 | ui/app.js | Nothing |
| UX-01 | P0 | PASS | Same look. Everything fits from small windows to high DPI | page: E2E-17 | ui/index.html, ui/style.css | Nothing |
| UX-02 | P0 | PASS | All the listed shortcuts, and none while typing text | page: E2E-17 | ui/app.js | Nothing |
| UX-03 | P1 | PASS | F1 list, tooltips, reduced motion, state shown by more than colour | page: a person can go without a mouse | ui/files.js | Nothing |
| UX-04 | P2 | PARTIAL | Settings are kept apart from songs | server: test_settings | server.py | Shortcuts cannot be changed |
| PER-01 | P0 | PASS | Drawing 10,000 notes takes 1.2 ms; one change 2.8 ms; audio does not wait for drawing | stress: PER-03 and 04 | ui/app.js | Nothing |
| PER-02 | P0 | PARTIAL | Follows the Windows output and resumes after an interruption | – | ui/audio.js | No device list inside Continuum: choose the output in Windows. Edge names devices only with microphone permission |
| PER-03 | P1 | PASS | See the test report | stress | tests/stress.py | Nothing |
| PER-04 | P1 | PASS | 16 tracks, 10,240 notes | stress | tests/stress.py | Hours of playing were not tried |
| PER-05 | P2 | PASS | Rendering and export run beside the page, kept by content, can be stopped | page: E2E-12; server: test_stop | sound.py | Nothing |
| OPT-01 | P3 | IMPLEMENTED_UNVERIFIED | VST3 instruments and effects can be hosted | – | vst.py | No plugin was here to try. Not planned now: notation, sample editing |

## Limits

| What | Range |
|---|---|
| Tempo | 20 to 240 BPM, in quarter notes, also in 6/8 |
| Pitch, velocity | 0 to 127, 1 to 127 |
| Volume, pan | 0 to 2 (100 is as written), -1 to 1 |
| Tracks, length | 64, 15 minutes |
| Undo | 300 steps, fewer in very large songs |

## Decisions

- Saved songs carry `"format": 2`. Songs from before open unchanged and get the number at the next save.
- Muse Sounds are found through Muse Hub's own list. Instruments chosen earlier (`violins-muse` and so on) still work. Their parts are played once more, because an earlier version could mix up violins, violas and cellos that played the same phrase.
- Muse Sounds and VST plugins are not in a `.continuum` package; a missing one keeps its name and its notes.
- Balance is a button, never automatic. It moves only the volumes: supporting melodies to 5 dB, bass 6 dB and chords 7 dB under the main melody, and all of them together to 1 dB under it.
- Pressing play starts where the playhead is, and stopping leaves it there.

## Next

1. Unplug and change headphones while a song plays, then record with a real MIDI keyboard and pedal.
2. Listen to a whole export, once as a song and once as a loop.
3. Add a change of meter inside a song (KEY-05), then rain, sea and fire recordings (INS-03).
