"""
Reads printed or embossed six-dot Braille from an image.

    image -> find round dots -> straighten -> fit the Braille grid -> cells -> text

Braille has a fixed geometry: three rows and two columns of evenly spaced dots,
with cells repeating at a constant pitch (about 2.4 times the dot spacing). The
reader measures that grid from the page itself and then decides which position
each dot fills. Gaps are never judged on their own, so a letter with only a
left column cannot be split from, or merged with, its neighbours.

If the dots do not fit a Braille grid, the result is empty and a warning says so.
"""

import base64
import math

import cv2
import numpy as np

from ueb_decoder import UNKNOWN, decode_lines, to_unicode

MAX_SIDE = 2400           # larger photos are scaled down before processing
MIN_FIT = 0.70            # below this the dots are not treated as Braille
MIN_CONFIDENCE = 0.70     # below this, no text is better than wrong text
MIN_DOTS = 5
MAX_DOTS = 6000


# ─── 1. Finding dots ─────────────────────────────────────────────────────────
def _round_blobs(mask, min_r, max_r):
    """Centres and radii of filled, roughly circular shapes in a binary mask."""
    count, _, stats, centres = cv2.connectedComponentsWithStats(mask, connectivity=8)
    if count <= 1:
        return np.zeros((0, 3))
    x, y, w, h, area = (stats[1:, k].astype(float) for k in range(5))
    centres = centres[1:]
    longest, shortest = np.maximum(w, h), np.minimum(w, h)
    # A filled disc covers pi/4 of its bounding box; a ring or a letter covers less.
    fill = area / (w * h)
    radius = np.sqrt(area / math.pi)
    height, width = mask.shape
    keep = (
        (radius >= min_r) & (radius <= max_r)
        & (longest <= 1.7 * shortest + 1)
        & (fill > 0.58)
        & (x > 0) & (y > 0) & (x + w < width) & (y + h < height)
    )
    return np.column_stack([centres[keep], radius[keep]])


def _similar_sizes(blobs):
    """Braille dots on one page are all the same size; drop specks and shapes."""
    if len(blobs) < 3:
        return blobs
    # Weight by area so that a few thousand specks cannot outvote the real dots
    order = np.argsort(blobs[:, 2])
    radii = blobs[order, 2]
    weights = np.cumsum(radii ** 2)
    typical = radii[np.searchsorted(weights, weights[-1] / 2)]
    best, best_count = typical, 0
    for candidate in np.unique(np.round(radii, 1)):
        inside = np.sum((radii > candidate * 0.7) & (radii < candidate * 1.4))
        value = inside * candidate
        if value > best_count:
            best, best_count = candidate, value
    masks = []
    for centre in {float(best), float(typical)}:
        masks.append(blobs[(blobs[:, 2] > centre * 0.62) & (blobs[:, 2] < centre * 1.5)])
    return max(masks, key=len)


