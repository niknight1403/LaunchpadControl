# Sprint 1.2 — Parallel-Multi-Agenten-Orchestrierung

Master-Agent: Integration & Qualitätskontrolle. Basis: `main` @ `1b2b85a` (1.1.0).
Dieses Dokument ist der Vertrag zwischen neun parallel arbeitenden Feature-Agenten.
Es beschreibt, was jeder Agent besitzt, was er nicht anfassen darf, und wann ein
Branch gemergt werden darf.

## Warum neun Branches und nicht ein großer

Neun Agenten, die gleichzeitig auf `main` schreiben, erzeugen neun Konflikte und
einen Build, den niemand mehr zuordnen kann. Jeder Agent bekommt deshalb genau
einen Branch und genau einen Besitzbereich. Der Master-Agent merged sequenziell und
fährt nach jedem Merge das volle Gate.

## Agenten, Branches, Besitz

| # | Agent | Branch | Besitz (nur hier ändern) |
|---|---|---|---|
| 1 | Build | `feat/build-oboe-gradle` | `android/**/*.gradle*`, `android/gradle.properties`, `CMakeLists.txt`, `proguard-rules.pro`, `tools/ci/validate-native-config.sh` |
| 2 | DSP | `feat/dsp-synth-sampler` | `android/app/src/main/cpp/Synth.hpp`, `Sampler.hpp`, `PluginChain.hpp`, `cpp/tests/dsp_selftest.cpp`, ein Block in `tools/ci/check.sh` |
| 3 | Sync | `feat/sync-link-clock` | `src/sync/**` |
| 4 | MIDI | `feat/midi-matrix-usb` | `src/midi/VelocityCurves.ts`, `Aftertouch.ts`, `HotPlug.ts`, `LedFeedback.ts` |
| 5 | Sequencer | `feat/sequencer-clips-plocks` | `src/sequencer/**`, **alleiniger** Eigentümer von `src/state/schema.ts` |
| 6 | KI | `feat/ai-stems-performer` | `src/agent/Performer.ts`, `StemCache.ts`, `StemSeparator.ts` (Erweiterung) |
| 7 | Design | `feat/ui-cyber-neon` | `src/theme/**`, `src/components/CollapsibleDeck.tsx`, `PerfSurface.tsx` |
| 8 | Quality | `feat/qa-audio-midi-tests` | `src/diagnostics/GlitchDetector.ts`, `MidiJitter.ts`, `StateIntegrity.ts`, `tools/ci/bench*`, `cpp/tests/dsp_bench.cpp` |
| 9 | Release | `feat/release-ci-apk` | `.github/workflows/release-apk.yml`, `scripts/release/**` |

Geteilte Dateien mit genau einem Eigentümer: `scripts/selftest.ts` (jeder Agent
registriert dort nur seine eigenen Imports/Aufrufe), `src/state/schema.ts`
(Sequencer), `tools/ci/check.sh` (DSP fügt einen Block hinzu, Master-Agent
verdrahtet am Ende Contract-Check und Benchmark).

## Globale Regeln (für alle Agenten verbindlich)

1. **Branch-Isolation.** Kein direkter Push auf `main`. Jeder Agent committet nur
   auf seinem Branch.
2. **Schnittstellen-Vertrag.** Die Grenze zwischen TS und C++ ist
   `AudioCommand.hpp` + `JsiAudioBindings.cpp` + `src/engine/types.ts`. Wer eine
   Seite ändert, ändert die andere im selben Commit. Geprüft von
   `tools/ci/contract-check.mjs` (83 Checks, läuft ohne Android-SDK).
3. **Realtime-Regel.** Im Audio-Callback: keine Allokation, kein Mutex, keine
   Exception, kein Log, kein JNI-Aufruf. Alles Variable wird in `start()`/`prepare()`
   dimensioniert. Wer das bricht, bricht den Ruf des Produkts.
