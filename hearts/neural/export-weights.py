#!/usr/bin/env python3
"""Export compatible HEARTS01 checkpoint weights as a local-file-friendly script."""
import argparse
import base64
import math
import os
from pathlib import Path
import struct
import tempfile

HEADER = struct.Struct('<8s7I3Q')
SCHEMA = (1, 1, 725, 128, 64, 52, 104564)
NP = SCHEMA[-1]
DEFAULT = Path(__file__).resolve().with_name('weights.js')


def export(source, target):
    if source.resolve() == target.resolve():
        raise ValueError('source and destination must differ')
    data = source.read_bytes()
    if len(data) != HEADER.size + 12 * NP:
        raise ValueError('incorrect checkpoint length')
    magic, *fields = HEADER.unpack_from(data)
    if magic != b'HEARTS01' or tuple(fields[:7]) != SCHEMA:
        raise ValueError('incompatible checkpoint header/schema')
    for i, (value,) in enumerate(struct.iter_unpack('<f', data[HEADER.size:])):
        if not math.isfinite(value) or (i >= 2 * NP and value < 0):
            raise ValueError('invalid checkpoint float or Adam second moment')
    payload = b'HEARTSW1' + data[8:HEADER.size + 4 * NP]
    script = 'globalThis.HeartsWeights = "' + base64.b64encode(payload).decode('ascii') + '";\n'
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='ascii', newline='\n', dir=target.parent, delete=False) as out:
            tmp = Path(out.name)
            out.write(script)
        os.replace(tmp, target)
    finally:
        if tmp is not None and tmp.exists():
            tmp.unlink()
    seed, games, steps = fields[7:]
    print(f'{target}: {games} matches, seed={seed}, steps={steps}, {len(payload)} inference bytes')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('checkpoint', type=Path)
    p.add_argument('output', type=Path, nargs='?', default=DEFAULT)
    args = p.parse_args()
    try:
        export(args.checkpoint, args.output)
    except (OSError, ValueError) as exc:
        p.exit(1, f'Export failed: {exc}\n')


if __name__ == '__main__':
    main()
