import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const synth = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing: the setting lasts until the page closes
  }
}

export interface Voice {
  supported: boolean;
  /** Voice mode: the app speaks every step */
  on: boolean;
  setOn: (on: boolean) => void;
  rate: number;
  setRate: (rate: number) => void;
  voices: SpeechSynthesisVoice[];
  voiceName: string;
  setVoiceName: (name: string) => void;
  /** The latest message, also shown to screen readers when voice mode is off */
  message: string;
  /** Tell the person something. Spoken only in voice mode. */
  say: (text: string) => void;
  /** Speak now, whether or not voice mode is on. Later parts wait for earlier ones. */
  speak: (parts: string[], onPart?: (index: number) => void, onDone?: () => void) => void;
  stop: () => void;
}

export function useVoice(): Voice {
  const [on, setOnState] = useState(() => synth !== null && load("vx-voice") === "on");
  const [rate, setRateState] = useState(() => Math.min(3, Math.max(0.5, Number(load("vx-rate")) || 1)));
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceName, setVoiceNameState] = useState(() => load("vx-voice-name") ?? "");
  const [message, setMessage] = useState("");
  const turn = useRef(0);

  useEffect(() => {
    if (!synth) return;
    const refresh = () => setVoices(synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en")));
    refresh();
    synth.addEventListener("voiceschanged", refresh);
    return () => {
      synth.removeEventListener("voiceschanged", refresh);
      synth.cancel();
    };
  }, []);

  const speak = useCallback(
    (parts: string[], onPart?: (index: number) => void, onDone?: () => void) => {
      if (!synth) return;
      const mine = ++turn.current;
      synth.cancel();
      const chosen = voices.find((v) => v.name === voiceName);
      // One utterance per part: browsers cut off very long ones
      const next = (i: number) => {
        if (mine !== turn.current) return;
        if (i >= parts.length) {
          onDone?.();
          return;
        }
        const u = new SpeechSynthesisUtterance(parts[i]);
        u.lang = chosen?.lang ?? "en-US";
        if (chosen) u.voice = chosen;
        u.rate = rate;
        u.onend = () => next(i + 1);
        u.onerror = () => {
          if (mine === turn.current) onDone?.();
        };
        onPart?.(i);
        synth.speak(u);
      };
      next(0);
    },
    [rate, voiceName, voices],
  );

  const stop = useCallback(() => {
    turn.current++;
    synth?.cancel();
  }, []);

  const say = useCallback(
    (text: string) => {
      setMessage(text);
      if (on) speak([text]);
    },
    [on, speak],
  );

  const setOn = useCallback((value: boolean) => {
    setOnState(value);
    save("vx-voice", value ? "on" : "off");
  }, []);
  const setRate = useCallback((value: number) => {
    const next = Math.min(3, Math.max(0.5, Math.round(value * 10) / 10));
    setRateState(next);
    save("vx-rate", String(next));
  }, []);
  const setVoiceName = useCallback((name: string) => {
    setVoiceNameState(name);
    save("vx-voice-name", name);
  }, []);

  return useMemo(
    () => ({ supported: synth !== null, on, setOn, rate, setRate, voices, voiceName, setVoiceName, message, say, speak, stop }),
    [on, setOn, rate, setRate, voices, voiceName, setVoiceName, message, say, speak, stop],
  );
}

const NAMES: Record<string, string> = {
  ".": "full stop", ",": "comma", "?": "question mark", "!": "exclamation mark", ":": "colon", ";": "semicolon",
  "-": "hyphen", "'": "apostrophe", "(": "open bracket", ")": "close bracket", "/": "slash", "\u201c": "open quote",
  "\u201d": "close quote", '"': "quote", "\ufffd": "unreadable cell",
};

/** Turns "Hi." into "capital H, i, full stop" */
export function spelling(word: string): string[] {
  return Array.from(word).map((ch) => NAMES[ch] ?? (/[A-Z]/.test(ch) ? `capital ${ch}` : ch));
}

export interface Reader {
  lines: string[];
  line: number;
  word: number;
  playing: boolean;
  toggle: () => void;
  readAll: (intro?: string) => void;
  stop: () => void;
  moveLine: (by: number) => void;
  moveWord: (by: number) => void;
  spell: () => void;
}

/** Moves through a text by line, word and letter, speaking as it goes. */
export function useReader(text: string, voice: Voice): Reader {
  const lines = useMemo(() => text.split("\n").filter((l) => l.trim()), [text]);
  const [line, setLine] = useState(-1);
  const [word, setWord] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const { speak, stop: silence } = voice;

  useEffect(() => {
    setLine(-1);
    setWord(-1);
    setPlaying(false);
  }, [text]);

  const readable = (s: string) => s.replaceAll("\ufffd", " unreadable ");
  const readFrom = useCallback(
    (start: number, intro?: string) => {
      if (!lines.length) return;
      const parts = [...(intro ? [intro] : []), ...lines.slice(start).map(readable)];
      const offset = intro ? start - 1 : start;
      setWord(-1);
      setPlaying(true);
      speak(
        parts,
        (i) => {
          if (i + offset >= start) setLine(i + offset);
        },
        () => {
          setPlaying(false);
          setLine(-1);
        },
      );
    },
    [lines, speak],
  );

  const stop = useCallback(() => {
    silence();
    setPlaying(false);
  }, [silence]);

  const toggle = useCallback(() => {
    if (playing) stop();
    else readFrom(Math.max(0, line));
  }, [playing, stop, readFrom, line]);

  const moveLine = useCallback(
    (by: number) => {
      if (!lines.length) return;
      const to = line + by;
      setPlaying(false);
      setWord(-1);
      if (to < 0) {
        setLine(0);
        speak([`Start. ${readable(lines[0])}`]);
      } else if (to >= lines.length) {
        setLine(lines.length - 1);
        speak(["End of the text."]);
      } else {
        setLine(to);
        speak([readable(lines[to])]);
      }
    },
    [line, lines, speak],
  );

  const moveWord = useCallback(
    (by: number) => {
      if (!lines.length) return;
      let l = Math.max(0, line);
      let w = line < 0 ? 0 : word + by;
      const count = (i: number) => lines[i].trim().split(/\s+/).length;
      if (w >= count(l)) {
        if (l + 1 >= lines.length) {
          speak(["End of the text."]);
          return;
        }
        l += 1;
        w = 0;
      } else if (w < 0) {
        if (l === 0) w = 0;
        else {
          l -= 1;
          w = count(l) - 1;
        }
      }
      setPlaying(false);
      setLine(l);
      setWord(w);
      speak([readable(lines[l].trim().split(/\s+/)[w])]);
    },
    [line, word, lines, speak],
  );

  const spell = useCallback(() => {
    if (!lines.length) return;
    const l = Math.max(0, line);
    const w = Math.max(0, word);
    const target = lines[l].trim().split(/\s+/)[w];
    setPlaying(false);
    setLine(l);
    setWord(w);
    speak([target, spelling(target).join(", ")]);
  }, [line, word, lines, speak]);

  const readAll = useCallback((intro?: string) => readFrom(0, intro), [readFrom]);
  return { lines, line, word, playing, toggle, readAll, stop, moveLine, moveWord, spell };
}
