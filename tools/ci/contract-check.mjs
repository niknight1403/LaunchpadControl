#!/usr/bin/env node
/**
 * contract-check.mjs — der Schnittstellen-Vertrag zwischen TS-Control-Plane und
 * C++-Realtime-Core, maschinell geprüft.
 *
 * Warum das existiert: `AudioCommand.hpp`, `OboeAudioEngine.hpp`, `JsiAudioBindings.cpp`
 * und `src/engine/types.ts` beschreiben dieselbe Schnittstelle an vier Stellen. Vier
 * Kopien derselben Wahrheit driften. Eine stille Drift ist der schlimmste Fehler in
 * diesem Projekt: sie kompiliert, sie testet grün und sie klingt falsch (falscher
 * Stem stumm, FX-Parameter am falschen Slot, Deck 4 adressiert Speicher von Deck 1).
 *
 * Dieses Skript vergleicht die Zahlen und Namen aus beiden Welten und schlägt fehl,
 * sobald eine Seite ohne die andere geändert wurde.
 *
 * Läuft ohne Android-SDK, ohne npm-Pakete: nur node stdlib.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const cppDir = 'android/app/src/main/cpp';
const engineHpp = read(`${cppDir}/OboeAudioEngine.hpp`);
const commandHpp = read(`${cppDir}/AudioCommand.hpp`);
const bindingsCpp = read(`${cppDir}/JsiAudioBindings.cpp`);
const typesTs = read('src/engine/types.ts');

let passed = 0;
const failures = [];

function ok(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

/** constexpr int kName = 42; aus einer C++-Datei lesen. */
function cppInt(source, name) {
  const m = source.match(new RegExp(`constexpr\\s+int(?:32_t)?\\s+${name}\\s*=\\s*(\\d+)\\s*;`));
  return m ? Number(m[1]) : null;
}

/** export const NAME = 4; aus TS lesen (auch einfache Produkte wie 8 * 8). */
function tsInt(source, name) {
  const m = source.match(new RegExp(`export const ${name}\\s*=\\s*([^;]+);`));
  if (!m) return null;
  const expr = m[1].trim();
  if (/^\d+$/.test(expr)) return Number(expr);
  // GRID_SIZE * GRID_SIZE → über bereits gelesene Konstanten auflösen.
  const product = expr.split('*').map((part) => {
    const key = part.trim();
    if (/^\d+$/.test(key)) return Number(key);
    return tsInt(source, key);
  });
  if (product.some((v) => v === null || Number.isNaN(v))) return null;
  return product.reduce((a, b) => a * b, 1);
}

/** enum-Körper als Name→Wert-Map (nur explizit zugewiesene Werte). */
function enumBody(source, name) {
  const m = source.match(new RegExp(`enum(?:\\s+class)?\\s+${name}\\s*(?::[^{]*)?\\{([\\s\\S]*?)\\}`));
  if (!m) return null;
  const body = m[1];
  const out = new Map();
  for (const line of body.split(',')) {
    const pair = line.match(/([A-Za-z_]\w*)\s*=\s*(-?\d+)/);
    if (pair) out.set(pair[1], Number(pair[2]));
  }
  return out;
}

section('Grenzen zwischen den Welten (Größen)');
const kMaxDecks = cppInt(commandHpp, 'kMaxDecks');
const kStemsPerVoice = cppInt(commandHpp, 'kStemsPerVoice');
const kClipSlots = cppInt(commandHpp, 'kClipSlots');
const kPadsPerDeck = cppInt(engineHpp, 'kPadsPerDeck');
const deckCount = tsInt(typesTs, 'DECK_COUNT');
const gridSize = tsInt(typesTs, 'GRID_SIZE');
const padCount = tsInt(typesTs, 'PAD_COUNT');
const stemCount = (typesTs.match(/export const STEM_IDS[^=]*=\s*\[([^\]]*)\]/)?.[1] ?? '')
  .split(',')
  .filter((s) => s.trim().length > 0).length;

