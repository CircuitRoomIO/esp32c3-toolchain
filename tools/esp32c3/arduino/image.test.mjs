// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { flashImage } from './image.mjs';

const page = 65536;
const hash = data => createHash('sha256').update(data).digest();
const boot = Buffer.alloc(page);
boot[0] = 0xe9;
boot[12] = 5;

// Minimal ELF32, including a hole between IRAM sections and a BSS section.
function fixture() {
  const elf = Buffer.alloc(1024);
  elf.set([0x7f, 69, 76, 70, 1, 1]);
  elf.writeUInt16LE(2, 16);
  elf.writeUInt16LE(243, 18);
  elf.writeUInt32LE(0x40380000, 24);
  elf.writeUInt32LE(52, 32);
  elf.writeUInt16LE(40, 46);
  elf.writeUInt16LE(7, 48);
  for (const [i, addr] of [0x40380008, 0x40380000, 0x3c030020, 0x3fc81000,
    0x42000020, 0x50000000, 0x3fc82000].entries()) {
    const p = 52 + i * 40;
    elf.writeUInt32LE(i === 6 ? 8 : 1, p + 4);
    elf.writeUInt32LE(2, p + 8);
    elf.writeUInt32LE(addr, p + 12);
    elf.writeUInt32LE(i === 2 ? 512 : 400 + i * 4, p + 16);
    elf.writeUInt32LE(i === 2 ? 256 : 4, p + 20);
    elf[400 + i * 4] = i + 1;
  }
  elf.writeUInt32LE(0xabcd5432, 512);
  return elf;
}

test('C3 ROM image preserves boot, aligns mapped segments, fills holes and validates both digests', async () => {
  const elf = fixture();
  const flash = Buffer.from(await flashImage(elf, boot));
  assert.deepEqual(flash.subarray(0, page), boot);
  const app = flash.subarray(page);
  assert.equal(app.length % 16, 0);
  assert.equal(app.readUInt32LE(4), 0x40380000);
  assert.equal(app.readUInt16LE(12), 5);
  assert.deepEqual(app.subarray(32 + 0x90, 32 + 0xb0), hash(elf));
  assert.deepEqual(app.subarray(-32), hash(app.subarray(0, -32)));
  const loaded = [];
  let pos = 24, checksum = 0xef;
  for (let i = 0; i < app[1]; i++) {
    const address = app.readUInt32LE(pos), size = app.readUInt32LE(pos + 4);
    pos += 8;
    const bytes = app.subarray(pos, pos + size);
    if (address === 0x42000020 || address === 0x3c030020) assert.equal(pos % page, address % page);
    if (address === 0x40380000) assert.deepEqual([...bytes], [2,0,0,0, 0,0,0,0, 1,0,0,0]);
    for (const b of bytes) checksum ^= b;
    loaded.push(address);
    pos += size;
  }
  assert.deepEqual(loaded, [0x3c030020, 0, 0x42000020, 0x3fc81000, 0x40380000, 0x50000000]);
  assert.equal(app.at(-33), checksum);
});

for (const [name, offset, value, message] of [
  ['wrong CPU', 18, 83, /RISC-V/],
  ['truncated table', 32, 950, /Truncated/],
  ['invalid offset', 52 + 16, 1023, /Invalid ELF section/],
  ['overlapping sections', 52 + 12, 0x40380003, /Overlapping/],
  ['missing region', 52 + 5 * 40 + 4, 8, /Missing/],
  ['unexpected address', 52 + 12, 0x20000000, /Unsupported/],
  ['wrong descriptor', 512, 0, /descriptor/],
  ['entry point outside code', 24, 0x40381000, /Entry point/],
]) {
  test('rejects ' + name, async () => {
    const elf = fixture();
    elf.writeUInt32LE(value, offset);
    await assert.rejects(flashImage(elf, boot), message);
  });
}

test('rejects an incomplete bootloader or a different chip', async () => {
  await assert.rejects(flashImage(fixture(), boot.subarray(1)), /boot layout/);
  const wrong = Buffer.from(boot);
  wrong[12]++;
  await assert.rejects(flashImage(fixture(), wrong), /boot layout/);
});
