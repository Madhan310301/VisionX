<div align="center">

<img src="docs/banner.svg" width="100%" alt="VisionX: Braille in, text out. A bar moves across seven Braille cells and the word braille appears below them.">

<br>

**Turn a photo of English Braille into text you can read, hear, copy or save.**

![Python](https://img.shields.io/badge/Python-3.10+-111111?style=for-the-badge&logo=python&logoColor=FFD60A)
![OpenCV](https://img.shields.io/badge/OpenCV-111111?style=for-the-badge&logo=opencv&logoColor=FFD60A)
![FastAPI](https://img.shields.io/badge/FastAPI-111111?style=for-the-badge&logo=fastapi&logoColor=FFD60A)
![TypeScript](https://img.shields.io/badge/TypeScript-111111?style=for-the-badge&logo=typescript&logoColor=FFD60A)
![React](https://img.shields.io/badge/React_19-111111?style=for-the-badge&logo=react&logoColor=FFD60A)
![Express](https://img.shields.io/badge/Express_5-111111?style=for-the-badge&logo=express&logoColor=FFD60A)

[Demo](#demo) · [How it works](#how-it-works) · [Accuracy](#accuracy) · [Run it](#run-it) · [API](#api) · [Limits](#limits)

</div>

## Demo

<div align="center">
<img src="docs/demo.gif" width="100%" alt="Screen recording. A tilted photo of Braille is read as four lines of text, the app shows the cells it found, then switches to dark mode and turns typed text into Braille.">
</div>

<table>
<tr>
<td width="50%" valign="top">

### Read
Upload, paste or drop a photo, use the camera, or pause a video on a sharp frame. Works with printed dots, light dots on dark, and raised dots lit from one side.

</td>
<td width="50%" valign="top">

### Understand
Reads Unified English Braille (UEB) in both grades: capitals, numbers, punctuation and contractions such as "the", "receive" and "knowledge".

</td>
</tr>
<tr>
<td valign="top">

### Check
Every cell it found is boxed on your photo, with the real number of dots, cells and lines. If the dots do not line up like Braille, you get a message, not a guess.

</td>
<td valign="top">

### Use
Hear it aloud, copy it or save it. You can also type text and get Braille back, including a `.brf` file for an embosser.

</td>
</tr>
</table>

The screen uses large, high-contrast text in [Atkinson Hyperlegible](https://www.brailleinstitute.org/freefont/), a typeface made for low vision. It works with a keyboard and a screen reader, and has a dark mode, four text sizes and voice guidance.

## How it works

<div align="center">
<img src="docs/how-it-works.svg" width="100%" alt="Animation of the four steps: find the dots, straighten the page, fit the Braille grid, translate to text. The example reads hello world.">
</div>

Braille has a fixed shape: three rows and two columns of dots, repeating at a steady distance. VisionX measures that grid from the page itself and then works out which position each dot fills.

```mermaid
flowchart LR
    A([Photo]) --> B[Look for dark,<br>light and raised dots]
    B --> C[Measure tilt and<br>dot spacing]
    C --> D[Fit the grid]
    D --> E{Does it look<br>like Braille?}
    E -- no --> F([No Braille found])
    E -- yes --> G[Check all six positions<br>in every cell]
    G --> H[Apply the<br>UEB rules]
    H --> I([Text])

    classDef key fill:#FFD60A,stroke:#111,color:#111
    class A,I key
```

<details>
<summary><b>Finding the dots</b></summary>

<br>

The photo is thresholded in several ways, because one setting never suits every page: whole-page for clean print, local for shadows, and a blob filter at several sizes for raised dots. Each attempt gives a set of round marks of similar size. The next step decides which set is really Braille.

</details>

<details>
<summary><b>Fitting the grid</b></summary>

<br>

- **Tilt** is the angle at which the dots fall into the sharpest rows.
- **Lines and rows** come from the vertical spacing. Every letter has a dot in the top row, which fixes where a line starts.
- **Columns** are matched along each line with dynamic programming. The gap to the next column must be one of a few known distances, so a letter that uses only its left column is not split from its neighbours or joined to them.
- **Blank cells** become spaces, so word breaks come from the grid and not from guessing at gaps.

The distance between cells is about 2.4 times the distance between dots in standard Braille. VisionX measures it on each page and accepts from about 2.1 to 3.6.

</details>

<details>
<summary><b>Checking every position</b></summary>

<br>

Once the grid is known, the app looks at all six positions of every cell, including cells that looked blank. This finds dots that touch each other or fade into shadow, and removes specks that are not dots.

</details>

<details>
<summary><b>Translating the cells</b></summary>

<br>

[`ueb_decoder.py`](artifacts/api-server/ueb_decoder.py) applies the UEB rules: indicators, numbers, wordsigns, groupsigns and shortforms. The same sign can mean different things by position. For example, `⠃` is "b" inside a word but "but" on its own in contracted Braille. Uncontracted pages are recognised because they spell out words that contracted Braille would shorten.

</details>

## Accuracy

<div align="center">
<img src="docs/accuracy.svg" width="100%" alt="Words read exactly right on 40 test pages: version 4, 2 percent. Version 5, 100 percent.">
</div>

The 40 pages used sentences and settings that were not used while building the reader. Each had a random size, tilt (up to 8°), noise, blur, shadow, slight camera angle and JPEG quality, and a quarter had raised dots. The Braille was written by [liblouis](https://liblouis.io), a separate translator.

> [!IMPORTANT]
> These pages are computer-generated. Photos of real Braille paper will be harder, and that has not been measured yet. Check the result yourself before relying on it for medicine labels, safety signs or legal papers.

## Run it

You need [Node.js 22+](https://nodejs.org/), [pnpm](https://pnpm.io/) (`npm install -g pnpm`) and [Python 3.10+](https://www.python.org/downloads/). On Windows, tick **Add Python to PATH** when installing.

**1. Get the code**

```bash
git clone https://github.com/Madhan310301/VisionX.git
cd VisionX
```

**2. Set up Python**

Windows:

```powershell
python -m venv .venv
.venv\Scripts\pip install -r artifacts/api-server/requirements.txt
```

macOS or Linux:

```bash
python3 -m venv .venv
.venv/bin/pip install -r artifacts/api-server/requirements.txt
```

**3. Install and build**

```bash
pnpm install
pnpm --filter @workspace/api-server build
```

**4. Start it** in two terminals

```bash
pnpm --filter @workspace/api-server start      # API and Braille reader
pnpm --filter @workspace/braillevision dev     # the app
```

Open **http://localhost:5173**.

No keys or accounts are needed, and photos stay on your computer. Past readings are kept in memory until you stop the server.

<details>
<summary><b>Optional settings</b></summary>

<br>

Create a `.env` file in the project folder. Never commit it.

| Setting | What it does |
|---|---|
| `GEMINI_API_KEY` | Lets Google Gemini fix small reading mistakes. The text it read (not the photo) is sent to Google. |
| `OLLAMA_ENABLED=true` | Uses a local Ollama model (Mistral) for the same job. |
| `DATABASE_URL` | Keeps past readings in a PostgreSQL database. |

A suggested correction is ignored if it changes any digit or too many words.

</details>

<details>
<summary><b>Run the tests</b></summary>

<br>

```bash
cd artifacts/api-server
python -m unittest discover tests
```

Use the Python inside `.venv`. The tests translate 50 sentences in both grades, read generated pages in seven conditions, and check that pictures without Braille give no text.

</details>

## Under the hood

```mermaid
sequenceDiagram
    actor You
    participant App as App (React)
    participant API as API (Express)
    participant Reader as Reader (Python, OpenCV)

    You->>App: Add a photo
    App->>API: POST /api/braille/process
    API->>Reader: Photo
    Reader-->>API: Text, cells, dots, match score
    API-->>App: Result
    App->>API: POST /api/braille/correct
    Note over API: Tidies spacing.<br>Gemini or Ollama only if you turn it on.
    API-->>App: Final text
    App-->>You: Read, hear, copy or save
```

<details>
<summary><b>Project layout</b></summary>

<br>

```text
artifacts/
  api-server/
    braille_cv_engine.py   finds dots and fits the Braille grid
    ueb_decoder.py         turns cells into text
    cv_server.py           small web service around the reader
    start.mjs              starts the API and the reader together
    src/                   Express API
    tests/                 reader tests
  braillevision/           the React app
lib/
  api-spec/                OpenAPI description, source of the generated clients
  db/                      optional PostgreSQL history
docs/                      pictures used on this page
```

</details>

## API

<details open>
<summary><b><code>POST /api/braille/process</code></b></summary>

<br>

```json
{
  "imageBase64": "...",
  "mimeType": "image/png",
  "scanMode": "auto"
}
```

`scanMode` is `auto`, `grade1` (uncontracted) or `grade2` (contracted). A shortened reply:

```json
{
  "rawText": "Good morning, class.",
  "brailleUnicode": "⠠⠛⠙⠀⠍⠕⠗⠝⠬⠂⠀⠉⠇⠁⠎⠎⠲",
  "brailleSystem": "ueb_grade2",
  "confidence": 0.99,
  "lineCount": 1,
  "warnings": []
}
```

If nothing could be read, `rawText` is empty and `warnings` says why.

</details>

The full description is in [`openapi.yaml`](lib/api-spec/openapi.yaml).

## Limits

- Nemeth (maths), music and eight-dot computer Braille are not supported.
- Strong camera angles and curled pages are not read well. Take the photo from straight above.
- One short word in a dark or blurry photo may not be found.
- PDF files are not supported. Use a photo or a screenshot.

---

<div align="center">

Made by [Madhan Kumar T](https://madhankumart.in) · [LinkedIn](https://www.linkedin.com/in/madhankumart)

© 2026 Madhan Kumar T

</div>
