"""
Unified English Braille (UEB) back-translation: Braille cells -> print text.

A cell is an integer 0-63 where bit 0 is dot 1 and bit 5 is dot 6, the same
layout Unicode uses, so chr(0x2800 + cell) is the matching Braille character.

The rules follow the UEB rulebook: indicators, numbers, punctuation, wordsigns,
groupsigns and shortforms. Nothing here guesses at spelling. A pattern with no
meaning in its position is returned as UNKNOWN so the reader can see the gap.
"""

UNKNOWN = "\ufffd"


def cell(dots):
    """cell("125") -> integer for dots 1, 2 and 5."""
    value = 0
    for d in str(dots):
        value |= 1 << (int(d) - 1)
    return value


def to_unicode(cells):
    return "".join(chr(0x2800 + c) for c in cells)


_LETTER_DOTS = {
    "a": "1", "b": "12", "c": "14", "d": "145", "e": "15", "f": "124", "g": "1245",
    "h": "125", "i": "24", "j": "245", "k": "13", "l": "123", "m": "134", "n": "1345",
    "o": "135", "p": "1234", "q": "12345", "r": "1235", "s": "234", "t": "2345",
    "u": "136", "v": "1236", "w": "2456", "x": "1346", "y": "13456", "z": "1356",
}
LETTERS = {cell(d): ch for ch, d in _LETTER_DOTS.items()}
DIGITS = {cell(_LETTER_DOTS[l]): n for l, n in zip("abcdefghij", "1234567890")}

CAPITAL, NUMERIC, GRADE1 = cell("6"), cell("3456"), cell("56")
DOT4, DOT5 = cell("4"), cell("5")
DOTS45, DOTS456, DOTS46 = cell("45"), cell("456"), cell("46")
HYPHEN, APOSTROPHE = cell("36"), cell("3")
QUESTION_OR_QUOTE = cell("236")

PUNCTUATION = {
    cell("2"): ",", cell("23"): ";", cell("25"): ":", cell("256"): ".",
    cell("235"): "!", cell("236"): "?", cell("356"): "\u201d", APOSTROPHE: "'", HYPHEN: "-",
}
# Two-cell symbols
SYMBOLS = {
    (DOT5, cell("126")): "(", (DOT5, cell("345")): ")",
    (DOTS46, cell("126")): "[", (DOTS46, cell("345")): "]",
    (DOT5, cell("235")): "+", (DOT5, cell("36")): "-", (DOT5, cell("236")): "\u00d7",
    (DOT5, cell("34")): "\u00f7", (DOT5, cell("2356")): "=",
    (DOT4, cell("1")): "@", (DOT4, cell("12346")): "&", (DOT4, cell("234")): "$",
    (DOT4, cell("123")): "\u00a3", (DOT4, cell("15")): "\u20ac",
    (DOTS46, cell("356")): "%", (DOTS456, cell("34")): "/", (DOTS456, cell("1456")): "#",
    (DOT5, cell("35")): "*", (CAPITAL, cell("36")): "\u2013",
    (CAPITAL, cell("236")): "\u2018", (CAPITAL, cell("356")): "\u2019",
    (DOTS45, cell("236")): "\u201c", (DOTS45, cell("356")): "\u201d",
}

# Contractions that stand for a whole word when the cell stands alone
WORDSIGNS = {
    **{cell(_LETTER_DOTS[l]): w for l, w in {
        "b": "but", "c": "can", "d": "do", "e": "every", "f": "from", "g": "go",
        "h": "have", "j": "just", "k": "knowledge", "l": "like", "m": "more", "n": "not",
        "p": "people", "q": "quite", "r": "rather", "s": "so", "t": "that", "u": "us",
        "v": "very", "w": "will", "x": "it", "y": "you", "z": "as",
    }.items()},
    cell("16"): "child", cell("146"): "shall", cell("1456"): "this", cell("156"): "which",
    cell("1256"): "out", cell("34"): "still",
}
LOWER_WORDSIGNS = {
    cell("23"): "be", cell("26"): "enough", cell("236"): "his",
    cell("35"): "in", cell("356"): "was", cell("2356"): "were",
}
# Strong contractions and groupsigns: allowed in any position in a word
GROUPSIGNS = {
    cell("12346"): "and", cell("123456"): "for", cell("12356"): "of", cell("2346"): "the",
    cell("23456"): "with", cell("16"): "ch", cell("126"): "gh", cell("146"): "sh",
    cell("1456"): "th", cell("156"): "wh", cell("1246"): "ed", cell("12456"): "er",
    cell("1256"): "ou", cell("246"): "ow", cell("34"): "st", cell("346"): "ing",
    cell("345"): "ar",
}
LOWER_START = {cell("23"): "be", cell("25"): "con", cell("256"): "dis"}
LOWER_MIDDLE = {cell("2"): "ea", cell("23"): "bb", cell("25"): "cc", cell("235"): "ff", cell("2356"): "gg"}
LOWER_ANY = {cell("26"): "en", cell("35"): "in"}


