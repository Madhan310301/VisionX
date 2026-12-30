"""
Checks the Braille reader from end to end. Run from artifacts/api-server:

    python -m unittest discover tests

ueb_sentences.json holds sentences translated to Braille by liblouis, a separate
open-source translator, so the reader is not marking its own homework. The pages
are drawn by this test; they are not photographs of real Braille.
"""

import base64
import json
import os
import sys
import unittest

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from braille_cv_engine import aim_camera, execute_braille_cv_pipeline  # noqa: E402
from ueb_decoder import decode_line  # noqa: E402

with open(os.path.join(HERE, "ueb_sentences.json"), encoding="utf-8") as f:
    SENTENCES = json.load(f)


def cells(text):
    return [ord(c) - 0x2800 for c in text]


def plain_quotes(text):
    return text.replace("\u201c", '"').replace("\u201d", '"')


def draw_page(lines, spacing=26, tilt=0.0, noise=0.0, shadow=0.0, blur=0.0, ink=30, paper=245):
    radius, pitch, margin = spacing * 0.32, spacing * 2.4, spacing * 3
    width = int(max(map(len, lines)) * pitch + 2 * margin)
    height = int((len(lines) - 1) * spacing * 4 + 2 * spacing + 2 * margin)
    img = np.full((height, width), paper, np.uint8)
    for row, line in enumerate(lines):
        for column, value in enumerate(line):
            for dot in range(6):
                if value >> dot & 1:
                    x = margin + column * pitch + (dot // 3) * spacing
                    y = margin + row * spacing * 4 + (dot % 3) * spacing
                    cv2.circle(img, (int(x * 8), int(y * 8)), int(radius * 8), ink, -1, cv2.LINE_AA, 3)
    if tilt:
        pad = int(abs(np.sin(np.radians(tilt))) * width / 2) + 5
        img = cv2.copyMakeBorder(img, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=paper)
        h, w = img.shape
        img = cv2.warpAffine(img, cv2.getRotationMatrix2D((w / 2, h / 2), tilt, 1), (w, h), borderValue=paper)
    out = img.astype(np.float32) * np.linspace(1, 1 - shadow, img.shape[1])[None]
    if blur:
        out = cv2.GaussianBlur(out, (0, 0), blur)
    out += np.random.default_rng(0).normal(0, noise, out.shape) if noise else 0
    return cv2.cvtColor(np.clip(out, 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)


def read(img, mode="auto"):
    data = base64.b64encode(cv2.imencode(".png", img)[1]).decode()
    return execute_braille_cv_pipeline(data, mode)


class Decoder(unittest.TestCase):
    def test_sentences(self):
        for grade in ("grade1", "grade2"):
            for row in SENTENCES:
                with self.subTest(grade=grade, text=row["text"]):
                    self.assertEqual(plain_quotes(decode_line(cells(row[grade]))[0]), row["text"])


class Reader(unittest.TestCase):
    CONDITIONS = {
        "clean": {},
        "small": {"spacing": 9},
        "tilted": {"tilt": -8},
        "noisy": {"noise": 14},
        "shadow": {"shadow": 0.6, "noise": 4},
        "light on dark": {"ink": 235, "paper": 25},
        "rough photo": {"tilt": 4, "noise": 8, "shadow": 0.35, "blur": 1.5},
    }

    def test_pages(self):
        for name, options in self.CONDITIONS.items():
            for grade in ("grade1", "grade2"):
                rows = SENTENCES[:4]
                with self.subTest(page=name, grade=grade):
                    result = read(draw_page([cells(r[grade]) for r in rows], **options))
                    self.assertEqual(plain_quotes(result["rawText"]).split("\n"), [r["text"] for r in rows])

    def test_single_letters_in_uncontracted_braille(self):
        # "b" alone is the word "but" in contracted Braille, but here it is a letter
        lines = [cells("\u2820\u281e\u2813\u2811\u2800\u2803")]
        self.assertEqual(read(draw_page(lines))["rawText"], "The b")

    def test_pictures_without_braille_give_no_text(self):
        rng = np.random.default_rng(1)
        blank = np.full((400, 600, 3), 245, np.uint8)
        grain = np.clip(rng.normal(200, 25, (400, 600, 3)), 0, 255).astype(np.uint8)
        words = np.full((300, 900, 3), 255, np.uint8)
        for i in range(4):
            cv2.putText(words, "This is ordinary printed text.", (20, 60 + 60 * i), 0, 1.2, (0, 0, 0), 2, cv2.LINE_AA)
        scattered = np.full((600, 800, 3), 250, np.uint8)
        for x, y in rng.integers((800, 600), size=(80, 2)):
            cv2.circle(scattered, (int(x), int(y)), 9, (20, 20, 20), -1)
        for name, img in {"blank": blank, "grain": grain, "print": words, "scattered dots": scattered}.items():
            with self.subTest(picture=name):
                result = read(img)
                self.assertEqual(result["rawText"], "")
                self.assertTrue(result["warnings"])

    def test_page_held_the_wrong_way_up(self):
        rows = SENTENCES[:4]
        page = draw_page([cells(r["grade1"]) for r in rows])
        for turns in (1, 2, 3):
            with self.subTest(quarter_turns=turns):
                result = read(np.rot90(page, turns).copy())
                self.assertEqual(plain_quotes(result["rawText"]).split("\n"), [r["text"] for r in rows])

    def test_a_result_never_comes_from_the_photo_before(self):
        first = draw_page([cells(SENTENCES[0]["grade1"])])
        second = draw_page([cells(SENTENCES[1]["grade1"])], spacing=21)
        for img, row in ((first, 0), (second, 1), (first, 0)):
            self.assertEqual(read(img)["rawText"], SENTENCES[row]["text"])

    def test_camera_guidance(self):
        page = draw_page([cells(r["grade2"]) for r in SENTENCES[:4]])
        h, w = page.shape[:2]
        table = np.full((h + 800, w + 800, 3), 60, np.uint8)
        table[400:400 + h, 400:400 + w] = page

        def advice(img):
            return aim_camera(base64.b64encode(cv2.imencode(".png", img)[1]).decode())["advice"]

        self.assertEqual(advice(table[300:500 + h, 300:500 + w]), "ready")
        self.assertEqual(advice(table[300:500 + h, 400 + w // 2:800 + w]), "left")
        self.assertEqual(advice(table[300:500 + h, 200:400 + w // 2]), "right")
        self.assertEqual(advice(np.full((600, 800, 3), 60, np.uint8)), "none")
        self.assertEqual(advice(np.zeros((600, 800, 3), np.uint8)), "dark")

    def test_bad_file(self):
        self.assertIn("error", execute_braille_cv_pipeline("bm90IGFuIGltYWdl"))


if __name__ == "__main__":
    unittest.main()
