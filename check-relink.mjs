// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Standalone Chromium test. Only the Arduino library changes between runs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const { chromium } = createRequire(import.meta.url)('@playwright/test');
const [, , runtime, replacement] = process.argv;
assert.ok(runtime && replacement, 'Usage: node check-relink.mjs RUNTIME CHANGED_SDK');
const browser = await chromium.launch();
try {
  for (const changed of [false, true]) {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://c3.invalid') return route.abort();
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<title>C3</title>' });
      const name = url.pathname.slice(1);
      if (!/^[\w.-]+\.(js|mjs|wasm|bin)$/.test(name)) return route.abort();
      const path = changed && name === 'sdk.bin' ? replacement : resolve(runtime, name);
      return route.fulfill({ path, contentType: name.endsWith('.wasm') ? 'application/wasm'
        : name === 'sdk.bin' ? 'application/octet-stream' : 'text/javascript' });
    });
    await page.goto('https://c3.invalid/');
    const level = await page.evaluate(async () => {
      const [{ default: init, WasmEmulator }, image] = await Promise.all([
        import('/esp_emu.js'),
        new Promise((ok, fail) => {
          const worker = new Worker('/compile.worker.mjs', { type: 'module' });
          const timeout = setTimeout(() => fail(Error('Compilation timeout')), 60000);
          worker.onmessage = ({ data }) => {
            clearTimeout(timeout);
            worker.terminate();
            if (data.error) fail(Error(data.error));
            else ok(data.image);
          };
          worker.onerror = e => fail(Error(e.message));
          worker.postMessage('void setup(){ pinMode(6, OUTPUT); digitalWrite(6, HIGH); }\nvoid loop(){ delay(10); }');
        }),
      ]);
      await init();
      const cpu = new WasmEmulator('esp32c3');
      cpu.load_default_rom();
      cpu.set_boot_from_rom(true);
      cpu.load_firmware(image);
      for (let i = 0; i < 1000; i++) {
        cpu.run_until(1000 * cpu.cycles_per_us());
        if (cpu.faulted()) throw Error('Boot failed');
      }
      if (!(cpu.gpio_state()[2] & 64)) throw Error('GPIO6 did not become an output');
      return (cpu.read_memory(0x6000403c, 4)[0] >> 6) & 1;
    });
    assert.equal(level, changed ? 0 : 1);
    console.log(changed ? 'Rebuilt Arduino library' : 'Original Arduino library', 'GPIO6 =', level);
    await page.close();
  }
} finally {
  await browser.close();
}
