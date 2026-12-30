import { useCallback, useEffect, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { useQueryClient } from "@tanstack/react-query";
import {
  useProcessBrailleImage,
  useCorrectBrailleText,
  useListScans,
  useCreateScan,
  useDeleteScan,
  getListScansQueryKey,
  getGetScanStatsQueryKey,
} from "@workspace/api-client-react";
import { CameraInput } from "@/components/CameraInput";
import { VideoUploadInput } from "@/components/VideoUploadInput";
import { ResultsPanel, Tips, kindOf, summary, type Reading } from "@/components/ResultsPanel";
import { TextToBraille } from "@/components/TextToBraille";
import { useReader, useVoice } from "@/lib/voice";
import { play } from "@/lib/sound";

type Mode = "upload" | "camera" | "video";
type Grade = "auto" | "grade1" | "grade2";

const CLEANED_BY: Record<string, string> = {
  "local-rules": "Spacing only",
  "gemini-flash": "Gemini",
  "local-ollama-mistral": "Mistral on this computer",
};
const SIZES = [1, 1.15, 1.3, 1.5];

const KEYS: Array<[string, string]> = [
  ["C", "open or close the camera"],
  ["O", "choose a photo"],
  ["R", "read everything, or stop"],
  ["Down and Up", "next and previous line"],
  ["Right and Left", "next and previous word"],
  ["S", "spell the word"],
  ["Plus and Minus", "speak faster or slower"],
  ["Escape", "stop talking"],
  ["H", "hear these keys again"],
];
const WELCOME = "Voice mode is on. Press C for the camera, or O to choose a photo. Press H to hear all the keys.";
const KEYS_SPOKEN = KEYS.map(([key, does]) => `${key}: ${does}.`);

/** Display settings are remembered, but the app works without storage. */
function remembered<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key) as T | null;
    return value && allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}
function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing: the setting simply lasts until the page closes
  }
}

