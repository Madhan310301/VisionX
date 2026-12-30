# braille_cells.onnx

A small neural network (about 197,000 weights) that finds six-dot Braille cells in a
grey photo and says which dots are raised. `braille_net.py` runs it with OpenCV.

- **Input:** one grey image with even lighting, cells about 32 pixels wide.
- **Output:** seven maps at a quarter of the size: "centre of a cell", then dots 1 to 6.

## Training data

- Angelina Braille Images Dataset by Ilya Ovodov, licensed under
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/):
  <https://github.com/IlyaOvodov/AngelinaDataset>. Only its training pages were used:
  22 handwritten, 169 printed and 44 without Braille. Pages were cropped, turned,
  resized and relit for training.
- Generated pages in raised, printed and pen-drawn styles, half in random cells and
  half in English sentences translated by [liblouis](https://liblouis.io).
