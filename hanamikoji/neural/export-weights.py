#!/usr/bin/env python3
"""Export v3 inference weights from an Adam checkpoint or inference binary (no retraining)."""
import argparse
import base64
import math
import os
from pathlib import Path
import struct
import tempfile

IN, H1, H2 = 144, 96, 64
NP = IN * H1 + H1 + H1 * H2 + H2 + H2 + 1
NBYTES = NP * 4
CHECKPOINT_HEADER = struct.Struct('<8s4IQ')
WEIGHT_HEADER = struct.Struct('<8s6I')

def export(source, dest):
    if source.resolve() == dest.resolve():
        raise ValueError('Input checkpoint and output weights must be different files')
    raw = source.read_bytes()
    if len(raw) == CHECKPOINT_HEADER.size + 3 * NBYTES:
        magic, version, n_in, h1, h2, step = CHECKPOINT_HEADER.unpack_from(raw)
        if (magic, version, n_in, h1, h2) != (b'HANA3NET', 1, IN, H1, H2):
            raise ValueError('Incompatible v3 checkpoint header')
        weights = raw[CHECKPOINT_HEADER.size:CHECKPOINT_HEADER.size + NBYTES]
        data = WEIGHT_HEADER.pack(b'HANA3WGT', 1, 1, IN, H1, H2, NP) + weights
        source_info = f'checkpoint step {step}'
    elif len(raw) == WEIGHT_HEADER.size + NBYTES:
        if WEIGHT_HEADER.unpack_from(raw) != (b'HANA3WGT', 1, 1, IN, H1, H2, NP):
            raise ValueError('Incompatible v3 inference header')
        data = raw
        weights = data[WEIGHT_HEADER.size:]
        source_info = 'existing inference weights'
    else:
        raise ValueError('Incorrect v3 checkpoint or inference file length')
    if not all(math.isfinite(x[0]) for x in struct.iter_unpack('<f', weights)):
        raise ValueError('Non-finite network weights')
    if dest.suffix == '.js':
        data = b'globalThis.HanamikojiNeuralWeights = "' + base64.b64encode(data) + b'";\n'
    elif dest.suffix != '.bin':
        raise ValueError('Output must have a .js or .bin extension')
    dest.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as f:
            temp = Path(f.name)
            f.write(data)
        os.replace(temp, dest)
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)
    print(f'{dest}: {len(data)} bytes; {source_info}; {NP} float32 weights')

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('checkpoint', type=Path)
    p.add_argument('output', type=Path, nargs='?', default=Path(__file__).with_name('net3-weights.js'))
    args = p.parse_args()
    try:
        export(args.checkpoint, args.output)
    except (OSError, ValueError) as e:
        p.error(str(e))
