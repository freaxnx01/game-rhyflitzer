"""Map Madness Heightmap (.mmh).

MMH1: "MMH1" | uint32 LE header length | header JSON | float32 LE heights.
MMH2 (#2166): "MMH2" | uint32 LE header length | header JSON | low byte plane (w*h uint8)
| high byte plane (w*h uint8). Heights are centimetres, encoded row-major as int16 deltas
(column 0 against the cell above, else against the left neighbour), split into the two byte
planes so gzip/Brotli compress the mostly-small deltas well. NaN cells (the backdrop's play-area
hole) are listed in the header as flat row-major runs `holes: [[start, count], ...]`; the planes
carry a delta of 0 there. See docs/superpowers/specs/2026-12-16-terrain-mmh2-design.md.
"""
from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import numpy as np

CM_I32_LIMIT = 2**31
DELTA_I16_LIMIT = 32767


def _pack_header(header: dict) -> bytes:
    hj = json.dumps(header, separators=(",", ":")).encode()
    return hj + b" " * ((-(8 + len(hj))) % 4)             # keep the data 4-byte aligned


def _forward_fill_1d(valid: np.ndarray, values: np.ndarray) -> np.ndarray:
    """`values` where `valid`; else carried forward from the previous valid entry; leading invalid -> 0."""
    idx = np.where(valid, np.arange(valid.size), -1)
    np.maximum.accumulate(idx, out=idx)
    return np.where(idx >= 0, values[np.clip(idx, 0, None)], 0)


def _runs_from_mask(mask_flat: np.ndarray) -> list[list[int]]:
    idx = np.flatnonzero(mask_flat)
    if idx.size == 0:
        return []
    breaks = np.flatnonzero(np.diff(idx) != 1)
    starts = np.concatenate(([idx[0]], idx[breaks + 1]))
    ends = np.concatenate((idx[breaks], [idx[-1]]))
    return [[int(s), int(e - s + 1)] for s, e in zip(starts, ends)]


def _encode_mmh2(heights: np.ndarray) -> tuple[np.ndarray, list[list[int]]]:
    h, w = heights.shape
    nan_mask = np.isnan(heights)
    cm = np.where(nan_mask, 0, np.rint(heights.astype(np.float64) * 100)).astype(np.int64)
    if np.any(np.abs(cm) >= CM_I32_LIMIT):
        raise ValueError("height out of range for MMH2 (int32 centimetres)")

    valid = ~nan_mask
    filled = cm.copy()
    filled[:, 0] = _forward_fill_1d(valid[:, 0], cm[:, 0])
    valid_mat = valid.copy()
    valid_mat[:, 0] = True                                 # column 0 is now resolved
    idx_row = np.where(valid_mat, np.broadcast_to(np.arange(w), (h, w)), -1).copy()
    np.maximum.accumulate(idx_row, axis=1, out=idx_row)
    filled = filled[np.arange(h)[:, None], idx_row]

    deltas = np.empty((h, w), dtype=np.int64)
    deltas[:, 0] = np.diff(filled[:, 0], prepend=0)
    deltas[:, 1:] = filled[:, 1:] - filled[:, :-1]
    if np.any(np.abs(deltas) > DELTA_I16_LIMIT):
        raise ValueError("delta out of range for MMH2 (int16)")

    holes = _runs_from_mask(nan_mask.reshape(-1))
    return deltas.reshape(-1).astype(np.int16), holes


def _decode_mmh2(lo: np.ndarray, hi: np.ndarray, w: int, h: int, holes) -> np.ndarray:
    u16 = lo.astype(np.uint16) | (hi.astype(np.uint16) << 8)
    d = u16.astype(np.int16).astype(np.int64).reshape(h, w)
    cm = np.empty((h, w), dtype=np.int64)
    cm[:, 0] = np.cumsum(d[:, 0])
    cm[:, 1:] = cm[:, :1] + np.cumsum(d[:, 1:], axis=1)
    heights = (cm.astype(np.float64) / 100.0).astype(np.float32)
    flat = heights.reshape(-1)
    for start, count in holes or []:
        flat[start:start + count] = np.nan
    return heights


def write_mmh(path: Path, header: dict, heights: np.ndarray, fmt: str = "MMH1") -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if fmt == "MMH1":
        hj = _pack_header(header)
        payload = heights.astype("<f4").tobytes()
    elif fmt == "MMH2":
        deltas, holes = _encode_mmh2(heights)
        hdr2 = {**header, "format": "MMH2"}
        if holes:
            hdr2["holes"] = holes
        hj = _pack_header(hdr2)
        u16 = deltas.view(np.uint16)
        payload = (u16 & 0xFF).astype(np.uint8).tobytes() + ((u16 >> 8) & 0xFF).astype(np.uint8).tobytes()
    else:
        raise ValueError(f"unknown .mmh format {fmt!r}")
    with open(path, "wb") as f:
        f.write(fmt.encode())
        f.write(struct.pack("<I", len(hj)))
        f.write(hj)
        f.write(payload)
    print(f"wrote {path} ({path.stat().st_size / 1e6:.1f} MB), heights {header.get('min', 0):.1f} .. "
          f"{header.get('max', 0):.1f} m above base", file=sys.stderr, flush=True)


def read_mmh(path: Path):
    buf = Path(path).read_bytes()
    magic = buf[:4]
    if magic not in (b"MMH1", b"MMH2"):
        raise ValueError(f"{path}: not a Map Madness heightmap (MMH1/MMH2)")
    n = struct.unpack("<I", buf[4:8])[0]
    hdr = json.loads(buf[8:8 + n])
    w, h = hdr["w"], hdr["h"]
    if magic == b"MMH1":
        heights = np.frombuffer(buf, "<f4", count=w * h, offset=8 + n).reshape(h, w)
    else:
        lo = np.frombuffer(buf, np.uint8, count=w * h, offset=8 + n)
        hi = np.frombuffer(buf, np.uint8, count=w * h, offset=8 + n + w * h)
        heights = _decode_mmh2(lo, hi, w, h, hdr.get("holes"))
    return hdr, heights


def convert(src: Path, dst: Path) -> None:
    """Re-encode src (either format) as MMH2 at dst; re-converting an MMH2 file gives identical bytes."""
    hdr, heights = read_mmh(src)
    write_mmh(dst, hdr, heights, fmt="MMH2")


def sample(hdr: dict, heights: np.ndarray, x: float, z: float) -> float:
    fx = (x - hdr["x0"]) / hdr["step"]
    fz = (z - hdr["z0"]) / hdr["step"]
    i = int(np.clip(np.floor(fx), 0, hdr["w"] - 2)); j = int(np.clip(np.floor(fz), 0, hdr["h"] - 2))
    tx = float(np.clip(fx - i, 0, 1)); tz = float(np.clip(fz - j, 0, 1))
    a, b = heights[j, i], heights[j, i + 1]
    c, d = heights[j + 1, i], heights[j + 1, i + 1]
    return float((a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz)


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "convert":
        convert(Path(sys.argv[2]), Path(sys.argv[3]))
    else:
        print("usage: python mmh.py convert SRC DST", file=sys.stderr)
        sys.exit(1)
