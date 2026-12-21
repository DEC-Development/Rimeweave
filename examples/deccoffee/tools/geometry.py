"""Resolve coplanar surfaces after snapping to the block grid, before export."""
from math import prod

AXES = range(3)


def bounds(part):
    return (*part[:3], *(part[a] + part[a + 3] for a in AXES))


def intersects(a, b):
    return all(a[i] < b[i + 3] and b[i] < a[i + 3] for i in AXES)


def coplanar_pairs(boxes):
    # Opposite faces that touch at an edge or between adjacent blocks are fine.
    planes = {}
    for box in boxes:
        for side, plane in enumerate(box):
            others = planes.setdefault((side, plane), [])
            for other in others:
                if intersects(box, other):
                    yield box, other
            others.append(box)


def subtract(box, cutter):
    """Cut six possible slabs from the outside in. Discard only the intersection."""
    if not intersects(box, cutter):
        yield box
        return
    remainder = list(box)
    for axis in AXES:
        for side in (axis, axis + 3):
            edge = cutter[side]
            if remainder[axis] < edge < remainder[axis + 3]:
                slab = remainder.copy()
                slab[(side + 3) % 6] = edge
                yield tuple(slab)
                remainder[side] = edge


def coalesce(fragments):
    """Join adjacent pieces of a single source cube without changing UVs."""
    for axis in AXES:
        groups = {}
        for box in fragments:
            key = tuple(v for i,v in enumerate(box) if i % 3 != axis)
            groups.setdefault(key, []).append(box)
        fragments = []
        for group in groups.values():
            first, *rest = sorted(group, key=lambda b: b[axis])
            for box in rest:
                if first[axis+3] == box[axis]:
                    first = (*first[:axis+3], *box[axis+3:])
                else:
                    fragments.append(first)
                    first = box
            fragments.append(first)
    return fragments


def visible_parts(parts):
    # Thin inlays and lettering win over the backing. Keep the original source
    # rectangle on every fragment so clipping doesn't restart the wood grain.
    planes = {}
    for part in sorted(parts, key=lambda p: prod(p[3:6])):
        pending = [bounds(part)]
        fragments = []
        while pending:
            box = pending.pop()
            # Splitting can expose a new coincident plane, so recheck each piece.
            other = next((b for key in enumerate(box) for b in planes.get(key, ())
                          if intersects(box, b)), None)
            if other:
                pending.extend(subtract(box, other))
            else:
                fragments.append(box)
        for box in coalesce(fragments) if len(fragments) > 1 else fragments:
            for key in enumerate(box):
                planes.setdefault(key, []).append(box)
            yield part, box


def cubes(parts, page):
    for source, box in visible_parts(parts):
        tile = page.index(source[6])
        size = [box[i + 3] - box[i] for i in AXES]

        def span(axis, reverse=False):
            length = source[axis + 3]
            scale = max(1, length) / length
            start = (source[axis] + length - box[axis + 3] if reverse
                     else box[axis] - source[axis])
            return start * scale, size[axis] * scale

        def face(u, v):
            return dict(uv=[tile % 4 * 16 + u[0], tile // 4 * 16 + v[0]],
                        uv_size=[u[1], v[1]])

        down = span(1, True)
        uv = dict(east=face(span(2, True), down), west=face(span(2), down),
                  up=face(span(0), span(2)), down=face(span(0), span(2, True)),
                  north=face(span(0, True), down), south=face(span(0), down))
        yield dict(origin=[box[0] - 8, box[1], box[2] - 8], size=size, uv=uv)
