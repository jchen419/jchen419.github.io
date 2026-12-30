#!/usr/bin/env python3
"""Export a compatible schema-1 or schema-2 checkpoint for browser inference."""
import argparse
import base64
import math
import os
from pathlib import Path
import struct
import tempfile

HEADER = struct.Struct('<8s7I3Q')
ROOT = Path(__file__).resolve().parent
FORMATS = {
    b'HEARTS01': ((1, 1, 725, 128, 64, 52, 104564), b'HEARTSW1', 'HeartsWeights', ROOT / 'weights.js'),
    b'HEARTS02': ((1, 2, 725, 64, 32, 52, 50321), b'HEARTSW2', 'HeartsWeights2', ROOT / 'weights-v2.js'),
}


def export(source, target=None):
    data = source.read_bytes()
    if len(data) < HEADER.size:
        raise ValueError('incorrect checkpoint length')
    magic, *fields = HEADER.unpack_from(data)
    if magic not in FORMATS or tuple(fields[:7]) != FORMATS[magic][0]:
        raise ValueError('incompatible checkpoint header/schema')
    schema, weight_magic, variable, default = FORMATS[magic]
    np = schema[-1]
    if len(data) != HEADER.size + 12 * np:
        raise ValueError('incorrect checkpoint length')
    target = default if target is None else target
    if source.resolve() == target.resolve():
        raise ValueError('source and destination must differ')
    if any(target.resolve() == spec[3].resolve() for key, spec in FORMATS.items() if key != magic):
        raise ValueError('destination belongs to the other architecture')
    for i, (value,) in enumerate(struct.iter_unpack('<f', data[HEADER.size:])):
        if not math.isfinite(value) or (i >= 2 * np and value < 0):
            raise ValueError('invalid checkpoint float or Adam second moment')
    payload = weight_magic + data[8:HEADER.size + 4 * np]
    script = 'globalThis.' + variable + ' = "' + base64.b64encode(payload).decode('ascii') + '";\n'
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
    print(f'{target}: schema={schema[1]}, {games} matches, seed={seed}, steps={steps}, {len(payload)} inference bytes')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('checkpoint', type=Path)
    p.add_argument('output', type=Path, nargs='?')
    args = p.parse_args()
    try:
        export(args.checkpoint, args.output)
    except (OSError, ValueError) as exc:
        p.exit(1, f'Export failed: {exc}\n')


if __name__ == '__main__':
    main()