4. **Keine Platzhalter.** Keine `TODO`-Stubs, keine nicht-funktionalen Tabs, keine
   Dummy-Rückgaben. Ein Feature ist fertig oder es ist nicht im Branch.
5. **Secrets.** Nur Secret-Referenzen (`${{ secrets.* }}`) und Umgebungsvariablen.
   Keine Keys, keine Keystores, keine Tokens im Repo.
6. **Gate vor Commit.** `bash tools/ci/check.sh` muss grün sein. Baseline ist grün;
   ein roter Branch wird nicht gemergt.

## Quality-Gate (Pflicht vor jedem Merge)

Ein Branch ist abnahmefähig, wenn **alle** Punkte belegt sind:

| Prüfung | Kommando | Nachweis |
|---|---|---|
| Typen (strict, `noUncheckedIndexedAccess`) | `npx tsc -p tools/ci/tsconfig.json` | keine Fehler |
| Logik-Tests | `scripts/selftest.ts` über esbuild | `0 failed`, Anzahl steigt monoton |
| C++-Core (host-kompiliert) | `g++ -Wall -Wextra` + `core_selftest` | warnungsfrei, alle Checks grün |
| C++-DSP (Sprint 1.2) | `dsp_selftest` | warnungsfrei, alle Checks grün |
| Schnittstellen-Vertrag | `node tools/ci/contract-check.mjs` | 0 failed |
| Native-Konfiguration | `tools/ci/validate-native-config.sh` | exit 0 |
| Benchmark-Budget | `tools/ci/bench.sh` | p95 innerhalb `bench-budget.json` |
| Secrets | `git grep -Ei '(api[_-]?key\|token\|secret)\s*=\s*["'"'"'][^"'"'"']+'` | keine Treffer |

**Nicht** durch dieses Gate abgedeckt (ehrlich benannt): ein glitchfreier
Oboe-Stream auf echter Hardware, echtes USB-MIDI gegen ein MK3, zwei Geräte über
echtes WLAN, Thermik über einen zweistündigen Set, und der signierte
`assembleRelease`-Build (braucht Android-SDK + Keystore, läuft auf dem Runner).

## Merge-Reihenfolge

`Build → DSP → Sync → MIDI → Sequencer → KI → Design → Quality → Release`

Begründung der Reihenfolge: Build legt NDK/ABI/CMake fest, gegen das DSP kompiliert.
DSP liefert die Plugin-/Synth-Parameter, die Sync taktet. MIDI adressiert Pads, die
der Sequencer quantisiert. KI setzt auf Sequencer-Patterns und MIDI-Pads auf.
Design ist die Oberfläche über allem. Quality prüft das Ganze. Release baut es.

Nach jedem Merge: volles Gate auf dem Integrationsstand. Rot heißt zurück zum
Agenten, nicht "weiter und später fixen".

## Konflikt-Regeln (die drei wahrscheinlichen)

1. **`scripts/selftest.ts`** — neun Agenten registrieren Tests. Konflikt ist rein
   additiv: beide Import- und beide Aufruf-Zeilen behalten, alphabetisch sortiert.
2. **`src/state/schema.ts`** — nur der Sequencer-Agent erhöht auf v3. KI/Design
   dürfen keine Schema-Felder ergänzen; sie benutzen ihre eigenen Stores.
3. **`tools/ci/check.sh`** — nur der DSP-Agent fügt einen Block hinzu, der
   Master-Agent verdrahtet Contract-Check und Benchmark am Ende. Niemand sonst.

## Stand am Ende dieses Passes

Was in diesem Sprint-Pass tatsächlich gebaut und lokal verifiziert wird, steht im
Abschlussbericht (Chat) und in `docs/RELEASE.md`. Alles, was nur auf einem
GitHub-Runner mit Android-SDK und Keystore laufen kann, wird dort als solches
benannt und nicht als "grün" behauptet.