def _candidate_dot_sets(gray):
    """
    Dots may be dark on light, light on dark, or raised with a highlight and a
    shadow. Try each reading; the grid fit later decides which one is Braille.
    """
    height, width = gray.shape
    max_r = max(6.0, min(height, width) * 0.09)
    sets = []

    def add(name, mask, min_r=1.6):
        for iterations in (0, 1):
            m = mask if iterations == 0 else cv2.morphologyEx(
                mask, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
            blobs = _similar_sizes(_round_blobs(m, min_r, max_r))
            if 1 <= len(blobs) <= MAX_DOTS:
                sets.append((name, blobs))

    noise = float(np.median(np.abs(cv2.Laplacian(gray, cv2.CV_32F)))) / 4.0
    levels = [gray] if noise < 0.6 else []
    levels += [cv2.GaussianBlur(gray, (0, 0), s) for s in ((1.0, 2.2) if noise < 4 else (1.6, 3.0))]

    for smooth in levels:
        # Whole-page threshold: best for clean print
        _, dark = cv2.threshold(smooth, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
        add("dark", dark)
        add("light", 255 - dark)
        # Local threshold: copes with shadows and uneven light
        for fraction in (0.04, 0.10):
            size = max(9, int(min(height, width) * fraction)) | 1
            background = cv2.blur(smooth, (size, size))
            difference = smooth.astype(np.float32) - background.astype(np.float32)
            limit = max(6.0, 1.6 * float(np.std(difference)))
            add("dark", (difference < -limit).astype(np.uint8) * 255)
            add("light", (difference > limit).astype(np.uint8) * 255)

    # Raised dots: look for round bumps of light or shadow at several sizes
    small = gray.astype(np.float32)
    for sigma in (3.0, 4.5, 6.5, 9.0, 13.0):
        if sigma * 8 > min(height, width):
            break
        bump = cv2.GaussianBlur(small, (0, 0), sigma) - cv2.GaussianBlur(small, (0, 0), sigma * 1.6)
        for sign, name in ((1, "light"), (-1, "dark")):
            response = bump * sign
            limit = max(1.2, 0.35 * float(np.percentile(response, 99.7)))
            add(name, (response > limit).astype(np.uint8) * 255, min_r=2.0)
    return sets


# ─── 2. Straightening and measuring the grid ─────────────────────────────────
def _rotate(points, degrees):
    a = math.radians(degrees)
    c, s = math.cos(a), math.sin(a)
    return points @ np.array([[c, -s], [s, c]])


def _nearest(points, k=4):
    """Distances from each point to its k nearest neighbours."""
    n = len(points)
    k = min(k, n - 1)
    rows = []
    for start in range(0, n, 500):
        block = points[start:start + 500]
        d = np.hypot(block[:, None, 0] - points[None, :, 0], block[:, None, 1] - points[None, :, 1])
        rows.append(np.sort(d, axis=1)[:, 1:k + 1])
    return np.vstack(rows)


def _spacing_candidates(points, radius):
    """Likely distances between neighbouring dots, most common first."""
    if len(points) <= 12:
        # Too few dots for a "most common" distance: consider every pair
        pairs = _nearest(points, len(points)).ravel()
        options = np.unique(np.round(np.concatenate([pairs, pairs / math.sqrt(2), pairs / 2]), 1))
        options = options[(options > 1.9 * radius) & (options < 7 * radius)]
        distinct = []
        for v in options:
            if not distinct or v > 1.03 * distinct[-1]:
                distinct.append(float(v))
        return distinct[:24] or [radius * 3.3]
    near = _nearest(points).ravel()
    near = near[(near > 1.9 * radius) & (near < 9 * radius)]
    if near.size == 0:
        return [radius * 3.3]
    found, pool = [], near
    while pool.size and len(found) < 4:
        counts = [np.sum(np.abs(pool - v) < 0.08 * v) for v in np.unique(np.round(pool, 1))]
        v = np.unique(np.round(pool, 1))[int(np.argmax(counts))]
        group = pool[np.abs(pool - v) < 0.08 * v]
        if len(found) and len(group) < 0.08 * near.size:
            break
        found.append(float(np.median(group)))
        pool = pool[np.abs(pool - v) >= 0.12 * v]
    # A sparse word may only show the diagonal (1.41) or double (2.0) distance
    extra = [v / f for v in found[:2] for f in (math.sqrt(2), 2.0) if v / f > 1.9 * radius]
    return found + extra


def _tilt(points, spacing):
    """The angle at which the dots line up into the sharpest rows."""
    if len(points) < 5:
        return 0.0
    centred = points - points.mean(axis=0)
    span = np.ptp(centred[:, 0]) + np.ptp(centred[:, 1]) + 1

    def sharpness(angle):
        y = _rotate(centred, angle)[:, 1]
        bin_size = spacing * 0.22
        total = 0.0
        for shift in (0.0, 0.5):
            counts = np.bincount(np.floor((y - y.min()) / bin_size + shift).astype(int))
            total += float(np.sum(counts.astype(float) ** 2))
        return total

    best = max(np.arange(-20, 20.01, 0.5), key=lambda a: (sharpness(a), -abs(a)))
    if sharpness(best) < 1.08 * sharpness(0.0):
        best = 0.0
    step = max(0.05, math.degrees(0.1 * spacing / span))
    fine = best + np.linspace(-0.6, 0.6, 2 * max(4, int(math.ceil(0.6 / step))) + 1)
    scores = np.array([sharpness(a) for a in fine])
    top = fine[scores >= scores.max() - 1e-9]
    if best == 0.0 and top.min() <= 0.0 <= top.max():
        return 0.0
    return float(top[np.argmin(np.abs(top - np.median(top)))])


def _group(values, gap):
    """Split sorted-able 1-D values wherever neighbours are further apart than gap."""
    order = np.argsort(values)
    groups, current = [], [order[0]]
    for a, b in zip(order[:-1], order[1:]):
        if values[b] - values[a] > gap:
            groups.append(np.array(current))
            current = []
        current.append(b)
    groups.append(np.array(current))
    return groups


def _split_lines(points, spacing):
    """
    Group dots into text lines and give each dot a row 0-2. Every letter has a
    dot in the top row, so the first row of dots in a line is the top row.
    Returns (lines, unexplained) where a line is a list of (index, row, error).
    """
    groups = _group(points[:, 1], 0.42 * spacing)
    rows = [(float(np.median(points[g, 1])), g) for g in groups]
    lines, i = [], 0
    while i < len(rows):
        top = rows[i][0]
        line = []
        while i < len(rows) and rows[i][0] - top < 2.45 * spacing:
            for index in rows[i][1]:
                offset = (points[index, 1] - top) / spacing
                row = min(2, max(0, int(round(offset))))
                line.append((int(index), row, abs(offset - row)))
            i += 1
        lines.append(line)
    return lines


# Letters always use the left column, so a cell with only a right column is
# possible (the capital sign, for example) but less likely.
LONE_RIGHT = 0.55


def _fit_columns(xs, spacing, pitch):
    """
    Assign each column of dots to (cell number, left/right side). Works along the
    line from one column to the next, so small drifts in a photo do not add up.
    Returns (average cost, [(cell, side)], errors).
    """
    n = len(xs)
    cost = np.full((n, 2), np.inf)
    back = [[None, None] for _ in range(n)]
    cost[0] = [0.0, LONE_RIGHT]
    scale = 0.17 * spacing

    def error(gap, expected):
        return min(((gap - expected) / scale) ** 2, 9.0)

    for i in range(1, n):
        gap = xs[i] - xs[i - 1]
        for side in (0, 1):
            for prev in (0, 1):
                base = cost[i - 1, prev]
                shift = (side - prev) * spacing
                if prev == 0 and side == 1:
                    options = [0] + ([max(1, int(round((gap - shift) / pitch)))])
                else:
                    options = [max(1, int(round((gap - shift) / pitch)))]
                for step in options:
                    e = error(gap, step * pitch + shift)
                    total = base + e + (LONE_RIGHT if side == 1 and step > 0 else 0.0)
                    if total < cost[i, side]:
                        cost[i, side] = total
                        back[i][side] = (prev, step, e)
    side = int(np.argmin(cost[-1]))
    total = float(cost[-1, side])
    path, errors = [], [0.0]
    for i in range(n - 1, 0, -1):
        prev, step, e = back[i][side]
        path.append((step, side))
        errors.append(e)
        side = prev
    path.append((0, side))
    path.reverse()
    errors = errors[1:][::-1] + []
    cell, placed = 0, []
    for step, s in path:
        cell += step
        placed.append((cell, s))
    return total, placed, [0.0] + errors


def _pitch_costs(xs, spacing, pitches):
    """The cost _fit_columns would report, for many cell pitches at once."""
    scale = 0.17 * spacing
    left, right = np.zeros(len(pitches)), np.full(len(pitches), LONE_RIGHT)

    def step_cost(gap, shift):
        steps = np.maximum(1, np.round((gap - shift) / pitches))
        return np.minimum(((gap - shift - steps * pitches) / scale) ** 2, 9.0)

    for gap in np.diff(xs):
        same = step_cost(gap, 0.0)
        inside = min(((gap - spacing) / scale) ** 2, 9.0)
        new_left = np.minimum(left + same, right + step_cost(gap, -spacing))
        new_right = np.minimum(
            left + np.minimum(inside, step_cost(gap, spacing) + LONE_RIGHT), right + same + LONE_RIGHT)
        left, right = new_left, new_right
    return np.minimum(left, right)


def _fit_grid(points, spacing, per_line=False):
    """Fit rows, columns and cell pitch for one candidate dot spacing."""
    lines = _split_lines(points, spacing)
    prepared = []
    for line in lines:
        index = np.array([p[0] for p in line])
        groups = _group(points[index, 0], 0.40 * spacing)
        xs = [float(np.median(points[index[g], 0])) for g in groups]
        prepared.append((line, groups, xs))
    columns = sum(len(p[2]) for p in prepared)
    # The longest lines carry nearly all the information about the pitch
    sample = sorted((np.array(xs) for _, _, xs in prepared if len(xs) > 1), key=len, reverse=True)[:8]

    def best_pitch(ratios):
        pitches = ratios * spacing
        cost = sum((_pitch_costs(xs[:60], spacing, pitches) for xs in sample), np.zeros(len(pitches)))
        # Standard Braille is about 2.4; this only settles otherwise equal fits
        return float(ratios[int(np.argmin(cost + 1.2 * np.abs(ratios - 2.4)))])

    ratio = best_pitch(np.arange(2.12, 3.61, 0.03))
    best = best_pitch(np.arange(ratio - 0.03, ratio + 0.031, 0.006)) * spacing

    cells, good, seen = [], 0.0, 0
    for line_no, (line, groups, xs) in enumerate(prepared):
        across, pitch = spacing, best
        if per_line and len(xs) >= 12:
            # In a photo the far edge of the page looks smaller, so let long
            # lines adjust the measurements slightly
            gaps = np.array(xs)
            options = []
            for stretch in np.arange(0.90, 1.101, 0.02):
                pitches = best * np.arange(0.90, 1.101, 0.01)
                costs = _pitch_costs(gaps, spacing * stretch, pitches)
                costs = costs + 8 * abs(stretch - 1) + 8 * np.abs(pitches / best - 1)
                k = int(np.argmin(costs))
                options.append((float(costs[k]), spacing * stretch, float(pitches[k])))
            _, across, pitch = min(options)
        _, placed, errors = _fit_columns(xs, across, pitch)
        found = {}
        for (cell_no, side), group, e in zip(placed, groups, errors):
            for g in group:
                index, row, row_error = line[int(g)]
                quality = max(0.0, 1.0 - (row_error / 0.45) ** 2) * max(0.0, 1.0 - e / 4.5)
                entry = found.setdefault(cell_no, {"mask": 0, "dots": [], "quality": [], "columns": {}})
                bit = 1 << (row + 3 * side)
                if entry["mask"] & bit:
                    quality = 0.0          # two dots in one position: something is wrong
                entry["mask"] |= bit
                entry["dots"].append(index)
                entry["quality"].append(quality)
                entry["columns"][side] = xs[placed.index((cell_no, side))]
                good += quality
                seen += 1
        cells.append(found)
    return {"spacing": spacing, "pitch": best, "cells": cells, "lines": lines,
            "fit": good / max(seen, 1), "columns": columns}


def _regular(near, spacing):
    """Share of dots with a neighbour one step away, straight or diagonal."""
    straight = np.abs(near - spacing) < 0.18 * spacing
    diagonal = np.abs(near - 1.414 * spacing) < 0.12 * spacing
    return float(np.mean(np.any(straight | diagonal, axis=1)))


def _drop_strays(points, spacing):
    """Remove marks that are nowhere near any other dot."""
    if len(points) < 6:
        return np.ones(len(points), bool)
    return _nearest(points, 1)[:, 0] < 5.5 * spacing


def _in_photo(grid, points):
    """Turn straightened grid positions back into positions in the photo."""
    points = np.atleast_2d(np.asarray(points, float)) / np.array([grid["squeeze"], 1.0])
    return _rotate(points, -grid["angle"])


def _read_dots(blobs):
    """Best Braille grid for one set of dots, or None."""
    best = _read_dots_at(blobs, 1.0)
    if best is None or best["score"] > 0.85 or len(blobs) < 8:
        return best
    # Signs and reference cards are sometimes drawn with columns closer together
    # or further apart than rows. Accept that only when it makes a clear match.
    for squeeze in (1.18, 0.85, 1.35, 0.72):
        other = _read_dots_at(blobs, squeeze)
        if other is not None and other["score"] * 0.97 > max(0.88, best["score"]):
            other["score"] *= 0.97
            best = other
    return best


def _read_dots_at(blobs, squeeze):
    radius = float(np.median(blobs[:, 2]))
    points = blobs[:, :2]
    if len(points) == 1:
        return None
    best = None
    for spacing in _spacing_candidates(points, radius):
        keep = _drop_strays(points, spacing)
        if keep.sum() < 2:
            continue
        used = np.nonzero(keep)[0]
        angle = _tilt(points[used], spacing)
        turned = _rotate(points[used], angle) * np.array([squeeze, 1.0])
        grid = _fit_grid(turned, spacing)
        # Neighbouring dots should actually sit one spacing apart
        near = _nearest(turned, 2)
        steps = _regular(near, spacing)
        busy = np.mean([len(c["dots"]) for line in grid["cells"] for c in line.values()])
        grid["score"] = grid["fit"] * min(1.0, 0.6 + 0.6 * steps) * (1.0 if busy >= 1.4 else 0.8)
        # Between equal fits, prefer ordinary Braille proportions and a level page
        ratio, size = grid["pitch"] / spacing, spacing / radius
        grid["score"] *= 1 - 0.12 * min(1.0, abs(ratio - 2.4)) - 0.004 * abs(angle)
        if not 2.2 <= size <= 6.5:
            grid["score"] *= 0.8
        grid.update(squeeze=squeeze, angle=angle, used=used, radius=radius, points=turned)
        if best is None or grid["score"] > best["score"] + 1e-6:
            best = grid
    return best


def _promise(blobs):
    """Quick check: how many dots have a neighbour at the most common distance?"""
    radius = float(np.median(blobs[:, 2]))
    near = _nearest(blobs[:, :2], 2)
    options = _spacing_candidates(blobs[:, :2], radius)
    regular = max(_regular(near, v) for v in options)
    return regular ** 2 * len(blobs) * radius ** 0.5


def _plausible(grid):
    """Lower for grids that are nearly solid or that hold few real Braille signs."""
    lines = []
    for found in grid["cells"]:
        lines.append([found[k]["mask"] if k in found else 0 for k in range(min(found), max(found) + 1)][:400])
    masks = [m for line in lines for m in line if m]
    solid = sum(m == 63 for m in masks) / len(masks)
    unknown = sum(r[3] for r in decode_lines(lines)) / len(masks)
    if len(masks) >= 6 and np.mean([bin(m).count("1") for m in masks]) < 1.9:
        return 0.05                     # scattered marks; English averages about 2.7 dots a cell
    return (0.2 if solid > 0.4 and len(masks) > 1 else 1.0) * max(0.05, 1 - 2.5 * unknown)


def read_grid(gray):
    """Try every way of seeing dots and keep the reading that best fits Braille."""
    unique = []
    for _, blobs in _candidate_dot_sets(gray):
        if len(blobs) < 2:
            continue
        middle, size = blobs[:, :2].mean(axis=0), float(np.median(blobs[:, 2]))
        if not any(len(blobs) == n and abs(size - r) < 0.2 * r and np.hypot(*(middle - m)) < 0.4 * r for n, r, m, _ in unique):
            unique.append((len(blobs), size, middle, blobs))
    ranked = sorted((u[3] for u in unique), key=_promise, reverse=True)

    best = None
    for blobs in ranked[:9]:
        grid = _read_dots(blobs)
        if grid is None:
            continue
        # A good fit on many dots beats a perfect fit on a handful,
        # and real dots are much larger than grain in the paper.
        grid["rank"] = grid["score"] ** 4 * _plausible(grid) * len(grid["used"]) * float(np.median(blobs[:, 2])) ** 0.5
        grid["blobs"] = blobs
        if best is None or grid["rank"] > best["rank"]:
            best = grid
    if best is not None:
        refined = _fit_grid(best["points"], best["spacing"], per_line=True)
        if refined["fit"] > best["fit"]:
            best["score"] *= refined["fit"] / best["fit"]
            best.update(cells=refined["cells"], fit=refined["fit"])
        _recheck_positions(gray, best)
    return best


def _recheck_positions(gray, grid):
    """
    Look at all six positions of every cell. Two dots that touch, or a dot lost
    in shadow, are missed by shape alone but are obvious once the grid is known.
    """
    spacing, radius = grid["spacing"], grid["radius"]
    height, width = gray.shape
    smooth = cv2.blur(gray, (max(1, int(radius * 1.1)) | 1,) * 2).astype(np.float32)
    wide = max(9, int(spacing * 5)) | 1
    level = smooth - cv2.blur(smooth, (wide, wide))

    spots = []
    for found, line in zip(grid["cells"], grid["lines"]):
        row_of = {i: row for i, row, _ in line}
        ys = np.array([grid["points"][i][1] - row * spacing for i, row in row_of.items()])
        xs = np.array([grid["points"][i][0] for i in row_of])
        known = {k: c["columns"].get(0, c["columns"].get(1, 0.0) - spacing) for k, c in found.items()}
        for number in range(min(found) - 1, max(found) + 2):
            if number in found:
                entry, left = found[number], known[number]
            else:
                # A blank so far: either a space or a letter that was missed
                nearest = min(known, key=lambda k: abs(k - number))
                left = known[nearest] + (number - nearest) * grid["pitch"]
                entry = {"mask": 0, "dots": [], "quality": [], "columns": {0: left}, "add_to": (found, number)}
            columns = entry["columns"]
            sides = (left, columns.get(1, left + spacing))
            # The line may slope or bow a little, so use the height nearby
            near = np.abs(xs - left) < 8 * spacing
            top = float(np.median(ys[near])) if near.any() else float(np.median(ys))
            for bit in range(6):
                spots.append((entry, bit, sides[bit // 3], top + (bit % 3) * spacing))
    places = _in_photo(grid, [(x, y) for _, _, x, y in spots])
    # Allow for small placement errors by taking the strongest nearby value
    reach = max(1, int(round(0.12 * spacing)))
    columns = np.clip(np.round(places[:, 0]).astype(int), 0, width - 1)
    rows = np.clip(np.round(places[:, 1]).astype(int), 0, height - 1)
    filled = np.array([bool(entry["mask"] >> bit & 1) for entry, bit, _, _ in spots])
    if filled.all() or filled.sum() < 6:
        return
    centre = level[rows, columns]
    sign = 1.0 if np.median(centre[filled]) > np.median(centre[~filled]) else -1.0
    kernel = np.ones((2 * reach + 1,) * 2, np.uint8)
    value = cv2.dilate(level * sign, kernel)[rows, columns]
    empty = np.sort(value[~filled])[: max(3, int(0.7 * np.sum(~filled)))]
    on, off = float(np.median(value[filled])), float(np.median(empty))
    spread = float(np.median(np.abs(value[filled] - on)) + np.median(np.abs(empty - off)))
    if on - off < 4 * spread:
        return                          # not clear enough to overrule the shapes
    share = (value - off) / (on - off)
    extra = []
    for (entry, bit, _, _), was, amount, place in zip(spots, filled, share, places):
        if not was and amount > 0.72:
            entry["mask"] |= 1 << bit
            entry["quality"].append(0.8)
            extra.append(place)
            if "add_to" in entry:
                found, number = entry.pop("add_to")
                found[number] = entry
        elif was and amount < 0.28 and entry["mask"] != 1 << bit:
            entry["mask"] &= ~(1 << bit)
            entry["quality"].append(0.6)
    grid["extra"] = np.array(extra).reshape(-1, 2)


# ─── 3. Text ─────────────────────────────────────────────────────────────────
_ALWAYS_CONTRACTED = ("the", "and", "for", "with", "ing", "sh", "th", "wh", "ou", "ow", "er", "ed", "ch", "ar", "st", "en", "in")


def _choose_grade(lines, scan_mode):
    """
    Contracted Braille never spells out "the" or "ing" in full. A page that does
    is uncontracted, and its single letters are letters rather than whole words.
    """
    if scan_mode in ("grade1", "ueb_grade1"):
        return False
    if scan_mode in ("grade2", "ueb_grade2"):
        return True
    plain = decode_lines(lines, contracted=False)
    if any(p[3] for p in plain):
        return True
    text = " ".join(p[0] for p in plain).lower()
    return not any(piece in text for piece in _ALWAYS_CONTRACTED)


# ─── 4. Pictures for the "what the app saw" view ─────────────────────────────
def _png(img):
    _, data = cv2.imencode(".png", img)
    return "data:image/png;base64," + base64.b64encode(data).decode("ascii")


def _draw(img, dots, cells):
    dots_only = img.copy()
    size = max(2, int(round(min(img.shape[:2]) / 400)))
    for d in dots:
        cv2.circle(dots_only, (int(d["x"]), int(d["y"])), int(d["radius"] * 1.25) + 1, (220, 90, 20), size, cv2.LINE_AA)
    full = dots_only.copy()
    for c in cells:
        cv2.polylines(full, [np.array(c["corners"], np.int32)], True, (60, 140, 0), size, cv2.LINE_AA)
    return _png(full), _png(dots_only)


def _empty(warning, scan_mode, dots=0):
    return {
        "rawText": "", "brailleUnicode": "", "confidence": 0.0, "lineCount": 0, "cellCount": 0,
        "dotCount": dots, "unknownCount": 0, "tiltDegrees": 0.0, "regions": [], "warnings": [warning],
        "brailleSystem": "unknown", "systemConfidence": 0.0, "systemReasoning": "",
        "debugImage": None, "dotOverlayImage": None, "debugDots": [], "cellDebug": [],
    }


# ─── Entry point ─────────────────────────────────────────────────────────────
def execute_braille_cv_pipeline(base64_img, scan_mode="auto"):
    """scan_mode: "auto", "grade1" (uncontracted) or "grade2" (contracted)."""
    try:
        img = cv2.imdecode(np.frombuffer(base64.b64decode(base64_img), np.uint8), cv2.IMREAD_COLOR)
    except Exception:
        img = None
    if img is None:
        return {"error": "This file could not be opened as an image."}

    height, width = img.shape[:2]
    scale = min(1.0, MAX_SIDE / max(height, width))
    if max(height, width) < 700:
        scale = min(3.0, 1000 / max(height, width))
    work = img if scale == 1.0 else cv2.resize(
        img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)

    grid = read_grid(cv2.cvtColor(work, cv2.COLOR_BGR2GRAY))
    if grid is None or grid["score"] < MIN_FIT or _plausible(grid) < 0.3:
        return _empty("No Braille found. Try a closer, sharper photo with light coming from one side.", scan_mode)

    spacing, pitch, angle = grid["spacing"], grid["pitch"], grid["angle"]

    def to_image(points):
        return _in_photo(grid, points) / scale

    # Lay the cells out on their lines, keeping blank cells between words
    lines, layout = [], []
    for found, line in zip(grid["cells"], grid["lines"]):
        first, last = min(found), max(found)
        masks, info = [], []
        for number in range(first, last + 1):
            entry = found.get(number)
            masks.append(entry["mask"] if entry else 0)
            info.append(entry)
        top = min(grid["points"][i][1] - row * spacing for i, row, _ in line)
        lines.append(masks)
        layout.append((info, top))

    contracted = _choose_grade(lines, scan_mode)
    decoded = decode_lines(lines, contracted)

    cells, scores, text_lines = [], [], []
    uses_contractions = False
    unknown = 0
    for (text, labels, used, missing), masks, (info, top) in zip(decoded, lines, layout):
        text_lines.append(text)
        uses_contractions |= used
        unknown += missing
        for mask, label, entry in zip(masks, labels, info):
            if entry is None:
                continue
            quality = float(np.mean(entry["quality"]))
            if label == UNKNOWN:
                quality *= 0.3
            scores.append(quality)
            left = entry["columns"].get(0, entry["columns"].get(1, 0) - spacing)
            pad = 0.55 * spacing
            corners = to_image([
                (left - pad, top - pad), (left + spacing + pad, top - pad),
                (left + spacing + pad, top + 2 * spacing + pad), (left - pad, top + 2 * spacing + pad)])
            cells.append({"mask": mask, "label": label, "quality": quality,
                          "count": len(entry["dots"]), "corners": corners})

    dots = []
    placed = to_image(grid["points"])
    for (x, y), i in zip(placed, grid["used"]):
        dots.append({"x": float(x), "y": float(y), "radius": float(grid["blobs"][i, 2] / scale), "confidence": 1.0})

    for x, y in grid.get("extra", []):
        dots.append({"x": float(x / scale), "y": float(y / scale), "radius": float(grid["radius"] / scale), "confidence": 0.8})

    confidence = float(np.mean(scores)) * grid["score"] ** 0.5 if scores else 0.0
    warnings = []
    if unknown:
        warnings.append(f"{unknown} cell{'s' if unknown > 1 else ''} could not be read and {'are' if unknown > 1 else 'is'} shown as {UNKNOWN}.")
    if len(dots) < 8:
        warnings.append("Only a few dots were found, so the reading is less certain.")
    elif confidence < 0.85:
        warnings.append("The dots do not line up well, so check this text against the page.")

    regions = []
    for c in cells:
        x0, y0 = c["corners"].min(axis=0)
        x1, y1 = c["corners"].max(axis=0)
        regions.append({
            "x": float(x0 / width * 100), "y": float(y0 / height * 100),
            "width": float((x1 - x0) / width * 100), "height": float((y1 - y0) / height * 100),
            "confidence": c["quality"], "label": c["label"],
        })

    if len(dots) < 12 and grid["radius"] < 0.015 * min(work.shape[:2]):
        # A handful of tiny specks can line up by chance, for example in small print
        return _empty("No Braille found. If there is some, take the photo from closer.", scan_mode, len(dots))
    if len(dots) < 8:
        confidence = min(confidence, 0.79)
    if len(dots) < MIN_DOTS or confidence < MIN_CONFIDENCE:
        return _empty("Some dots were found, but they do not line up like Braille. "
                      "Take the photo from straight above and fill the frame with the page.", scan_mode, len(dots))

    debug_image, dot_image = _draw(img, dots, cells)
    return {
        "rawText": "\n".join(text_lines),
        "brailleUnicode": "\n".join(to_unicode(m) for m in lines),
        "confidence": confidence,
        "lineCount": len(lines),
        "cellCount": len(cells),
        "dotCount": len(dots),
        "unknownCount": unknown,
        "tiltDegrees": round(angle, 1),
        "regions": regions,
        "warnings": warnings,
        "brailleSystem": "ueb_grade2" if uses_contractions else "ueb_grade1",
        "systemConfidence": confidence,
        "systemReasoning": "Contractions were found." if uses_contractions else "Every word is spelled out letter by letter.",
        "debugImage": debug_image,
        "dotOverlayImage": dot_image,
        "debugDots": dots,
        "cellDebug": [{
            "bbox": [r["x"], r["y"], r["width"], r["height"]], "binary": c["mask"],
            "confidence": c["quality"], "dotsDetected": c["count"],
        } for r, c in zip(regions, cells)],
    }
