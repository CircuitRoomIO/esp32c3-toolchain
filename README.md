# ESP32-C3 Arduino toolchain for the browser

Build a WebAssembly compiler and a small Arduino-ESP32 SDK for the ESP32-C3. Run a sketch in a separate worker using Espressif's ESP-EMU. The compiler and the emulator work independently of the CircuitRoom editor.

This profile targets digital inputs, outputs and LEDC PWM. It supports a single C++ translation unit of up to 16 KiB, prepends `Arduino.h` and expects `setup()` and `loop()`. Declare functions before use. The test image is for emulation only. It is unsuitable for flashing to a physical board.

## Build and verify

The reference build uses macOS ARM64, Docker with at least 8 GiB, Node.js 22+, Python 3.9+, Bash, curl, shasum, tar and unzip. Use an empty working directory without spaces. Run from the repository root.

```bash
set -e
SRC=$PWD
WORK=$(mktemp -d)
T=$WORK/build
A=$SRC/tools/esp32c3/arduino
bash "$A/build.sh" wasm "$T"
bash "$A/build.sh" sdk "$T"
read -r name sha url < upstream.lock
curl -fsSL "$url" -o "$T/$name"
(cd "$T" && echo "$sha  $name" | shasum -a 256 -c - && tar xzf "$name" esp-emu-1.6.0-wasm/www/pkg)
node "$A/assets.mjs" "$T" "$WORK/runtime"
(cd "$WORK/runtime" && shasum -a 256 -c "$SRC/runtime.sha256")
node --test "$A/image.test.mjs"
```

The build downloads verified upstream archives. The GNU cross-build runs offline in Docker and adapts the shared AVR build scripts to RISC-V. The SDK build compiles the Arduino core and uses the vendor's prebuilt libraries and host tools. `profile.ino` selects dependencies for the linker. The resulting SDK excludes the probe. ESP-EMU is the unmodified upstream browser distribution. The build directory contains private intermediate files. Serve only the twelve verified runtime files, with appropriate licenses, notices and corresponding source.

## Worker interface

Serve the runtime directory from the same origin as your page. Use JavaScript MIME types for `.mjs` and `.js`, and `application/wasm` for `.wasm`. Create one module worker per compilation.

```js
const compiler = new Worker('./runtime/compile.worker.mjs', { type: 'module' });
compiler.onmessage = ({ data }) => {
  compiler.terminate();
  if (data.error) console.error(data.stage, data.error);
  else console.log('Emulated flash image', data.image.byteLength);
};
compiler.postMessage('void setup(){ pinMode(6, OUTPUT); digitalWrite(6, HIGH); } void loop(){ delay(10); }');
```

The result is a Uint8Array. See [check-relink.mjs](check-relink.mjs) for an example that boots the image and reads GPIO6 in Chromium. To test library replacement, install `@playwright/test` and Chromium and use the same shell as above.

```bash
python3 "$A/relink.py" "$T" "$T/esp32-core-3.3.13" "$WORK/changed" --demonstrate
node check-relink.mjs "$WORK/runtime" "$WORK/changed/out/sdk.gz"
```

The original program drives GPIO6 high. The replacement library inverts GPIO6, so the second result should be low. For your own changes, pass a copy of the core source directory and omit `--demonstrate`.

## License

Copyright 2026 CircuitRoom contributors. Original toolchain code is available under the [GNU General Public License](LICENSE), version 3 or any later version (SPDX `GPL-3.0-or-later`), without warranty. Dependencies retain their own licenses. [Third-party notices](THIRD_PARTY.txt) refer to the separate binary distribution, which includes the corresponding source and notices archives. This repository contains the recipe and tests only.
