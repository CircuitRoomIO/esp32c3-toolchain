# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Helpers for a fresh, offline container. Never run these on a developer host.
set -euo pipefail
test "$PWD" = /work && test -d /inputs && test -d /out || exit 2
export LC_ALL=C TZ=UTC SOURCE_DATE_EPOCH=1704067200
jobs=$(nproc)
if ((jobs > 9)); then jobs=9; fi
src=/work/src
mkdir -p "$src"
extract() {
  local name hash url
  while read -r name hash url; do
    [[ " $* " == *" $name "* ]] || continue
    if [[ ! -e "$src/$name" ]]; then
      echo "$hash  /inputs/$hash" | sha256sum --check
      mkdir "$src/$name.tmp"
      tar -xf "/inputs/$hash" --strip-components=1 -C "$src/$name.tmp"
      mv "$src/$name.tmp" "$src/$name"
    fi
  done < /recipe/sources.lock
}
stage() {
  local dir=/work/$1
  shift
  if [[ ! -e "$dir/.done" ]]; then
    echo "== $dir =="
    mkdir -p "$dir"
    (cd "$dir"; "$@"; touch .done)
  fi
}
cross=(--target=avr --disable-nls --disable-werror --disable-gdb --disable-sim --disable-gprofng)
gcc_options=(--enable-languages=c,c++ --disable-lto --disable-bootstrap --disable-shared
  --disable-libssp --disable-libgomp --disable-libstdcxx --disable-threads)
