// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// ESP32-C3 Arduino profile only. Keep the two mapped segments aligned with
// their virtual addresses modulo 64 KiB. See the esptool image format.
const PAGE = 65536;
const PARTITION = 0x140000;
const digest = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

function sections(elf) {
  const view = new DataView(elf.buffer, elf.byteOffset, elf.length);
  const u32 = n => view.getUint32(n, true);
  const u16 = n => view.getUint16(n, true);
  if (elf.length < 52 || u32(0) !== 0x464c457f || u16(4) !== 0x0101 ||
      u16(16) !== 2 || u16(18) !== 243 || u16(46) !== 40)
    throw Error('Expected a 32-bit RISC-V executable');
  const start = u32(32), end = start + 40 * u16(48);
  if (end > elf.length) throw Error('Truncated section table');
  const segments = [];
  for (let p = start; p < end; p += 40) {
    const addr = u32(p + 12), offset = u32(p + 16), size = u32(p + 20);
    if (!size || !(u32(p + 8) & 2) || u32(p + 4) === 8) continue; // not loaded or BSS
    if (offset + size > elf.length || size > PARTITION) throw Error('Invalid ELF section');
    segments.push({ addr, bytes: elf.subarray(offset, offset + size) });
  }
  return { entry: u32(24), segments: segments.sort((a, b) => a.addr - b.addr) };
}

export async function flashImage(elf, boot) {
  const { entry, segments } = sections(elf);
  const regions = [
    [0x3c000000, 0x3c800000], [0x42000000, 0x42800000], // DROM, IROM
    [0x3fc80000, 0x3fce0000], [0x40380000, 0x403e0000], [0x50000000, 0x50002000],
  ];
  if (boot.length !== PAGE || boot[0] !== 0xe9 || boot[12] !== 5 || boot[13] !== 0 ||
      entry < 0x40380000 || entry >= 0x403e0000) throw Error('Unexpected ESP32-C3 boot layout');
  const flash = new Uint8Array(PAGE + PARTITION);
  flash.set(boot);
  const app = flash.subarray(PAGE);
  const view = new DataView(app.buffer, PAGE);
  app.set([0xe9, 0, 2, 0x2f, 0, 0, 0, 0, 0xee, 0, 0, 0, 5, 0, 0, 0, 0, 255, 255, 0, 0, 0, 0, 1]);
  view.setUint32(4, entry, true);
  let pos = 24, checksum = 0xef, count = 0;
  function emit(addr, data) {
    const padded = (data.length + 3) & ~3;
    if (pos + 8 + padded + 48 > PARTITION) throw Error('Application exceeds partition');
    view.setUint32(pos, addr, true);
    view.setUint32(pos + 4, padded, true);
    app.set(data, pos + 8);
    for (const byte of data) checksum ^= byte;
    pos += 8 + padded;
    app[1]++;
  }
  for (const [i, [lo, hi]] of regions.entries()) {
    const parts = segments.filter(s => s.addr >= lo && s.addr + s.bytes.length <= hi);
    if (!parts.length) throw Error('Missing ESP32-C3 memory region');
    count += parts.length;
    const addr = parts[0].addr, last = parts.at(-1);
    const length = last.addr + last.bytes.length - addr;
    if (length > PARTITION) throw Error('Oversized memory region');
    const data = new Uint8Array(length);
    let next = addr;
    for (const s of parts) {
      if (s.addr < next) throw Error('Overlapping ELF sections');
      data.set(s.bytes, s.addr - addr);
      next = s.addr + s.bytes.length;
    }
    if (i === 0) {
      if (length < 0xb0 || (addr % PAGE) !== 32 || new DataView(data.buffer).getUint32(0, true) !== 0xabcd5432)
        throw Error('Invalid application descriptor');
      data.set(await digest(elf), 0x90);
    }
    if (i === 1 && (pos + 8) % PAGE !== addr % PAGE) {
      emit(0, new Uint8Array((addr - pos - 16) & (PAGE - 1)));
    }
    emit(addr, data);
  }
  if (!segments.some(s => s.addr <= entry && entry < s.addr + s.bytes.length))
    throw Error('Entry point outside loaded code');
  if (count !== segments.length) throw Error('Unsupported load address');
  pos |= 15;
  app[pos++] = checksum;
  app.set(await digest(app.subarray(0, pos)), pos);
  return flash.slice(0, PAGE + pos + 32);
}
