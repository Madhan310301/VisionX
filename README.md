<div align="center">

<img src="docs/banner.svg" width="100%" alt="VisionX: Braille in, text out. A bar moves across seven Braille cells and the word braille appears below them.">

<br>

**Reads handwritten, raised and printed English Braille aloud. Made to be used without seeing the screen.**

![Python](https://img.shields.io/badge/Python-3.10+-111111?style=for-the-badge&logo=python&logoColor=FFD60A)
![OpenCV](https://img.shields.io/badge/OpenCV-111111?style=for-the-badge&logo=opencv&logoColor=FFD60A)
![FastAPI](https://img.shields.io/badge/FastAPI-111111?style=for-the-badge&logo=fastapi&logoColor=FFD60A)
![TypeScript](https://img.shields.io/badge/TypeScript-111111?style=for-the-badge&logo=typescript&logoColor=FFD60A)
![React](https://img.shields.io/badge/React_19-111111?style=for-the-badge&logo=react&logoColor=FFD60A)
![Express](https://img.shields.io/badge/Express_5-111111?style=for-the-badge&logo=express&logoColor=FFD60A)

[Demo](#demo) · [Use it without seeing](#use-it-without-seeing) · [How it works](#how-it-works) · [Accuracy](#accuracy) · [Limits](#limits) · [Permission](#permission)

</div>

## Demo

<div align="center">
<img src="docs/demo.gif" width="100%" alt="Screen recording. A photo of handwritten-style Braille is read as four lines of text. The app moves through it by line and word, shows the cells it found, then switches to dark mode and turns typed text into Braille.">
</div>

<table>
<tr>
<td width="50%" valign="top">

### Read
Handwritten, raised or printed Braille, from the camera, a photo or a paused video. It turns pages that are upside down or sideways.

</td>
<td width="50%" valign="top">

### Listen
Hear the whole page, or move by line and word, and have any word spelled out letter by letter.

</td>
</tr>
<tr>
<td valign="top">

### Understand
Both grades of Unified English Braille (UEB): capitals, numbers, punctuation and contractions such as "the" and "receive".

</td>
<td valign="top">

### Trust
It says how clear the match was. If it cannot read a page well enough, it says so and does not guess.

</td>
</tr>
</table>

You can also type text and get Braille back, including a `.brf` file for an embosser.

## Use it without seeing

Press the large **Voice mode** button near the top of the page. From then on the app speaks every step.

1. Press <kbd>C</kbd>. The camera opens.
2. Hold the page in front of it. The app says "bring the page closer", "move the page to your left" or "hold still".
3. When the page is in view and steady, it takes the photo itself, with a sound and a vibration, and reads the text aloud.

| Key | What it does |
|---|---|
| <kbd>C</kbd> | Open or close the camera |
| <kbd>O</kbd> | Choose a photo |
| <kbd>R</kbd> | Read everything, or stop |
| <kbd>↓</kbd> <kbd>↑</kbd> | Next and previous line |
| <kbd>→</kbd> <kbd>←</kbd> | Next and previous word |
| <kbd>S</kbd> | Spell the word |
| <kbd>+</kbd> <kbd>−</kbd> | Speak faster or slower |
| <kbd>Esc</kbd> | Stop talking |
| <kbd>H</kbd> | Hear the keys |

**Using a screen reader?** Leave voice mode off. Every message goes to your screen reader, all controls have names, and focus moves to the text when it is ready. The single-letter keys work only in voice mode, so they do not clash with your own.

For people with low vision there are four text sizes, a dark mode, strong contrast and [Atkinson Hyperlegible](https://www.brailleinstitute.org/freefont/), a typeface made for low vision.

## How it works

<div align="center">
<img src="docs/how-it-works.svg" width="100%" alt="Animation of the four steps: find the dots, straighten the page, fit the Braille grid, translate to text. The example reads hello world.">
</div>

```mermaid
flowchart LR
    A([Photo]) --> B[Even out<br>the light]
    B --> C[Neural network finds<br>cells and raised dots]
    C --> D{Clear enough?}
    D -- no --> F([Says what<br>went wrong])
    D -- yes --> E[Follow each line,<br>find the spaces]
    E --> G[Turn the page<br>the right way up]
    G --> H[Apply the<br>UEB rules]
    H --> I([Text and speech])

    classDef key fill:#FFD60A,stroke:#111,color:#111
    class A,I key
```

<details>
<summary><b>Finding the cells</b></summary>

<br>

A small neural network looks at the photo and marks the centre of every Braille cell and which of its six dots are raised. It learned this from photos of real pages, including handwritten ones, so it copes with shadows, bent paper and dots that are not quite in line. It has about 197,000 weights, takes up 0.8 MB and runs on an ordinary processor through OpenCV. Nothing is sent to the internet.

Faint cells get a second look: a mark that is too weak on its own is accepted when it sits exactly where the next cell on a line should be. This recovers single dots such as the capital sign.

</details>

<details>
<summary><b>Following the lines</b></summary>

<br>

Cells are joined from left to right, and each line is allowed to slope or bend a little as it goes. A gap wider than one cell is a space.

</details>

<details>
<summary><b>Which way up?</b></summary>

<br>

Every letter has a dot in the top row, and only some have one in the bottom row. On a page that is upside down it is the other way round, so the app can tell and turns the page.

</details>

<details>
<summary><b>A second reader that needs no training</b></summary>

<br>

If the network finds nothing, a second method measures the Braille grid directly: it finds round dots, works out the tilt and spacing, and decides which position each dot fills. This suits clean print, reference cards and screenshots.

</details>

<details>
<summary><b>Translating the cells</b></summary>

<br>

The app applies the UEB rules: indicators, numbers, wordsigns, groupsigns and shortforms. The same sign can mean different things by position. For example, `⠃` is "b" inside a word but "but" on its own in contracted Braille. Uncontracted pages are recognised because they spell out words that contracted Braille would shorten.

</details>

## Accuracy

<div align="center">
<img src="docs/accuracy.svg" width="100%" alt="Braille cells read correctly on real photos. Handwritten pages: before 48 percent, now 99.5 percent. Photos sent in by users: before 12 percent, now 94.5 percent.">
</div>

Measured on real photographs that were kept out of training, from the [Angelina Braille Images Dataset](https://github.com/IlyaOvodov/AngelinaDataset). A cell counts as right only when all six dots are right. "Before" is version 5 of this app.

| Test | Size | Right | Extra or wrong cells among those returned |
|---|---|---|---|
| Handwritten pages | 6 photos, 1,413 cells | **99.5%** | 2.0% |
| Photos sent in by users of another Braille app | 50 photos, 13,013 cells | **94.5%** | 10.9% |
| Generated pen-drawn English pages | 20 pages, 464 words | **96.3%** of whole words | |
| Generated raised-dot English pages | 20 pages, 464 words | **91.8%** of whole words | |

> [!IMPORTANT]
> Most of the real photos are Russian Braille. The dots are the same in every language, but accuracy on photos of real **English** pages has not been measured yet. The handwritten test is small: six photos. Check important text yourself: do not rely on this app for medicine labels, safety signs or legal papers.

## Limits

- English only. Nemeth (maths), music and eight-dot computer Braille are not supported.
- Very bent pages, deep shadow and strong camera angles still cause mistakes.
- On paper written on both sides, dents from the back can be read as extra letters.
- PDF files are not supported. Use a photo or a screenshot.
- Voice mode uses the voices on your device. Some browsers fetch voices from the internet.

## Permission

**VisionX is not open source.** I, Madhan Kumar T, own it and all rights are reserved. This page is here so that you can see what the app does.

Please ask me before you copy, run, change, share or build on any part of it. Tell me who you are and what you would like to do:

- LinkedIn: [linkedin.com/in/madhankumart](https://www.linkedin.com/in/madhankumart)
- Website: [madhankumart.in](https://madhankumart.in)

If you are blind, teach Braille or work with people who read it, I would be glad to show you the app. The full terms are in [LICENSE](LICENSE).

## Credits

The network was trained on the [Angelina Braille Images Dataset](https://github.com/IlyaOvodov/AngelinaDataset) by Ilya Ovodov, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and on generated pages. Test sentences were translated by [liblouis](https://liblouis.io).

---

<div align="center">

Made by [Madhan Kumar T](https://madhankumart.in) · [LinkedIn](https://www.linkedin.com/in/madhankumart)

© 2026 Madhan Kumar T. All rights reserved.

</div>
