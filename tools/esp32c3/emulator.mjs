// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function emulatorAssets(base) {
  function asset(name, hash) {
    const data = readFileSync(resolve(base, 'esp-emu-1.6.0-wasm/www/pkg', name));
    assert.equal(createHash('sha256').update(data).digest('hex'), hash, 'Unexpected ESP-EMU 1.6.0 asset ' + name);
    return data;
  }
  const glue = asset('esp_emu.js', 'dc5a37b2d5f5027619569488dc2e38ffd68e0f20a80fd2ffce4c3cec1f1f6f2f');
  const wasm = asset('esp_emu_bg.wasm', 'a254c096b60098d23ca346f16eb87f1896b5b33eb557957eb4c6d0187e47d4d5');
  return { glue, wasm };
}
