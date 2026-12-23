# Continuum

![Continuum](continuum/ui/icon.svg)

A small music maker for soft ambient music. You place notes; Continuum plays them with a
human touch, a real piano, strings and a room. It is laid out like GarageBand.

Open `Continuum.bat`. It starts on your songs. Closing the window closes the program.

First time on a new computer, with Python 3.14:

    python -m venv .venv
    .venv\Scripts\pip install -r requirements.txt

## Using it

| To | Do |
|---|---|
| Add notes | Pencil (`2`), click in the piano roll. Drag for a longer note |
| Select, move or resize notes | Pointer (`1`). Dragging empty space only selects |
| Swap tools for a moment | Hold `Ctrl` and click empty space |
| Play from the playhead, or go to the start | `Space`, `Enter` |
| Move freely, off the grid | Hold `Ctrl` while dragging, or turn off Snap to grid (`Ctrl+G`) |
| Zoom | The Zoom sliders, or `Ctrl` + scroll. The Auto grid gets finer as you zoom in |
| Add another instrument | `+` above the tracks, then pick one in the Library |
| Add a MIDI or MuseScore file to this song | `+`, or drop the file on the window |
| Repeat a region | Drag its upper right corner. The lower right corner changes its length |
| Copy a region or notes | `Alt` + drag |
| Loop the song, or a part of it | Cycle (`C`). Drag in the thin bar above the bar numbers to choose the part |
| Silence everything at once | `.` or the crossed-out speaker in the top bar |
| Change many notes | Change notes, in the panel beside the piano roll |
| See every shortcut | `F1` |

Nothing is added unless you ask. Auto chord, Add strings from this part and Suggest a part
all write ordinary notes that you can change or delete.

## Auto chord

Press `+` and choose Auto chord. It listens to your melody and writes one soft chord a bar on its own track.
The names sit under the bar numbers, also while you edit the melody.

- Click a name to choose another chord. The notes change at once.
- Drag the line between two names to make a chord longer or shorter.
- Change, move or add notes under a name and auto turns off for that chord only.
- Green names follow the melody. Yellow ones are yours; press Automatic in the chord's box to give one back.

A plain track can become a chord track too: right-click it and choose Turn into a chord track.

## Suggest a part

Suggest a part listens to your notes and writes a new track beside them: held strings, broken chords, block chords, a low
foundation, a second melody, a drone, a soft pulse, or a new idea in the key. Listen first; the song only changes when you
press Keep it, and `Ctrl+Z` takes it back. Another one gives other notes with the same settings.

## Playing it in

- `Ctrl+K` turns the computer keyboard into a piano. `Z` and `X` change the octave, `C` and `V` how hard it plays.
- A MIDI keyboard works too, with its sustain pedal. Choose one under `...`, MIDI keyboard.
- `R` records onto the selected track. Right-click the metronome for a count-in and its loudness.

## Tracks and markers

- Double-click a track's name to rename it. Right-click a track to colour, lock, group or duplicate it. A locked track cannot be changed by accident.
- `Shift+M` puts a marker at the playhead, such as Intro or Climax.
- `X` opens the mixer. Its meters show the peak after volume and pan. The level of the whole song is also exported; above 0 dB a limiter keeps it under -1 dB.
- If the main melody drowns, choose Main melody under its name and press Balance in the mixer, or right-click the track and choose Bring to the front. It listens to every track and moves only the volumes, which you can change or undo.

## Tempo

Set Tempo to Dynamic in the top bar and the tempo track appears above the others.

- Click in the Tempo row, under a bar, to set the tempo there. The bar numbers only move the playhead.
- Choose how it gets there: jump, straight, smooth, slow start or slow end. Drag the two handles for a curve of your own.
- Drag a point on the tempo track to move it. Add a point here keeps the tempo at a bar, so a curve can begin there.
- Set it back to Fixed to hear the song without the changes. They are kept.

## EQ

The small curve beside the key opens the EQ of the selected track. It changes what you hear at once.

- Auto sets itself from the notes, the instrument and the part a track plays. The other parts make room for the main melody.
- The part is under each track's name. Auto guesses it; choose Main melody, Supporting melody, Chords or Bass to correct it.
- Drag a point to change it. The track then keeps your EQ until you press Auto.
- Double-click an empty spot to add a point, or a point to remove it. Scroll to make the chosen point wider or narrower.

## Snap to key

Right-click a track or region and choose Snap to key. Each note moves to the same step of the scale you pick, so
F in D minor becomes F# in D major. Dreamy is the Lydian scale and uneasy the Phrygian.

## Ambience

Ambience tracks play recordings: birds, a river and wind in a park, or tape hiss. Add your own with the button in the Library; they are kept in `ambience/`.

