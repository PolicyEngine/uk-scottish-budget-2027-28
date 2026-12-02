#!/usr/bin/env python3
"""Build the council map's shapes: dashboard/src/lib/geo/councilShapes.json.

The input is the ONS Local Authority Districts 2021 boundaries for Scotland's
32 council areas as GeoJSON in longitude and latitude (EPSG:4326), with
``LAD21CD`` (the S12 code) and ``LAD21NM`` on each feature. The copy used
was the one in PolicyEngine's Scottish Budget 2026-27 dashboard
(PolicyEngine/scottish-budget-2026-2027,
public/data/scotland_local_authorities_2021.geojson). No Scottish council
code has changed since 2019, so the 2021 codes are the April 2023 codes the
results use (results.json's ``council_impact[].council_code``).

The shapes are projected here, once, so the page needs no map library: a
spherical transverse Mercator centred on 4°W (close to the British
National Grid's look), fitted to a 600-unit-wide box, each ring simplified
(Ramer–Douglas–Peucker, a quarter of a unit) and islands smaller than a
third of a square unit dropped, then written as SVG path data to one
decimal. No survey data is involved: these are boundaries only.

Boundaries: Office for National Statistics, licensed under the Open
Government Licence v3.0. Contains OS data © Crown copyright and database
right 2021.

Usage: build_council_shapes.py IN.geojson OUT.json
"""

import json
import math
import sys

WIDTH = 600.0
PAD = 8.0
TOLERANCE = 0.25  # units of the 600-wide box
MIN_AREA = 0.33  # square units: smaller islands are not drawn
CENTRE_LON = -4.0
SOURCE = (
    "Office for National Statistics, Local Authority Districts 2021 "
    "boundaries (OGL v3.0). Contains OS data © Crown copyright and "
    "database right 2021."
)


def project(lon, lat):
    """Spherical transverse Mercator, centred on CENTRE_LON (unit sphere)."""
    phi = math.radians(lat)
    lam = math.radians(lon - CENTRE_LON)
    b = math.cos(phi) * math.sin(lam)
    x = 0.5 * math.log((1 + b) / (1 - b))
    y = math.atan2(math.tan(phi), math.cos(lam))
    return x, y


def rings_of(geometry):
    if geometry["type"] == "Polygon":
        return [geometry["coordinates"]]
    if geometry["type"] == "MultiPolygon":
        return geometry["coordinates"]
    raise ValueError(f"unexpected geometry {geometry['type']}")


def rdp(points, tolerance):
    """Ramer–Douglas–Peucker on an open polyline."""
    if len(points) < 3:
        return points
    (x1, y1), (x2, y2) = points[0], points[-1]
    dx, dy = x2 - x1, y2 - y1
    norm = math.hypot(dx, dy)
    worst, index = -1.0, 0
    for i in range(1, len(points) - 1):
        px, py = points[i]
        if norm == 0:
            d = math.hypot(px - x1, py - y1)
        else:
            d = abs(dy * px - dx * py + x2 * y1 - y2 * x1) / norm
        if d > worst:
            worst, index = d, i
    if worst <= tolerance:
        return [points[0], points[-1]]
    left = rdp(points[: index + 1], tolerance)
    right = rdp(points[index:], tolerance)
    return left[:-1] + right


def simplify_ring(ring, tolerance):
    """A closed ring, simplified, split at its farthest point so the ends
    are kept; None if fewer than three distinct points remain."""
    open_ring = ring[:-1] if ring[0] == ring[-1] else ring
    if len(open_ring) < 3:
        return None
    far = max(
        range(len(open_ring)),
        key=lambda i: math.hypot(
            open_ring[i][0] - open_ring[0][0],
            open_ring[i][1] - open_ring[0][1],
        ),
    )
    first = rdp(open_ring[: far + 1], tolerance)
    second = rdp(open_ring[far:] + [open_ring[0]], tolerance)
    points = first[:-1] + second[:-1]
    return points if len(points) >= 3 else None


def area(points):
    return 0.5 * sum(
        x1 * y2 - x2 * y1
        for (x1, y1), (x2, y2) in zip(points, points[1:] + points[:1])
    )


def main(source, target):
    features = json.load(open(source))["features"]
    projected = []
    for feature in features:
        polygons = [
            [[project(lon, lat) for lon, lat, *_ in ring] for ring in poly]
            for poly in rings_of(feature["geometry"])
        ]
        projected.append((feature["properties"], polygons))

    xs = [x for _, polys in projected for p in polys for r in p for x, _ in r]
    ys = [y for _, polys in projected for p in polys for r in p for _, y in r]
    scale = (WIDTH - 2 * PAD) / (max(xs) - min(xs))
    height = (max(ys) - min(ys)) * scale + 2 * PAD

    def to_box(x, y):
        # North up: SVG's y grows downwards
        return (PAD + (x - min(xs)) * scale, PAD + (max(ys) - y) * scale)

    councils = []
    for props, polygons in projected:
        paths, kept, box = [], [], [math.inf, math.inf, -math.inf, -math.inf]
        rings = [
            [to_box(x, y) for x, y in ring]
            for poly in polygons
            for ring in poly
        ]
        largest = max(rings, key=lambda r: abs(area(r)))
        for ring in rings:
            points = simplify_ring(ring, TOLERANCE)
            if points is None:
                continue
            if abs(area(points)) < MIN_AREA and ring is not largest:
                continue
            kept.append(points)
        for points in kept:
            for x, y in points:
                box = [
                    min(box[0], x),
                    min(box[1], y),
                    max(box[2], x),
                    max(box[3], y),
                ]
            head, *rest = points
            paths.append(
                f"M{head[0]:.1f},{head[1]:.1f}"
                + "".join(f"L{x:.1f},{y:.1f}" for x, y in rest)
                + "Z"
            )
        councils.append(
            {
                "code": props["LAD21CD"],
                "name": props["LAD21NM"],
                "d": "".join(paths),
                "box": [round(v, 1) for v in box],
            }
        )
    councils.sort(key=lambda c: c["code"])
    out = {
        "width": WIDTH,
        "height": round(height, 1),
        "source": SOURCE,
        "councils": councils,
    }
    with open(target, "w") as handle:
        json.dump(out, handle, separators=(",", ":"), ensure_ascii=False)
        handle.write("\n")
    print(f"{len(councils)} councils, {WIDTH:.0f} by {height:.0f}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
