# Continuum test report

24 December 2026. Windows 11 (26300), AMD processor with 16 threads, Python 3.14.2, Node 24.14.1, Microsoft Edge without a window, MuseScore 4.7.4, 118 Muse Sounds. Sound is made at 44.1 kHz.

The repository had no commits when the audit began, and none were made. There were no tests before it.

## Commands and results

Run from the project folder.

| Command | Passed | Failed | Skipped |
|---|---|---|---|
| `.venv\Scripts\python -m unittest tests.test_engine` | 34 | 0 | 0 |
| `.venv\Scripts\python -m unittest tests.test_server` | 18 | 0 | 0 |
| `.venv\Scripts\python -m unittest tests.test_muse` | 12 | 0 | 0 |
| `node --test tests/edit.test.js` | 16 | 0 | 0 |
| `node --test tests/page.test.js` | 24 | 0 | 0 |
| `node --test tests/song.test.js` | 4 | 0 | 0 |
| `node --test tests/stress.test.js` | 2 | 0 | 0 |
| **All** | **110** | **0** | **0** |

`python -m tests.stress` measures and has no pass or fail. The Muse tests that need MuseScore are skipped on a computer without it.
The page tests press real keys and move a real mouse in Edge, on an engine of their own in a temporary folder.

## Scenarios

| ID | Where | Result |
|---|---|---|
| E2E-01, 03 to 07, 10, 14, 17 | page | Pass |
| E2E-02 | song | Pass: 49 bars at 65 BPM are 180.923 s, and the file is the same after reopening |
| E2E-08, 09 | page, server | Pass: also after killing the program and after a failed write |
| E2E-11 | song, engine | Pass |
| E2E-12, 13 | page, engine | Pass: a loop is exactly its beats long, separate tracks have the same length |
| E2E-15 | stress, page | Pass for 25 songs and 300 loop rounds. Not tried for hours |
| E2E-16 | page | Pass with the computer keyboard and made-up MIDI messages. No real MIDI keyboard |
| E2E-18 | page | Pass: the page asks nothing of the internet. The network itself was not switched off |

## Sound, measured

| What | Result |
|---|---|
| What you hear against what you export | Same level within 0.01 dB; the difference is 65 dB below the music |
| Half volume | -6.02 dB |
| Loudest possible song | Never above -1 dBFS, no broken numbers |
| Export loudness of -18 LUFS | Within 0.3 |
| 900 tempo changes | No drift within a millionth of a second |
| Metronome in 6/8 | Clicks within 0.1 ms, accents on 1 and 4 |
| Velocity | Louder on every built-in instrument, and at every step on a Muse violin |

The recorder used for the first line sometimes loses a block when the computer is busy, so each second is lined up by itself and the best one counts.

### Notes heard while editing

A clicked or dragged note used to have one fixed loudness. It now goes through the same path as the song.

| What | Result |
|---|---|
| Dragged note against the same note in the song, recorded | Within 1.5 dB: piano, strings and flute |
| Every built-in instrument, soft and hard | Within 1 dB |
| Muse violin and Soft Piano | Within 3 dB |

### Muse Sounds without waiting

| What | Result |
|---|---|
| First sound of a part that was never played | 0.4 to 0.7 s |
| MuseScore's own version takes over | 6 to 8 s, in the background |
| Sound after one more note | 0.4 to 0.5 s |

### Noises in the piano

| What | Before | After |
|---|---|---|
| Hiss that follows the note, from F5 up | 20 to 28 dB under it | at least 36 dB under it |
| Knock of the key, built-in piano, F5 to C6 | 14 to 17 dB under the note | 24 to 27 dB |
| Knock of the key, Muse Soft Piano, C5 to C6 | 5 to 14 dB under the note | 18 to 27 dB |
| Clack of a key let go at 6.5 s, F5 to A5 | Nearly as loud as the note | Gone |

### A melody that drowned

Measured on a copy of a real song with 18 tracks, all at volume 100. The violin with the main melody was 14 dB under everything else together. The fader only reaches 6 dB, so turning it up could not help: held instruments begin about 13 dB softer than piano, harp and bells.

| | Before | After Balance |
|---|---|---|
| Melody against all others together | -14.3 dB | +1.0 dB |
| Whole song | -16.6 LUFS | -19.1 LUFS |

## Speed

| What | Result | Target |
|---|---|---|
| Engine ready, then page ready | 0.65 s, 0.52 s | under 3 s |
| Open a song of 10,000 notes | 0.04 to 0.11 s | under 2 s |
| Draw both editors | 1.2 ms, 1.6 ms at worst (95 %) | – |
| One change, with undo | 2.8 ms | – |
| Render 16 tracks, 10,240 notes, 439 s of music | 18.4 s, 24 times faster than real time | faster than real time |
| Master, then WAV of 24 bit | 0.36 s, 0.80 s | – |
| Memory of the page, 25 songs opened and closed | 27.7 to 28.0 MB, elements stay at 950 | no growth |
| Balance on 18 tracks | 17 s when nothing was rendered yet | – |

## Not checked

- Listening. Nobody judged how the sounds, suggestions, balance or loops sound.
- A real MIDI keyboard or pedal, and VST3 plugins.
- Unplugging headphones or changing the output while playing.
- Exported loops inside Godot.
- Full disk and other computers.
