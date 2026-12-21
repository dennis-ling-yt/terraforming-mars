import tempfile
import unittest
from pathlib import Path

from PIL import Image

from visual import check, frame


class VisualTests(unittest.TestCase):
    def test_clock_is_ignored_but_a_changed_button_pixel_fails(self):
        for size, top, small in [((750, 1334), 40, True), ((1178, 2556), 177, False)]:
            with self.subTest(size=size), tempfile.TemporaryDirectory() as root:
                expected = Path(root) / 'test.png'
                results = Path(root) / 'output'
                image = Image.new('RGB', size)
                frame(image, small).save(expected)
                image.putpixel((100, top - 1), (230, 230, 230))
                self.assertTrue(check(frame(image, small), expected, results))
                image.putpixel((100, size[1] - 125), (100, 0, 0))
                self.assertFalse(check(frame(image, small), expected, results))
                self.assertTrue((results / 'diff-test.png').exists())
                self.assertTrue((results / 'test.png').exists())

    def test_wrong_device_fails(self):
        with self.assertRaises(ValueError):
            frame(Image.new('RGB', (750, 1334)), False)


if __name__ == '__main__':
    unittest.main()
