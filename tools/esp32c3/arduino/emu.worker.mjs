// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
import init, { WasmEmulator } from './esp_emu.js';

const ready = init();
let cpu;
let fraction = 0;
let levels = 0, outputs = 0;
let committed;
const Z = 3;

self.onmessage = ({ data }) => {
  ready.then(() => advance(data)).catch(error => {
    // Surface initialization failures and emulation traps to the editor.
    setTimeout(() => { throw error; });
  });
};

function advance({ image, numbers, gpio, duration, connected }) {
  if (image) {
    cpu = new WasmEmulator('esp32c3');
    cpu.load_default_rom();
    cpu.set_boot_from_rom(true);
    cpu.load_firmware(image);
    committed = new Uint8Array(numbers.length).fill(Z);
  }
  const width = numbers.length;
  // A fresh build or a topology change can leave the old output in the simulator.
  if (committed.some((value, slot) => value !== gpio[slot])) {
    return postMessage({ duration: 0, offsets: Uint32Array.of(0), pins: committed });
  }
  for (const [slot, pin] of numbers.entries()) {
    const input = gpio[width + slot] & 3;
    // ESP-EMU keeps an external pad override. Driving a floating LED or
    // servo net low during boot would mask its later GPIO/LEDC output.
    if ((connected & (1 << slot)) && input <= 1 && !(outputs & (1 << pin)))
      cpu.gpio_set_input(pin, input === 1);
  }

  // Probe pad levels (GPIO_IN) rather than the GPIO output latch: LEDC also
  // drives the matrix. Carry sub-microsecond circuit steps across requests.
  const offsets = [], pins = [];
  let elapsed = 0;
  while (elapsed < duration) {
    const step = Math.min(duration - elapsed, 1000 - fraction);
    elapsed += step;
    fraction += step;
    if (fraction < 1000) break;
    fraction = 0;
    cpu.run_until(cpu.cycles_per_us());
    if (cpu.faulted()) throw Error('ESP32-C3 fault');
    const enable = cpu.gpio_state()[2];
    const pad = cpu.read_memory(0x6000403c, 4);
    const high = (pad[0] | pad[1] << 8 | pad[2] << 16) & enable;
    const changed = (enable ^ outputs) | (high ^ levels);
    if (!changed) continue;
    outputs = enable;
    levels = high;
    let mask = 0;
    for (const [slot, pin] of numbers.entries()) if (changed & (1 << pin)) mask |= 1 << slot;
    if (!mask) continue;
    offsets.push(elapsed);
    for (const [slot, pin] of numbers.entries()) committed[slot] = enable & (1 << pin) ? high >> pin & 1 : Z;
    pins.push(...committed);
    if (mask & connected) break; // Let the circuit settle before sampling the next inputs.
    if (offsets.length > 512) return postMessage(null);
  }
  postMessage({ duration: elapsed, offsets: Uint32Array.from(offsets), pins: Uint8Array.from(pins) });
}