def _letter_map(mapping):
    return {cell(_LETTER_DOTS[k]): v for k, v in mapping.items()}


INITIAL_CONTRACTIONS = {
    DOT5: {
        **_letter_map({
            "d": "day", "e": "ever", "f": "father", "h": "here", "k": "know", "l": "lord",
            "m": "mother", "n": "name", "o": "one", "p": "part", "q": "question", "r": "right",
            "s": "some", "t": "time", "u": "under", "w": "work", "y": "young",
        }),
        cell("2346"): "there", cell("16"): "character", cell("1456"): "through",
        cell("156"): "where", cell("1256"): "ought",
    },
    DOTS45: {**_letter_map({"u": "upon", "w": "word"}),
             cell("2346"): "these", cell("1456"): "those", cell("156"): "whose"},
    DOTS456: {**_letter_map({"c": "cannot", "h": "had", "m": "many", "s": "spirit", "w": "world"}),
              cell("2346"): "their"},
}
FINAL_GROUPSIGNS = {
    DOTS46: _letter_map({"d": "ound", "e": "ance", "n": "sion", "s": "less", "t": "ount"}),
    GRADE1: _letter_map({"e": "ence", "g": "ong", "l": "ful", "n": "tion", "s": "ness", "t": "ment", "y": "ity"}),
}

SHORTFORMS = {
    "ab": "about", "abv": "above", "ac": "according", "acr": "across", "af": "after",
    "afn": "afternoon", "afw": "afterward", "ag": "again", "agst": "against", "alm": "almost",
    "alr": "already", "al": "also", "alth": "although", "alt": "altogether", "alw": "always",
    "bec": "because", "bef": "before", "beh": "behind", "bel": "below", "ben": "beneath",
    "bes": "beside", "bet": "between", "bey": "beyond", "bl": "blind", "brl": "braille",
    "chn": "children", "concv": "conceive", "cd": "could", "dcv": "deceive", "dcl": "declare",
    "ei": "either", "fst": "first", "fr": "friend", "gd": "good", "grt": "great",
    "herf": "herself", "hm": "him", "hmf": "himself", "imm": "immediate", "xs": "its",
    "xf": "itself", "lr": "letter", "ll": "little", "mch": "much", "mst": "must",
    "myf": "myself", "nec": "necessary", "nei": "neither", "onef": "oneself",
    "ourvs": "ourselves", "pd": "paid", "percv": "perceive", "perh": "perhaps", "qk": "quick",
    "rcv": "receive", "rjc": "rejoice", "sd": "said", "shd": "should", "sch": "such",
    "themvs": "themselves", "thyf": "thyself", "td": "today", "tgr": "together",
    "tm": "tomorrow", "tn": "tonight", "wd": "would", "yr": "your", "yrf": "yourself",
    "yrvs": "yourselves",
}
# Endings that may follow a shortform inside a longer word
_SHORTFORM_ENDINGS = ("s", "'s", "ly", "ness", "ship", "ful", "er", "est", "ing", "ed", "ward", "wards", "y")

_OPENING = {QUESTION_OR_QUOTE, cell("36")}
_CLOSING = {cell("2"), cell("23"), cell("25"), cell("256"), cell("235"), cell("236"), cell("356"), HYPHEN}
_DECIMAL_POINT, _DIGIT_COMMA = cell("256"), cell("2")


def _expand_shortform(letters):
    """letters: the word spelled out, only when it was built from plain letters."""
    if letters in SHORTFORMS:
        return SHORTFORMS[letters]
    if letters in ("rcvd", "dcvd", "dcld", "percvd", "concvd", "rjcd"):
        return SHORTFORMS[letters[:-1]] + "d"
    if letters.startswith("un") and letters[2:] in SHORTFORMS:
        return "un" + SHORTFORMS[letters[2:]]
    for ending in _SHORTFORM_ENDINGS:
        stem = letters[: -len(ending)]
        if letters.endswith(ending) and len(stem) >= 2 and stem in ("fr", "gd", "grt", "bl", "brl", "lr", "ll", "qk", "nec", "chn", "imm", "tm", "td", "tn", "afn"):
            return SHORTFORMS[stem] + ending
    return None


