// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Compare the initialized WASM data, before a CPU starts and installs ROM hooks.
// The caller stages only the hash-verified esp-emu package and reference ELFs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const sha = data => createHash('sha256').update(data).digest('hex');
const revisions = { esp32: 300, esp32c3: 3, esp32c5: 100, esp32c6: 0,
  esp32h2: 0, esp32p4: 300, esp32s3: 0, esp32s31: 0 };

function sections(elf) {
  const offset = elf.readUInt32LE(32);
  const count = elf.readUInt16LE(48);
  assert.equal(elf.readUInt16LE(46), 40);
  const names = elf.readUInt32LE(offset + 40 * elf.readUInt16LE(50) + 16);
  const contents = {};
  for (let i = 1; i < count; i++) {
    const at = offset + 40 * i;
    const nameStart = names + elf.readUInt32LE(at);
    const name = elf.toString('utf8', nameStart, elf.indexOf(0, nameStart));
    const address = elf.readUInt32LE(at + 12);
    const start = elf.readUInt32LE(at + 16);
    const size = elf.readUInt32LE(at + 20);
    const type = elf.readUInt32LE(at + 4);
    // Compare all initialized sections with an address. The two packages
    // represent uninitialized storage, symbol tables and unwind info differently.
    if (!address || !size || type === 8 || name.startsWith('.bss.')) continue;
    assert.ok(start + size <= elf.length);
    const key = name + '@' + address.toString(16);
    assert.ok(!(key in contents));
    contents[key] = sha(elf.subarray(start, start + size));
  }
  assert.ok(Object.keys(contents).some(k => k.startsWith('.text@')));
  return contents;
}

export function compare(memory, root) {
  const magic = Buffer.from([127, 69, 76, 70, 1, 1]);
  const offsets = [];
  for (let i = memory.indexOf(magic); i >= 0; i = memory.indexOf(magic, i + 1)) offsets.push(i);
  assert.equal(offsets.length, Object.keys(revisions).length);
  return Object.entries(revisions).map(([chip, rev], i) => {
    const file = chip + '_rev' + rev + '_rom.elf';
    const reference = readFileSync(resolve(root, file));
    const start = offsets[i];
    const end = start + memory.readUInt32LE(start + 32)
      + memory.readUInt16LE(start + 46) * memory.readUInt16LE(start + 48);
    assert.ok(end <= (offsets[i + 1] ?? memory.length));
    const blob = memory.subarray(start, end);
    const exact = reference.equals(blob);
    if (!exact) {
      assert.ok(chip === 'esp32p4' || chip === 'esp32s31', 'Unexpected ROM revision: ' + chip);
      assert.deepEqual(sections(blob), sections(reference), file);
    }
    return { file, embedded: sha(blob), reference: sha(reference),
      match: exact ? 'identical ELF' : 'initialized addressed sections only' };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(process.argv[2]);
  const { default: init } = await import(pathToFileURL(resolve(root, 'esp_emu.js')));
  const wasm = await init({ module_or_path: readFileSync(resolve(root, 'esp_emu_bg.wasm')) });
  console.log(JSON.stringify(compare(Buffer.from(wasm.memory.buffer), root), null, 2));
}
