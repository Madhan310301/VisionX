import { useCallback, useEffect, useRef, useState } from "react";

export type SpeechState = "idle" | "playing" | "paused";
const supported = typeof window !== "undefined" && "speechSynthesis" in window;

/** Short spoken confirmations, used when voice guidance is on. */
export function announce(text: string) {
  if (!supported) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

/** Reads a text aloud with the browser's own voices. */
export function useSpeech() {
  const [state, setState] = useState<SpeechState>("idle");
  const [rate, setRate] = useState(1);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceName, setVoiceName] = useState("");
  const [position, setPosition] = useState(-1);
  const current = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    if (!supported) return;
    const load = () => {
      const english = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
      setVoices(english);
      setVoiceName((name) => name || (english.find((v) => v.default) ?? english[0])?.name || "");
    };
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", load);
      window.speechSynthesis.cancel();
    };
  }, []);

  const stop = useCallback(() => {
    current.current = null;
    if (supported) window.speechSynthesis.cancel();
    setState("idle");
    setPosition(-1);
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (!supported || !text.trim()) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const voice = voices.find((v) => v.name === voiceName);
      if (voice) u.voice = voice;
      u.rate = rate;
      // A cancelled utterance still fires "end"; ignore events from old ones
      const mine = () => current.current === u;
      u.onend = u.onerror = () => {
        if (!mine()) return;
        setState("idle");
        setPosition(-1);
      };
      u.onboundary = (e) => {
        if (mine() && e.name === "word") setPosition(e.charIndex);
      };
      current.current = u;
      setState("playing");
      window.speechSynthesis.speak(u);
    },
    [rate, voices, voiceName],
  );

  const toggle = useCallback(
    (text: string) => {
      if (state === "playing") {
        window.speechSynthesis.pause();
        setState("paused");
      } else if (state === "paused") {
        window.speechSynthesis.resume();
        setState("playing");
      } else speak(text);
    },
    [state, speak],
  );

  return { supported, state, rate, setRate, voices, voiceName, setVoiceName, position, speak, toggle, stop };
}