def _apply_case(text, mode):
    if mode == "word":
        return text.upper()
    if mode == "letter":
        return text[:1].upper() + text[1:]
    return text


class _Result:
    def __init__(self):
        self.parts, self.labels, self.contracted, self.unknown = [], {}, False, 0

    def add(self, text, start, end):
        self.parts.append(text)
        self.labels[start] = text
        for i in range(start + 1, end):
            self.labels.setdefault(i, "")


def _decode_word(word, offset, out, contracted, state):
    """Decode one run of cells that has no blank cell inside it."""
    n = len(word)
    i = 0
    case = "word" if state["capital_passage"] else None
    grade1_word = False
    grade1_next = False
    number = False
    in_letters = False  # have letters already been written in this segment?

    def standing_alone(start, end):
        """True when only opening signs come before and closing punctuation after."""
        before, after = word[:start], word[end:]
        k = len(before)
        while k and before[k - 1] in (CAPITAL, GRADE1):
            k -= 1
        while k and before[k - 1] in _OPENING:
            k -= 1
        if k >= 2 and (before[k - 2], before[k - 1]) == (DOT5, cell("126")):
            k -= 2
        if k and before[k - 1] != HYPHEN:
            return False
        if not after:
            return True
        if after[0] == APOSTROPHE:
            return True
        if len(after) >= 2 and (after[0], after[1]) in ((DOT5, cell("345")), (CAPITAL, cell("36"))):
            return True
        # The capitals terminator can sit between a word and what follows it
        if len(after) >= 2 and after[0] == CAPITAL and after[1] == APOSTROPHE:
            return len(after) == 2 or after[2] in _CLOSING
        k = 0
        while k < len(after) and after[k] in _CLOSING:
            if after[k] == HYPHEN:
                return True
            k += 1
        return k == len(after)

    while i < n:
        c = word[i]
        nxt = word[i + 1] if i + 1 < n else None

        # ── Indicators ───────────────────────────────────────────────
        if c == CAPITAL and nxt not in (cell("36"), cell("236"), cell("356")):
            if word[i:i + 3] == [CAPITAL] * 3:
                state["capital_passage"], case = True, "word"
                out.add("", offset + i, offset + i + 3)
                i += 3
            elif word[i:i + 2] == [CAPITAL] * 2:
                case = "word"
                out.add("", offset + i, offset + i + 2)
                i += 2
            elif nxt == APOSTROPHE:
                state["capital_passage"], case = False, None
                out.add("", offset + i, offset + i + 2)
                i += 2
            else:
                case = "letter" if case != "word" else case
                out.add("", offset + i, offset + i + 1)
                i += 1
            number = False
            continue

        if c == NUMERIC:
            number = True
            out.add("", offset + i, offset + i + 1)
            i += 1
            continue

        if number:
            if c in DIGITS:
                out.add(DIGITS[c], offset + i, offset + i + 1)
                i += 1
                in_letters = False
                continue
            if c in (_DECIMAL_POINT, _DIGIT_COMMA) and nxt in DIGITS:
                out.add("." if c == _DECIMAL_POINT else ",", offset + i, offset + i + 1)
                i += 1
                continue
            number = False
            # Contractions are off for letters that directly follow a number
            grade1_word = True

        if c == GRADE1 and not (contracted and in_letters and nxt in FINAL_GROUPSIGNS[GRADE1]):
            if nxt == GRADE1:
                grade1_word = True
                out.add("", offset + i, offset + i + 2)
                i += 2
            else:
                grade1_next = True
                out.add("", offset + i, offset + i + 1)
                i += 1
            continue

        plain = grade1_word or grade1_next or not contracted

        # ── Whole-word signs ─────────────────────────────────────────
        if not plain and standing_alone(i, i + 1):
            sign = WORDSIGNS.get(c)
            if sign is None and n - i == 1 and i == 0:
                sign = LOWER_WORDSIGNS.get(c)
            elif sign is None and c in LOWER_WORDSIGNS and all(x == CAPITAL for x in word[:i]) and i + 1 == n:
                sign = LOWER_WORDSIGNS[c]
            if sign:
                out.add(_apply_case(sign, case), offset + i, offset + i + 1)
                out.contracted = True
                case = case if case == "word" else None
                in_letters = True
                i += 1
                continue

        # ── Shortforms (plain letters and groupsigns, e.g. "brl") ────
        if not plain and not in_letters:
            j, spelled = i, ""
            while j < n:
                piece = LETTERS.get(word[j]) or GROUPSIGNS.get(word[j])
                if piece is None and j == i and word[j] in LOWER_START and n - j > 1:
                    piece = LOWER_START[word[j]]
                if piece is None and word[j] in LOWER_ANY:
                    piece = LOWER_ANY[word[j]]
                if piece is None and word[j] == DOT5 and word[j + 1:j + 2] == [cell("135")]:
                    spelled, j = spelled + "one", j + 2
                    continue
                if piece is None:
                    break
                spelled += piece
                j += 1
            if j - i >= 2 and standing_alone(i, j):
                full = _expand_shortform(spelled)
                if full:
                    out.add(_apply_case(full, case), offset + i, offset + j)
                    out.contracted = True
                    case = case if case == "word" else None
                    in_letters = True
                    i = j
                    continue

        # ── Two-cell contractions ────────────────────────────────────
        if not plain and nxt is not None:
            group = None
            if in_letters and c in FINAL_GROUPSIGNS:
                group = FINAL_GROUPSIGNS[c].get(nxt)
            if group is None and c in INITIAL_CONTRACTIONS:
                group = INITIAL_CONTRACTIONS[c].get(nxt)
            if group:
                out.add(_apply_case(group, case), offset + i, offset + i + 2)
                out.contracted = True
                case = case if case == "word" else None
                in_letters = True
                i += 2
                continue

        if nxt is not None and (c, nxt) in SYMBOLS:
            out.add(SYMBOLS[(c, nxt)], offset + i, offset + i + 2)
            in_letters = False
            grade1_next = False
            i += 2
            continue

        # ── Letters ──────────────────────────────────────────────────
        if c in LETTERS:
            out.add(_apply_case(LETTERS[c], case), offset + i, offset + i + 1)
            case = case if case == "word" else None
            grade1_next = False
            in_letters = True
            i += 1
            continue

        # ── One-cell groupsigns ──────────────────────────────────────
        if not plain:
            group = GROUPSIGNS.get(c)
            more_letters = nxt is not None and (
                nxt in LETTERS or nxt in GROUPSIGNS or nxt in LOWER_ANY or nxt in INITIAL_CONTRACTIONS
                or (nxt in LOWER_MIDDLE and i + 2 < n) or nxt in FINAL_GROUPSIGNS
            )
            if group is None and not in_letters and more_letters:
                group = LOWER_START.get(c)
            if group is None and in_letters and more_letters:
                group = LOWER_MIDDLE.get(c)
            if group is None:
                group = LOWER_ANY.get(c)
            if group:
                out.add(_apply_case(group, case), offset + i, offset + i + 1)
                out.contracted = True
                case = case if case == "word" else None
                in_letters = True
                i += 1
                continue

        # ── Punctuation ──────────────────────────────────────────────
        if c == QUESTION_OR_QUOTE and not in_letters and nxt is not None and i == 0:
            out.add("\u201c", offset + i, offset + i + 1)
            i += 1
            continue
        if c in PUNCTUATION:
            out.add(PUNCTUATION[c], offset + i, offset + i + 1)
            if c != APOSTROPHE:
                in_letters = False
                grade1_word = False
                if c == HYPHEN and case == "word" and not state["capital_passage"]:
                    case = None
            grade1_next = False
            i += 1
            continue

        out.add(UNKNOWN, offset + i, offset + i + 1)
        out.unknown += 1
        grade1_next = False
        i += 1


def decode_line(cells, contracted=True, state=None):
    """
    Decode one line of cells (0 means a blank cell).
    Returns (text, labels, used_contractions, unknown_count); labels[i] is the
    print text that cell i produced.
    """
    state = state if state is not None else {"capital_passage": False}
    out = _Result()
    i, n = 0, len(cells)
    while i < n:
        if cells[i] == 0:
            j = i
            while j < n and cells[j] == 0:
                j += 1
            out.add(" ", i, j)
            i = j
            continue
        j = i
        while j < n and cells[j] != 0:
            j += 1
        _decode_word(list(cells[i:j]), i, out, contracted, state)
        i = j
    return "".join(out.parts).strip(), [out.labels.get(k, "") for k in range(n)], out.contracted, out.unknown


def decode_lines(lines, contracted=True):
    state = {"capital_passage": False}
    return [decode_line(line, contracted, state) for line in lines]
