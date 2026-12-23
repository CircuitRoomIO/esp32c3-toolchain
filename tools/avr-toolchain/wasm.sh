#!/bin/bash
# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Cross-build a C++ frontend and three command line tools as worker-only WASM.
source /recipe/common.sh
extract gcc binutils gmp mpfr mpc
export CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++ BUILD_CC=gcc HOST_CC=gcc
export am_cv_ar_has_plugin=no am_cv_ranlib_has_plugin=no
deps=/opt/math
math() {
  local lib=$1
  shift
  emconfigure "$src/$lib/configure" --build="$(gcc -dumpmachine)" --host=wasm32 --prefix="$deps" \
    --enable-static --disable-shared "$@"
  emmake make -j"$jobs"
  emmake make install
}
stage gmp math gmp --disable-assembly
stage mpfr math mpfr --with-gmp="$deps"
stage mpc math mpc --with-gmp="$deps" --with-mpfr="$deps"

# Host probes must still be able to link regular Emscripten test programs.
flags="-Os -DHAVE_PSIGNAL -DCODY_NETWORKING=0 -DELIDE_CODE"
build() {
  emmake make -j"$jobs" -O "CFLAGS=$flags" "CXXFLAGS=$flags" "$@"
}
link="-sMODULARIZE -sENVIRONMENT=worker -sEXPORTED_RUNTIME_METHODS=FS,callMain -sFORCE_FILESYSTEM -sUSE_ZLIB=1 -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=512MB"
emit() {
  local dir=$1 exe=$2 name=$3 budget=$4
  # The first link produced a plain executable. Relink only this program.
  rm -f "$dir/$exe" "$dir/$exe.wasm"
  build -C "$dir" "$exe" CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++ "LDFLAGS=$link $budget"
  install -m644 "$dir/$exe" "/out/$name.js"
  install -m644 "$dir/$exe.wasm" "/out/$name.wasm"
}
frontend() {
  if [[ ! -f Makefile ]]; then
    emconfigure "$src/gcc/configure" "${cross[@]}" "${gcc_options[@]}" --host=wasm32 \
      --build="$(gcc -dumpmachine)" --without-headers --with-gmp="$deps" --with-mpfr="$deps" \
      --with-mpc="$deps" MAKEINFO=missing
  fi
  # Only build the libraries and generators needed by cc1plus. gcov-tool
  # and the GCC process launcher are not used in a browser.
  build all-libiberty all-build-libiberty all-build-libcpp maybe-all-zlib \
    all-libcpp all-libdecnumber all-libbacktrace all-libcody configure-gcc
  # GCC's generated sub-make defaults the generators to the target compiler.
  # Build them explicitly for this container before linking the WASM frontend.
  rm -f gcc/build/*.o
  build -C gcc CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++ CXXFLAGS_FOR_BUILD=-O1 cc1plus
  emit gcc cc1plus cc1plus '-sEXPORT_NAME=createModule -sINITIAL_MEMORY=32MB -sSTACK_SIZE=4MB'
  cp gcc/cc1plus-checksum.cc /out/
}
utilities() {
  if [[ ! -f Makefile ]]; then
    emconfigure "$src/binutils/configure" "${cross[@]}" --host=wasm32 --enable-ld=default \
      --disable-gprof --disable-libdecnumber --disable-readline --disable-gdbserver \
      --enable-deterministic-archives --enable-default-execstack=no
  fi
  build all-binutils all-gas all-ld
  local budget='-sINITIAL_MEMORY=4MB -sSTACK_SIZE=512KB'
  emit gas as-new avr-as "$budget"
  emit ld ld-new avr-ld "$budget"
  emit binutils objcopy objcopy "$budget"
}
stage cxx frontend
stage utils utilities