ok('C++ kMaxDecks ist lesbar', kMaxDecks !== null);
ok('TS DECK_COUNT ist lesbar', deckCount !== null);
ok('Deck-Anzahl stimmt überein', kMaxDecks === deckCount, `C++ ${kMaxDecks} vs TS ${deckCount}`);
ok(
  'Stem-Anzahl stimmt überein',
  kStemsPerVoice === stemCount,
  `C++ kStemsPerVoice ${kStemsPerVoice} vs TS STEM_IDS ${stemCount}`,
);
ok('Pad-Raster ist 8x8', kPadsPerDeck !== null && gridSize === kPadsPerDeck, `C++ ${kPadsPerDeck} vs TS ${gridSize}`);
ok('PAD_COUNT ist GRID_SIZE^2', padCount === gridSize * gridSize, `${padCount} vs ${gridSize}x${gridSize}`);
ok('Clip-Slots sind positiv', kClipSlots !== null && kClipSlots > 0, String(kClipSlots));

section('FX-Slots (Index ist der Vertrag, nicht der Name)');
const cppFx = enumBody(commandHpp, 'FxSlot');
const tsFx = enumBody(typesTs, 'FxParam');
ok('C++ FxSlot ist lesbar', cppFx !== null);
ok('TS FxParam ist lesbar', tsFx !== null);
if (cppFx && tsFx) {
  const normalize = (name) => name.replace(/^k/, '').toLowerCase();
  const cppByIndex = new Map([...cppFx.entries()].map(([name, index]) => [index, normalize(name)]));
  const tsByIndex = new Map([...tsFx.entries()].map(([name, index]) => [index, name.toLowerCase()]));
  ok('FX-Slot-Anzahl stimmt überein', cppByIndex.size === tsByIndex.size, `C++ ${cppByIndex.size} vs TS ${tsByIndex.size}`);
  for (const [index, cppName] of cppByIndex) {
    ok(
      `FX-Slot ${index} heißt auf beiden Seiten "${cppName}"`,
      tsByIndex.get(index) === cppName,
      `C++ "${cppName}" vs TS "${tsByIndex.get(index) ?? 'fehlt'}"`,
    );
  }
}

section('Command- und Event-Codes');
const cppCommands = enumBody(commandHpp, 'CommandType');
const cppEvents = enumBody(commandHpp, 'EventType');
ok('CommandType ist lesbar', cppCommands !== null && cppCommands.size > 0);
ok('EventType ist lesbar', cppEvents !== null && cppEvents.size > 0);
if (cppCommands) {
  const codes = [...cppCommands.values()];
  ok('Command-Codes sind eindeutig', new Set(codes).size === codes.length, codes.join(','));
  ok('kNone bleibt 0', cppCommands.get('kNone') === 0, String(cppCommands.get('kNone')));
}
if (cppEvents) {
  const codes = [...cppEvents.values()];
  ok('Event-Codes sind eindeutig', new Set(codes).size === codes.length, codes.join(','));
  ok('Event-Codes sind positiv', codes.every((c) => c > 0), codes.join(','));
}

section('JSI-Oberfläche gegen TS-Interface');
const jsNamesRaw = bindingsCpp.match(/for \(const char\* key :\s*\{([\s\S]*?)\}\)\s*\{/)?.[1] ?? '';
const jsNames = [...jsNamesRaw.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const tsInterfaceBody = typesTs.match(/export interface NativeAudioCore\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
const tsMethods = [...tsInterfaceBody.matchAll(/^\s{2}([A-Za-z_]\w*)\s*\(/gm)].map((m) => m[1]);

ok('JSI-Methodenliste ist lesbar', jsNames.length > 10, `${jsNames.length} Namen`);
ok('TS-Interface ist lesbar', tsMethods.length > 10, `${tsMethods.length} Methoden`);
for (const name of tsMethods) {
  ok(`JSI exportiert "${name}"`, jsNames.includes(name), 'im HostObject nicht deklariert');
}
for (const name of jsNames) {
  ok(`TS deklariert "${name}"`, tsMethods.includes(name), 'im Interface nicht deklariert');
}

section('Realtime-Versprechen im Header');
ok(
  'AudioCallback dokumentiert Allokationsfreiheit',
  /callback never allocates|no allocation/i.test(engineHpp),
  'Kommentar zum Realtime-Vertrag fehlt',
);
ok(
  'Command-Ring ist SPSC',
  /single-producer \/ single-consumer/i.test(read(`${cppDir}/LockFreeRingBuffer.hpp`)),
  'Ring-Buffer-Vertrag fehlt',
);

console.log('');
if (failures.length > 0) {
  console.log(`${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(`  - ${f}`);
  console.log('\nDer Schnittstellen-Vertrag ist gebrochen. Beide Seiten anfassen, nicht eine.');
  process.exit(1);
}
console.log(`${passed} passed, 0 failed — Schnittstellen-Vertrag intakt`);
