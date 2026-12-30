"""
Finds Braille cells in photographs with a small neural network.

The network looks at the photo in overlapping patches and answers two questions
for each spot: is this the centre of a Braille cell, and which of its six dots
are raised? It copes with shadows, bent pages and the uneven spacing of
handwriting, where measuring a regular grid breaks down. It runs on the CPU
through OpenCV, so nothing leaves the computer.

Trained on the Angelina Braille Images Dataset by Ilya Ovodov (CC BY 4.0,
https://github.com/IlyaOvodov/AngelinaDataset) and on generated pages.
"""

import os

import cv2
import numpy as np

MODEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "braille_cells.onnx")
STRIDE = 4
SURE, FAINT = 0.35, 0.2   # certainty needed on its own, and next to other cells
PITCH = 39.0          # distance between cells, in pixels, that the network knows best


def available():
    return os.path.exists(MODEL)


def _even_light(gray):
    g = gray.astype(np.float32)
    mean = cv2.blur(g, (65, 65))
    spread = cv2.blur((g - mean) ** 2, (65, 65))
    return np.clip((g - mean) / np.sqrt(spread + 9.0), -5, 5)


def _run(gray, scale):
    """Cells as rows of x, y (photo pixels), mask, certainty, weakest-dot margin."""
    if abs(scale - 1) < 0.02:
        scale = 1.0
    # A fresh copy each time, because requests can overlap and must not share one
    net = cv2.dnn.readNetFromONNX(MODEL)
    img = gray if scale == 1.0 else cv2.resize(
        gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
    h, w = img.shape
    img = cv2.copyMakeBorder(img, 0, -h % 8, 0, -w % 8, cv2.BORDER_REPLICATE)
    net.setInput(_even_light(img)[None, None])
    out = 1 / (1 + np.exp(-np.clip(net.forward()[0], -30, 30)))
    centre = cv2.GaussianBlur(out[0], (0, 0), 0.6)
    peak = cv2.dilate(centre, np.ones((7, 5), np.uint8))
    ys, xs = np.nonzero((centre == peak) & (out[0] > FAINT))
    rows = []
    for y, x in zip(ys, xs):
        dots = out[1:, max(0, y - 1):y + 2, max(0, x - 1):x + 2].mean(axis=(1, 2))
        mask = sum(1 << i for i in range(6) if dots[i] > 0.5)
        if mask:
            rows.append(((x + 0.5) * STRIDE / scale, (y + 0.5) * STRIDE / scale, mask,
                         float(out[0, y, x]), float(np.abs(dots - 0.5).min() * 2)))
    return np.array(rows, float).reshape(-1, 5)


def _sure(cells):
    return cells[cells[:, 3] > SURE]


def _with_faint(cells, pitch):
    """
    Keep a faint cell when it sits exactly where the next cell on a line should
    be. This recovers single dots, such as the capital sign, in poor light.
    """
    sure = _sure(cells)
    if not len(sure):
        return sure
    keep = cells[:, 3] > SURE
    for i in np.nonzero(~keep)[0]:
        dx, dy = np.abs(sure[:, 0] - cells[i, 0]), np.abs(sure[:, 1] - cells[i, 1])
        keep[i] = np.any((dx > 0.78 * pitch) & (dx < 1.25 * pitch) & (dy < 0.3 * pitch))
    return cells[keep]


def _value(cells):
    return float(np.sum(cells[:, 3] * (0.3 + 0.7 * cells[:, 4]))) if len(cells) else 0.0


def _one_per_place(cells, pitch):
    """
    Two cells cannot overlap. On paper written on both sides, the dents from the
    back show up between the real cells; the clearer cell wins.
    """
    kept = []
    for i in np.argsort(-cells[:, 3] * (0.4 + 0.6 * cells[:, 4])):
        x, y = cells[i, :2]
        if all(abs(x - cells[k, 0]) > 0.62 * pitch or abs(y - cells[k, 1]) > 0.95 * pitch for k in kept):
            kept.append(i)
    return cells[np.sort(kept)]


def _pitch(cells):
    """Usual distance between neighbouring cells on a line."""
    if len(cells) < 3:
        return None
    p = cells[:, :2]
    dx = p[None, :, 0] - p[:, None, 0]
    dy = np.abs(p[None, :, 1] - p[:, None, 1])
    d = np.where((dx > 0) & (dy < 0.5 * dx), dx, np.inf).min(axis=1)
    d = d[np.isfinite(d)]
    return float(np.median(d)) if len(d) >= 2 else None


def find_cells(gray, quick=False):
    """The best set of cells over a range of sizes, and how far apart they are."""
    longest = max(gray.shape)
    best, best_scale = np.zeros((0, 5)), 1.0
    for target in ((1200, 800) if quick else (1250, 850, 1850, 2700, 560)):
        scale = target / longest
        if scale > 3.2:
            continue
        cells = _run(gray, scale)
        if _value(_sure(cells)) > _value(_sure(best)):
            best, best_scale = cells, scale
        pitch = _pitch(_sure(best))
        # Already seen at a comfortable size: no need to try the others
        clear = len(_sure(best)) >= 15 and _value(_sure(best)) > 0.6 * len(_sure(best))
        if clear and pitch and 0.75 < pitch * best_scale / PITCH < 1.35:
            break
    pitch = _pitch(_sure(best))
    if pitch and not quick:
        ideal = min(PITCH / pitch, 3.2, 3400 / longest)
        if not 0.93 < ideal / best_scale < 1.07:
            again = _run(gray, ideal)
            if _value(_sure(again)) >= 0.97 * _value(_sure(best)):
                best = again
                pitch = _pitch(_sure(best)) or pitch
    if not pitch or quick:
        return _sure(best), pitch
    best = _with_faint(_one_per_place(best, pitch), pitch)
    return best, _pitch(best) or pitch


# ─── Which way up? ───────────────────────────────────────────────────────────
_TURNED = [sum(1 << (5 - n) for n in range(6) if mask >> n & 1) for mask in range(64)]


def _upright(cells):
    """
    Every letter uses the top row and only some use the bottom row, so on a page
    that is upside down the bottom row is the fuller one.
    """
    masks = cells[:, 2].astype(int)
    top = np.mean((masks & 0b001001) > 0)
    bottom = np.mean((masks & 0b100100) > 0)
    return top - bottom


def find_page(gray):
    """
    Cells for the page in whichever of the four directions it is lying.
    Returns (cells, pitch, quarter_turns); positions are in the turned photo.
    """
    cells, pitch = find_cells(gray)
    turns = 0
    strength = float(np.mean(cells[:, 3] * cells[:, 4])) if len(cells) else 0.0
    if len(cells) < 12 or strength < 0.55:
        sideways, side_pitch = find_cells(np.rot90(gray).copy())
        if _value(sideways) > 1.3 * _value(cells):
            cells, pitch, turns = sideways, side_pitch, 1
    if len(cells) >= 8 and _upright(cells) < -0.12:
        h, w = gray.shape if turns == 0 else gray.shape[::-1]
        cells = cells.copy()
        cells[:, 0], cells[:, 1] = w - cells[:, 0], h - cells[:, 1]
        cells[:, 2] = [_TURNED[int(m)] for m in cells[:, 2]]
        turns += 2
    return cells, pitch, turns


# ─── Lines and spaces ────────────────────────────────────────────────────────
def lines_of(cells, pitch):
    """
    Group cells into lines by following each line from left to right, so lines
    that slope or bend with the page stay together. Returns lists of
    (row index into cells, number of blank cells before it).
    """
    if not len(cells):
        return []
    pitch = pitch or 40.0
    x, y = cells[:, 0], cells[:, 1]
    dx = x[None] - x[:, None]
    dy = y[None] - y[:, None]
    near = (dx > 0.6 * pitch) & (dx < 1.6 * pitch) & (np.abs(dy) < 0.45 * dx)
    slope = float(np.median(dy[near] / dx[near])) if near.any() else 0.0

    tracks = []
    for i in np.argsort(x - slope * y):
        choice, gap = None, None
        for track in tracks:
            last = track[-1]
            step = x[i] - x[last]
            if step < 0.45 * pitch:
                continue
            back = track[max(0, len(track) - 6)]
            run = x[last] - x[back]
            local = (y[last] - y[back]) / run if run > 2.5 * pitch else slope
            local = 0.6 * local + 0.4 * slope
            miss = abs(y[i] - (y[last] + local * step))
            if miss < pitch * (0.62 + 0.03 * min(step / pitch, 8)) and (gap is None or miss < gap):
                choice, gap = track, miss
        if choice is None:
            tracks.append([i])
        else:
            choice.append(i)

    middle = float(np.median(x))
    tracks.sort(key=lambda t: float(np.mean(y[t] - slope * (x[t] - middle))))
    result = []
    for track in tracks:
        steps = np.diff(x[track])
        usual = steps[(steps > 0.6 * pitch) & (steps < 1.5 * pitch)]
        local = float(np.median(usual)) if len(usual) >= 3 else pitch
        blanks = [0] + [max(0, int(round(s / local - 0.08)) - 1) for s in steps]
        result.append(list(zip(track, blanks)))
    return result