## Loud and soft

Press `A`, or the zigzag button above the tracks, to draw how loud each track is along the song.

- Click a track to add a point and drag it: up is louder, down is softer. 100 is as written.
- Click a point to type its loudness or shape its curve, the same way as the tempo. Right-click a point to remove it.
- Where the curve is low the notes are also played softer, not only turned down.
- Right-click a track or region for Fade in, Fade out and Suggest loud and soft. They only add points, which you can move.

## Effects and the finished song

Smart Controls (`B`) has the sound of the selected track on the left and the whole song on the right.

- A track has Soft, Space, Echo, Chorus, Warmth, Swell and Tape, and VST3 effects. Dreamy, Old tape and the others are starting points: they only turn the knobs.
- The whole song has Glue, Warmth, Width, Fade in and Fade out. Game, Film and Gentle set them for you.
- Export loudness brings the WAV to a set level. The other settings are also heard while you play.
- With Cycle on, the song's own fades are left out so the loop has no gap.

## Muse Sounds

The Library is sorted by type: piano, strings, woodwinds, brass, drums and so on. Click a type to open or close it.
Sounds marked Muse are played by MuseScore 4 with the Muse Sounds you installed in Muse Hub. All of them are listed, and new ones appear by themselves.

- When you add or change notes you hear them at once, in a quick version made from single keys. MuseScore plays the real part in the background and it takes over by itself, also while the song plays. An export always waits for the real one.
- Clicking a Muse sound lets MuseScore play its keys once, which takes about five seconds. Until then the closest built-in instrument stands in.
- A note you click or drag is heard as the song plays it: with its velocity, the track's volume, knobs, curves and EQ.
- Some sounds only have a few keys, such as toms. Continuum tells you which ones when you press a silent key.
- The played parts are kept in `.cache/muse/` and can be deleted.

## Updating

When the program's files change, an Update button appears. It restarts Continuum and opens the same song again,
unsaved changes included. If the new version cannot start, the old one keeps running.

## Export, and music for a game

Export writes WAV (16, 24 or 32 bit, up to 96 kHz), OGG, FLAC, MP3, each track on its own, and MIDI. MIDI has the notes, not the sound.

For a loop in Godot:

1. Turn on Cycle. The export is then exactly as long as its bars, and its end already rings into its start.
2. Export WAV or OGG. Not MP3, which adds a short silence.
3. Put the file in the Godot project, select it, open the Import tab, turn on Loop and press Reimport. For a WAV, choose Loop Mode Forward; the file also carries its own loop points.
4. For layers that fade in and out in the game, export each track on its own. They all have the same length, so start them together, for example with AudioStreamSynchronized.

## Files

- Opens MuseScore (needs MuseScore 4 installed), MusicXML and MIDI files. Drums in a MIDI file use the GM Kit from Muse Hub.
- Changes are kept every few seconds. If the program stops before you save, the next start offers them back; your saved song is not touched.
- `...`, Save as keeps another version. In your songs, Save as one file to take along makes a `.continuum` file with the song and its recordings. Drop it on the window to open it.
- Songs are saved in `songs/`. Songs removed from the library move to `songs/removed/`.
- Export writes to `out/`.
- If something goes wrong, the details are in `.cache/errors.txt`.

## Where the sounds come from

- Piano: the Kawai grand from the [Versilian Community Sample Library](https://github.com/sgossner/VCSL), CC0.
- Birds, river and wind: [Park Ambiences](https://opengameart.org/content/park-ambiences) by Thimras, CC0.
- Muse Sounds: played by your own MuseScore. They are not part of Continuum; their terms are at [musehub.com/eula](https://www.musehub.com/eula).
- Everything else: MuseScore's MS Basic, MIT. The licence is next to the samples.

VST3 effects are hosted by [pedalboard](https://github.com/spotify/pedalboard), which is GPLv3. That does not affect
music you make, but it matters if you ever give Continuum itself to other people.

## For whoever works on the program

The tests use their own temporary folders and never touch `songs/`. The page tests need Node 22 or newer and Microsoft Edge.

    .venv\Scripts\python -m unittest tests.test_engine tests.test_server tests.test_muse
    node --test tests/edit.test.js tests/page.test.js tests/song.test.js
    node --test tests/stress.test.js
    .venv\Scripts\python -m tests.stress

What was checked, what was not and what is missing is in [docs/CONTINUUM_AUDIT_STATUS.md](docs/CONTINUUM_AUDIT_STATUS.md)
and [docs/CONTINUUM_TEST_REPORT.md](docs/CONTINUUM_TEST_REPORT.md).
