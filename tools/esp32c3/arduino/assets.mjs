// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Standalone assembly. Only these twelve files are needed by the two workers.
import { emulatorAssets } from '../emulator.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function toolFiles(base, esp = base) {
  const files = new Map();
  for (const name of ['compile.worker.mjs', 'image.mjs']) {
    files.set('/' + name, readFileSync(new URL(name, import.meta.url)));
  }
  const { glue, wasm } = emulatorAssets(esp);
  files.set('/esp_emu.js', glue);
  files.set('/esp_emu_bg.wasm', wasm);
  for (const name of ['cc1plus', 'riscv-as', 'riscv-ld']) {
    const loader = readFileSync(resolve(base, 'out', name + '.js'), 'utf8');
    files.set('/' + name + '.js', loader + '\nexport default ' + (name === 'cc1plus' ? 'createModule' : 'Module') + ';\n');
    files.set('/' + name + '.wasm', readFileSync(resolve(base, 'out', name + '.wasm')));
  }
  files.set('/sdk.bin', readFileSync(resolve(base, 'out/sdk.gz')));
  files.set('/emu.worker.mjs', readFileSync(new URL('emu.worker.mjs', import.meta.url)));
  return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , base, dir, esp = base] = process.argv;
  if (!base || !dir) throw Error('Usage: node assets.mjs BUILD DEST [EMULATOR]');
  const files = toolFiles(base, esp);
  mkdirSync(dir);
  for (const [path, data] of files) writeFileSync(resolve(dir, path.slice(1)), data);
}