function errorText(err: unknown): string {
  const e = err as { status?: number; data?: { error?: string } | null } | null;
  if (typeof e?.data?.error === "string") return e.data.error;
  if (e?.status === 413) return "This photo is too large. Try one under 30 MB.";
  return "The app could not reach its server. Check that the backend is running, then try again.";
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function Home() {
  const queryClient = useQueryClient();
  const voice = useVoice();
  const { say, speak } = voice;
  const [cameraOpen, setCameraOpen] = useState(false);
  const [video, setVideo] = useState<File | null>(null);
  const [grade, setGrade] = useState<Grade>("auto");
  const [reading, setReading] = useState<Reading | null>(null);
  const [openScan, setOpenScan] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [size, setSize] = useState(() => Number(remembered("vx-size", ["0", "1", "2", "3"], "0")));
  const [theme, setTheme] = useState(() => {
    const system = window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    return remembered("vx-theme", ["light", "dark"], system);
  });
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const cameraButton = useRef<HTMLButtonElement>(null);
  const videoPicker = useRef<HTMLInputElement>(null);

  const process = useProcessBrailleImage();
  const correct = useCorrectBrailleText();
  const createScan = useCreateScan();
  const deleteScan = useDeleteScan();
  const { data } = useListScans({ limit: 30 });
  const scans = Array.isArray(data) ? data : undefined;

  const past = scans?.find((s) => s.id === openScan);
  const shown: Reading | null = past
    ? {
        text: past.correctedText,
        confidence: past.confidence,
        brailleSystem: past.brailleSystem ?? "unknown",
        lineCount: past.lineCount ?? null,
        warnings: [],
      }
    : reading;
  const reader = useReader(shown?.text ?? "", voice);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    remember("vx-theme", theme);
  }, [theme]);
  useEffect(() => {
    document.documentElement.style.fontSize = `${SIZES[size] * 100}%`;
    remember("vx-size", String(size));
  }, [size]);

  // A quiet tick while the photo is being read, so silence never means "is it broken?"
  useEffect(() => {
    if (!busy) return;
    const tick = setInterval(() => play("working"), 1200);
    return () => clearInterval(tick);
  }, [busy]);

  // Read a new result aloud once it is on the page
  const announced = useRef<Reading | null>(null);
  const { readAll } = reader;
  useEffect(() => {
    if (!reading || past || announced.current === reading) return;
    announced.current = reading;
    resultHeading.current?.focus();
    if (reading.text) {
      play("done");
      const intro = summary(reading);
      if (voice.on) readAll(intro);
      else say(intro);
    } else {
      play("problem");
      say(`No Braille was read. ${reading.warnings.join(" ")}${voice.on ? " Press C to try the camera again." : ""}`);
    }
  }, [reading, past, voice.on, readAll, say]);

  const readImage = useCallback(async (dataUrl: string, mimeType: string, mode: Mode) => {
    setCameraOpen(false);
    setVideo(null);
    setBusy(true);
    setError("");
    setReading(null);
    setOpenScan(null);
    say("Reading the Braille.");
    try {
      const result = await process.mutateAsync({
        data: { imageBase64: dataUrl.replace(/^data:[^;]+;base64,/, ""), mimeType, mode, scanMode: grade },
      });
      let text = result.rawText;
      let cleanedBy = "local-rules";
      if (text) {
        try {
          const cleaned = await correct.mutateAsync({ data: { rawText: text, brailleSystem: result.brailleSystem } });
          text = cleaned.correctedText;
          cleanedBy = cleaned.llmEngine ?? cleanedBy;
        } catch {
          // The clean-up is optional; the text as read is still useful
        }
      }
      setReading({
        text,
        confidence: result.confidence,
        brailleSystem: result.brailleSystem,
        lineCount: result.lineCount,
        warnings: result.warnings ?? [],
        image: dataUrl,
        braille: result.brailleUnicode,
        regions: result.regions,
        cellCount: result.cellCount,
        dotCount: result.dotCount,
        tiltDegrees: result.tiltDegrees,
        processingMs: result.processingMs,
        cleanedBy: CLEANED_BY[cleanedBy] ?? cleanedBy,
      });
      if (!text) return;
      try {
        await createScan.mutateAsync({
          data: {
            mode, rawText: result.rawText, correctedText: text, confidence: result.confidence,
            lineCount: result.lineCount, brailleSystem: result.brailleSystem,
          },
        });
        void queryClient.invalidateQueries({ queryKey: getListScansQueryKey() });
        void queryClient.invalidateQueries({ queryKey: getGetScanStatsQueryKey() });
      } catch {
        // The reading is on screen; only the list of past readings misses it
      }
    } catch (err) {
      const message = errorText(err);
      setError(message);
      play("problem");
      say(message);
    } finally {
      setBusy(false);
    }
  }, [grade, say, process, correct, createScan, queryClient]);

  const addPhoto = useCallback(async (accepted: File[], rejected: unknown[] = []) => {
    const file = accepted[0];
    if (!file) {
      if (rejected.length) {
        const message = "That file is not a photo this app can open. Use a JPEG, PNG or WebP image.";
        setError(message);
        say(message);
      }
      return;
    }
    try {
      await readImage(await readFile(file), file.type, "upload");
    } catch {
      setError("The photo could not be opened. Try another one.");
    }
  }, [readImage, say]);

  const { getRootProps, getInputProps, isDragActive, open: choosePhoto } = useDropzone({
    onDrop: (accepted, rejected) => void addPhoto(accepted, rejected),
    accept: { "image/jpeg": [], "image/png": [], "image/webp": [] },
    multiple: false,
    noClick: true,
    noKeyboard: true,
    disabled: busy,
  });

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (file && !busy) void addPhoto([file]);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [busy, addPhoto]);

  const toggleCamera = useCallback(() => {
    if (busy) return;
    setVideo(null);
    setError("");
    if (cameraOpen) {
      setCameraOpen(false);
      say("Camera closed.");
      cameraButton.current?.focus();
    } else {
      reader.stop();
      setCameraOpen(true);
    }
  }, [busy, cameraOpen, say, reader]);

  const toggleVoice = () => {
    const next = !voice.on;
    greeted.current = true;
    voice.setOn(next);
    if (next) speak([WELCOME]);
    else reader.stop();
  };

  // Someone who left voice mode on should hear the app when it opens. Browsers
  // allow speech only after a key or tap, so greet on the first one.
  const greeted = useRef(false);
  const voiceOn = voice.on;
  useEffect(() => {
    const greet = (e: Event) => {
      if (!greeted.current && voiceOn && !(e.target as HTMLElement).closest?.(".btn-voice")) speak([WELCOME]);
      greeted.current = true;
    };
    window.addEventListener("keydown", greet, { capture: true, once: true });
    window.addEventListener("pointerdown", greet, { capture: true, once: true });
    return () => {
      window.removeEventListener("keydown", greet, { capture: true });
      window.removeEventListener("pointerdown", greet, { capture: true });
    };
  }, [voiceOn, speak]);

  // Single keys work only in voice mode, which the person turned on and can turn
  // off, so they never get in the way of a screen reader or of typing.
  const shortcuts = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcuts.current = (e) => {
    if (!voice.on || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select, summary, [contenteditable]")) return;
    const has = Boolean(shown?.text);
    const nothing = () => say("There is no text yet. Press C for the camera, or O to choose a photo.");
    const actions: Record<string, () => void> = {
      c: toggleCamera,
      o: () => { if (!busy) { reader.stop(); choosePhoto(); } },
      r: has ? reader.toggle : nothing,
      arrowdown: has ? () => reader.moveLine(1) : nothing,
      arrowup: has ? () => reader.moveLine(-1) : nothing,
      arrowright: has ? () => reader.moveWord(1) : nothing,
      arrowleft: has ? () => reader.moveWord(-1) : nothing,
      s: has ? reader.spell : nothing,
      "+": () => voice.setRate(voice.rate + 0.2),
      "=": () => voice.setRate(voice.rate + 0.2),
      "-": () => voice.setRate(voice.rate - 0.2),
      escape: reader.stop,
      h: () => speak(KEYS_SPOKEN),
    };
    const action = actions[e.key.toLowerCase()];
    if (!action) return;
    e.preventDefault();
    action();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => shortcuts.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Say the new speed at the new speed
  const firstRate = useRef(true);
  useEffect(() => {
    if (firstRate.current) {
      firstRate.current = false;
      return;
    }
    speak([`Speed ${voice.rate.toFixed(1)}`]);
    // Only a change of speed or voice should trigger this
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.rate, voice.voiceName]);

  const removeScan = async (id: number) => {
    try {
      await deleteScan.mutateAsync({ id });
      if (openScan === id) setOpenScan(null);
      say("Reading deleted.");
      void queryClient.invalidateQueries({ queryKey: getListScansQueryKey() });
    } catch {
      setError("That reading could not be deleted. Try again.");
    }
  };

  return (
    <div {...getRootProps({ role: undefined, tabIndex: undefined })} className={isDragActive ? "page is-over" : "page"}>
      <input {...getInputProps({ "aria-hidden": true, tabIndex: -1 })} data-testid="input-image-upload" />
      <input ref={videoPicker} type="file" accept="video/mp4,video/webm,video/quicktime" hidden data-testid="input-video-upload"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) {
            setCameraOpen(false);
            setError("");
            setVideo(file);
          }
        }} />
      <a href="#main" className="skip">Skip to content</a>

      <header className="top">
        <div className="wrap top-in">
          <p className="brand">
            <span className="cell cell-brand" aria-hidden="true">
              {[1, 0, 1, 0, 1, 1].map((on, i) => <i key={i} data-on={!!on} />)}
            </span>
            VisionX
          </p>
          <div className="controls" role="group" aria-label="Display">
            <button type="button" className="btn btn-small" onClick={() => setSize((s) => Math.max(0, s - 1))} disabled={size === 0}>A−<span className="sr-only"> smaller text</span></button>
            <button type="button" className="btn btn-small" onClick={() => setSize((s) => Math.min(SIZES.length - 1, s + 1))} disabled={size === SIZES.length - 1}>A+<span className="sr-only"> larger text</span></button>
            <button type="button" className="btn btn-small" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
              {theme === "dark" ? "Light" : "Dark"}<span className="sr-only"> colours</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main" className="wrap" tabIndex={-1}>
        <div className="intro">
          <h1>Read Braille from a photo</h1>
          <p>Works with handwritten, raised and printed English Braille.</p>
        </div>

        {voice.supported && (
          <section className="voice" aria-label="Voice mode">
            <button type="button" className="btn btn-main btn-voice" aria-pressed={voice.on} aria-describedby="voice-help" onClick={toggleVoice}>
              Voice mode is {voice.on ? "on" : "off"}
            </button>
            <p id="voice-help">The app talks you through each step and reads the result aloud. If you use a screen reader, leave this off.</p>
            {voice.on && (
              <details>
                <summary>Keys and voice settings</summary>
                <dl className="keys">
                  {KEYS.map(([key, does]) => <div key={key}><dt>{key}</dt><dd>{does}</dd></div>)}
                </dl>
                <div className="fields">
                  <label>
                    Speed: {voice.rate.toFixed(1)}
                    <input type="range" min={0.5} max={3} step={0.1} value={voice.rate} onChange={(e) => voice.setRate(Number(e.target.value))} />
                  </label>
                  {voice.voices.length > 0 && (
                    <label>
                      Voice
                      <select value={voice.voiceName} onChange={(e) => voice.setVoiceName(e.target.value)}>
                        <option value="">Device default</option>
                        {voice.voices.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              </details>
            )}
          </section>
        )}

        <div className="work">
          <section aria-labelledby="add-title">
            <h2 id="add-title">Add your Braille</h2>
            <div className="ways">
              <button ref={cameraButton} type="button" className="btn btn-main btn-big" disabled={busy} aria-expanded={cameraOpen} onClick={toggleCamera}>
                {cameraOpen ? "Close the camera" : "Use the camera"}
                <span>It tells you where to move and takes the photo itself</span>
              </button>
              <button type="button" className="btn btn-big" disabled={busy} onClick={() => { reader.stop(); choosePhoto(); }}>
                Choose a photo
                <span>You can also paste one or drop it anywhere</span>
              </button>
              <button type="button" className="btn btn-big" disabled={busy} onClick={() => { reader.stop(); videoPicker.current?.click(); }}>
                Choose a video
                <span>Pause it where the Braille is sharp</span>
              </button>
            </div>
            {cameraOpen && <CameraInput say={say} onClose={toggleCamera} onCapture={(url, type) => void readImage(url, type, "camera")} />}
            {video && <VideoUploadInput file={video} onClose={() => setVideo(null)} onCapture={(url, type) => void readImage(url, type, "video")} />}
            <label className="stack">
              Type of Braille
              <select value={grade} onChange={(e) => setGrade(e.target.value as Grade)} disabled={busy}>
                <option value="auto">Work it out for me</option>
                <option value="grade1">Uncontracted (Grade 1): every letter is spelled out</option>
                <option value="grade2">Contracted (Grade 2): uses short forms</option>
              </select>
            </label>
          </section>

          <section aria-labelledby="result-title" aria-busy={busy}>
            <div className="split">
              <h2 id="result-title" ref={resultHeading} tabIndex={-1}>{past ? "Past reading" : "Your text"}</h2>
              {past && <button type="button" className="btn btn-small" onClick={() => { reader.stop(); setOpenScan(null); }}>Close</button>}
            </div>
            {error && <p className="note note-bad">{error}</p>}
            {busy ? (
              <p className="empty-title working">Reading the Braille…</p>
            ) : shown ? (
              <ResultsPanel key={past?.id ?? "now"} reading={shown} voice={voice} reader={reader} />
            ) : !error ? (
              <div data-testid="results-empty">
                <p className="empty-title">Your text will appear here</p>
                <Tips />
              </div>
            ) : null}
          </section>
        </div>

        <section aria-labelledby="write-title" className="more">
          <h2 id="write-title">Turn text into Braille</h2>
          <p>Type something to see it in uncontracted English Braille.</p>
          <TextToBraille />
        </section>

        <section aria-labelledby="past-title" className="more">
          <h2 id="past-title">Past readings</h2>
          {scans?.length ? (
            <ul className="past">
              {scans.map((s) => (
                <li key={s.id}>
                  <button type="button" className="past-open" data-testid={`card-scan-${s.id}`}
                    onClick={() => {
                      reader.stop();
                      setError("");
                      setOpenScan(s.id);
                      setTimeout(() => resultHeading.current?.focus(), 50);
                      say("Past reading opened.");
                    }}>
                    <span className="past-text">{s.correctedText}</span>
                    <span className="past-meta">{new Date(s.createdAt).toLocaleString()} · {kindOf(s.brailleSystem ?? "")}</span>
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => void removeScan(s.id)}>
                    Delete<span className="sr-only"> reading: {s.correctedText.slice(0, 40)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>Nothing yet. Each photo you read is listed here.</p>
          )}
        </section>
      </main>

      <footer className="wrap foot">
        <p>VisionX can make mistakes. Do not rely on it for medicine labels, safety signs or legal papers without checking.</p>
        <p>© 2026 Madhan Kumar T</p>
      </footer>

      {/* Screen readers hear the same messages that voice mode speaks */}
      <p className="sr-only" role="status" aria-live={voice.on ? "off" : "assertive"} data-testid="live">{voice.message}</p>
    </div>
  );
}
