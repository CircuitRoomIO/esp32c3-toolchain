# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Recompile the Arduino library in a separate tree, keeping the original build intact."""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys


def relink(build, core, dest, demonstrate):
    dest.mkdir()
    tool, = build.glob('esptool-*/esptool')
    for path in ('esp32c3-libs', 'riscv32-esp-elf', tool.parent.name):
        shutil.copytree(build / path, dest / path, symlinks=True)
    # Copy only the core and board files, never any native objects from the old build.
    arduino = dest / 'esp32-core-3.3.13'
    shutil.copytree(core, arduino)
    if demonstrate:
        path = arduino / 'cores/esp32/esp32-hal-gpio.c'
        source = path.read_text()
        line = 'gpio_set_level((gpio_num_t)pin, val);'
        if source.count(line) != 1:
            raise ValueError('Unexpected GPIO implementation')
        path.write_text(source.replace(line, '// Local relink test: invert only GPIO6.\n    '
                                      'gpio_set_level((gpio_num_t)pin, pin == 6 ? !val : val);'))
    subprocess.run([sys.executable, Path(__file__).with_name('prepare.py'), dest], check=True)
    if demonstrate and (dest / 'native/libs/core.a').read_bytes() == (build / 'native/libs/core.a').read_bytes():
        raise ValueError('The replacement library was not included')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('build', type=Path)
    parser.add_argument('core', type=Path)
    parser.add_argument('dest', type=Path)
    parser.add_argument('--demonstrate', action='store_true')
    args = parser.parse_args()
    relink(args.build.resolve(), args.core.resolve(), args.dest.resolve(), args.demonstrate)
