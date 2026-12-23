#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Build the independent ESP32-C3 browser tools. Use a fresh directory without whitespace.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
avr="$here/../../avr-toolchain"
test "$#" = 2 || { echo "Usage: bash $0 wasm|sdk WORKDIR" >&2; exit 2; }
mkdir -p "$2"
T=$(cd "$2" && pwd)
[[ "$T" != *[[:space:]]* ]] || { echo 'Choose a path without spaces' >&2; exit 2; }
cd "$T"
mkdir -p out
fetch() {
  local name=$1 hash=$2 url=$3
  if [[ ! -f "$name" ]]; then
    curl -fsSL --retry 2 -o "$name.part" "$url"
    echo "$hash  $name.part" | shasum -a 256 -c -
    mv "$name.part" "$name"
  else
    echo "$hash  $name" | shasum -a 256 -c -
  fi
}

wasm() {
  # Reuse the pinned GNU and Emscripten inputs in an offline RISC-V build.
  mkdir -p recipe sources
  cp "$avr/sources.lock" recipe/
  while read -r name hash url; do
    case "$name" in
      gcc|binutils|gmp|mpfr|mpc) fetch "sources/$hash" "$hash" "$url" ;;
    esac
  done < recipe/sources.lock
  sed 's/--target=avr/--target=riscv32-unknown-elf/;s/gcc_options=(/gcc_options=(--disable-multilib --with-arch=rv32imc --with-abi=ilp32 /' \
    "$avr/common.sh" > recipe/common.sh
  sed 's/avr-as/riscv-as/g;s/avr-ld/riscv-ld/g;s/sINITIAL_MEMORY=32MB/sINITIAL_MEMORY=64MB/g;s/sINITIAL_MEMORY=4MB -sSTACK_SIZE=512KB/sINITIAL_MEMORY=16MB -sSTACK_SIZE=2MB/g' \
    "$avr/wasm.sh" > recipe/wasm.sh
  grep -q -- '--target=riscv32-unknown-elf' recipe/common.sh
  docker build -t circuitroom-c3-local:emsdk - < "$avr/Dockerfile"
  docker run --rm --network none --security-opt=no-new-privileges --memory=8g \
    --mount "type=bind,src=$T/recipe,dst=/recipe,readonly" \
    --mount "type=bind,src=$T/sources,dst=/inputs,readonly" \
    --mount "type=bind,src=$T/out,dst=/out" \
    circuitroom-c3-local:emsdk bash /recipe/wasm.sh
}

sdk() {
  local release=https://github.com/espressif
  local cc=$release/crosstool-NG/releases/download/esp-14.4.0_20261030/riscv32-esp-elf-14.4.0_20261030
  local tool=$release/esptool/releases/download/v5.3.1/esptool-v5.3.1
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64)
      fetch esp-rv32.tgz 27d341d5383630b124557fd5c4fc457fd046b953edea54d631bbd87027e2909f "$cc-aarch64-apple-darwin.tar.gz"
      fetch esptool_py.tgz f63f7203d88cfe4c17aea34d6cf82769458ce204e49a05816c6384c2d299e6ca "$tool-macos-arm64.tar.gz" ;;
    Linux-x86_64)
      fetch esp-rv32.tgz 704a4b1e3c3c5c027105ed4846694d417ab32ea67e0d5a82350bb461662f1569 "$cc-x86_64-linux-gnu.tar.gz"
      fetch esptool_py.tgz e9cc641f8e4a0b644b52836d7a6b59f3c6d3261213c5ccc41f8f3c3035d06aa4 "$tool-linux-amd64.tar.gz" ;;
    *) echo 'Unsupported SDK host' >&2; exit 2 ;;
  esac
  local core=$release/arduino-esp32/releases/download/3.3.13
  fetch core.zip 291aad293e0b3e94a02de0df17f0fbd8c37e79d6c1312c8b33873155f279ba5c "$core/esp32-core-3.3.13.zip"
  fetch esp32c3-libs.zip 77171dcbf0b1999f5d429a040f72a6c9f34e819d890c3236e2035fdfd2fd0973 "$core/esp32c3-libs-3.3.13.zip"
  unzip -qo core.zip
  unzip -qo esp32c3-libs.zip
  tar -xzf esp-rv32.tgz
  tar -xzf esptool_py.tgz
  python3 "$here/prepare.py" "$T"
}

case "$1" in
  wasm) wasm ;;
  sdk) sdk ;;
  *) echo 'Choose wasm or sdk' >&2; exit 2 ;;
esac
