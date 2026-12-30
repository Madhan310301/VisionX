/** Print text to uncontracted Unified English Braille (UEB). */

export interface BrailleCell {
  /** Text shown under the cell */
  label: string;
  /** Text read by screen readers */
  name: string;
  braille: string;
  dots: number[];
}

const LETTERS = "⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚⠅⠇⠍⠝⠕⠏⠟⠗⠎⠞⠥⠧⠺⠭⠽⠵";
const DIGITS: Record<string, string> = {
  "1": "⠁", "2": "⠃", "3": "⠉", "4": "⠙", "5": "⠑", "6": "⠋", "7": "⠛", "8": "⠓", "9": "⠊", "0": "⠚",
};
const SYMBOLS: Record<string, string> = {
  ",": "⠂", ";": "⠆", ":": "⠒", ".": "⠲", "!": "⠖", "?": "⠦", "'": "⠄", "’": "⠄", "‘": "⠠⠦", "-": "⠤",
  "–": "⠠⠤", "“": "⠦", "”": "⠴", "(": "⠐⠣", ")": "⠐⠜", "[": "⠨⠣", "]": "⠨⠜", "/": "⠸⠌",
  "+": "⠐⠖", "=": "⠐⠶", "×": "⠐⠦", "÷": "⠐⠌", "*": "⠐⠔", "@": "⠈⠁", "&": "⠈⠯", "#": "⠸⠹",
  "%": "⠨⠴", $: "⠈⠎", "£": "⠈⠇", "€": "⠈⠑",
};
const CAPITAL = "⠠";
const NUMBER = "⠼";
const LETTER_SIGN = "⠰";

/** North American ASCII Braille, the character set used inside .brf files. */
const BRF = " A1B'K2L@CIF/MSP\"E3H9O6R^DJG>NTQ,*5<-U8V.%[$+X!&;:4\\0Z7(_?W]#Y)=";

export function dotsOf(cell: string): number[] {
  const bits = cell.charCodeAt(0) - 0x2800;
  return [1, 2, 3, 4, 5, 6].filter((d) => bits & (1 << (d - 1)));
}

const letterCell = (ch: string) => LETTERS[ch.toLowerCase().charCodeAt(0) - 97];
const isLetter = (ch: string | undefined) => !!ch && /^[a-z]$/i.test(ch);
const isUpper = (ch: string | undefined) => !!ch && /^[A-Z]$/.test(ch);
const isDigit = (ch: string | undefined) => !!ch && /^[0-9]$/.test(ch);

export function textToBraille(text: string): { braille: string; cells: BrailleCell[]; skipped: string[] } {
  const cells: BrailleCell[] = [];
  const skipped = new Set<string>();
  const chars = Array.from(text);
  let inNumber = false;
  let capitalWord = false;
  let quoteOpen = false;

  const add = (braille: string, label: string, name: string) => {
    Array.from(braille).forEach((cell, i) =>
      cells.push({ braille: cell, label: i === 0 ? label : "", name: i === 0 ? name : `${name}, continued`, dots: dotsOf(cell) }),
    );
  };

  chars.forEach((ch, i) => {
    const next = chars[i + 1];

    if (isDigit(ch)) {
      if (!inNumber) add(NUMBER, "number", "number sign");
      inNumber = true;
      capitalWord = false;
      add(DIGITS[ch], ch, ch);
      return;
    }
    if (inNumber && (ch === "." || ch === ",") && isDigit(next)) {
      add(SYMBOLS[ch], ch, ch === "." ? "decimal point" : "comma");
      return;
    }

    if (isLetter(ch)) {
      // Straight after a number, a to j would be read as another digit
      if (inNumber && /[a-j]/.test(ch)) add(LETTER_SIGN, "letter", "letter sign");
      inNumber = false;
      if (isUpper(ch)) {
        if (!capitalWord) {
          if (isUpper(next)) {
            add(CAPITAL + CAPITAL, "capitals", "capital word sign");
            capitalWord = true;
          } else add(CAPITAL, "capital", "capital sign");
        }
      } else if (capitalWord) {
        add(CAPITAL + SYMBOLS["'"], "end capitals", "end of capitals");
        capitalWord = false;
      }
      add(letterCell(ch), ch, ch);
      return;
    }

    inNumber = false;
    capitalWord = false;
    if (ch === "\n") {
      cells.push({ braille: "\n", label: "", name: "new line", dots: [] });
    } else if (/\s/.test(ch)) {
      add("⠀", "", "space");
    } else if (ch === '"') {
      quoteOpen = !quoteOpen;
      add(quoteOpen ? "⠦" : "⠴", ch, quoteOpen ? "opening quote" : "closing quote");
    } else if (SYMBOLS[ch]) {
      add(SYMBOLS[ch], ch, ch);
    } else {
      skipped.add(ch);
    }
  });

  return { braille: cells.map((c) => c.braille).join(""), cells, skipped: [...skipped] };
}

/** Lines of at most 40 cells, broken between words, as embossers expect. */
export function toBrf(braille: string, width = 40): string {
  const lines: string[] = [];
  for (const paragraph of braille.split("\n")) {
    let line = "";
    for (let word of paragraph.split("⠀")) {
      if (line && line.length + 1 + word.length > width) {
        lines.push(line);
        line = "";
      }
      while (word.length > width) {
        lines.push(word.slice(0, width));
        word = word.slice(width);
      }
      line = line ? `${line}⠀${word}` : word;
    }
    lines.push(line);
  }
  const ascii = (cell: string) => BRF[cell.charCodeAt(0) - 0x2800] ?? " ";
  return lines.map((l) => Array.from(l).map(ascii).join("")).join("\r\n") + "\r\n";
}
