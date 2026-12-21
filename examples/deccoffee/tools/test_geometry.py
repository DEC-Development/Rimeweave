import unittest
from itertools import product

from geometry import bounds, coplanar_pairs, cubes, visible_parts


def occupied(box):
    return set(product(*(range(box[a], box[a+3]) for a in range(3))))


class GeometryTest(unittest.TestCase):
    def test_partial_overlay_retains_volume_and_source_texture(self):
        board = (0, 0, 0, 16, 16, 4, 'oak')
        band = (2, 3, 3, 12, 1, 1, 'iron')
        pieces = list(visible_parts([board, band]))
        self.assertFalse(list(coplanar_pairs([box for _, box in pieces])))
        self.assertEqual(set.union(*(occupied(b) for _, b in pieces)), occupied(bounds(board)))
        self.assertIn((band, bounds(band)), pieces)
        for cube in cubes([board, band], ['oak', 'iron']):
            x,y,_ = cube['origin']
            w,h,_ = cube['size']
            face = cube['uv']['south']
            if face['uv'][0] < 16:
                self.assertEqual(face['uv'], [x+8, 16-y-h])
                self.assertEqual(face['uv_size'], [w, h])

    def test_nested_and_crossed_detail(self):
        parts = [(0,0,0,16,16,4,'board'), (1,1,2,14,1,2,'trim'),
                 (4,0,2,1,16,2,'inlay'), (4,1,2,1,1,2,'pin')]
        boxes = [box for _, box in visible_parts(parts)]
        self.assertFalse(list(coplanar_pairs(boxes)))
        self.assertEqual(set.union(*(occupied(b) for b in boxes)), occupied(bounds(parts[0])))

    def test_touching_blocks_and_noncoincident_foliage_need_no_splits(self):
        parts = [(0,0,0,8,8,8,'a'), (8,0,0,8,8,8,'b'), (4,2,3,6,8,9,'c')]
        self.assertCountEqual(list(visible_parts(parts)), [(p, bounds(p)) for p in parts])


if __name__ == '__main__':
    unittest.main()
