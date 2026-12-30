import { useCallback, useEffect, useRef, useState } from "react";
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
import { ImageUploadInput } from "@/components/ImageUploadInput";
import { VideoUploadInput } from "@/components/VideoUploadInput";
import { ResultsPanel, Tips, kindOf, type Reading } from "@/components/ResultsPanel";
import { TextToBraille } from "@/components/TextToBraille";
import { announce, useSpeech } from "@/lib/speech";

type Mode = "upload" | "camera" | "video";
type Grade = "auto" | "grade1" | "grade2";

const MODES: Array<{ id: Mode; label: string }> = [
  { id: "upload", label: "Photo" },
  { id: "camera", label: "Camera" },
  { id: "video", label: "Video" },
];
const CLEANED_BY: Record<string, string> = {
  "local-rules": "Spacing only",
  "gemini-flash": "Gemini",
  "local-ollama-mistral": "Mistral on this computer",
};
const SIZES = [1, 1.15, 1.3, 1.5];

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

export default function Home() {
  const queryClient = useQueryClient();
  const speech = useSpeech();
  const [mode, setMode] = useState<Mode>("upload");
  const [grade, setGrade] = useState<Grade>("auto");
  const [reading, setReading] = useState<Reading | null>(null);
  const [openScan, setOpenScan] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [guidance, setGuidance] = useState(false);
  const [size, setSize] = useState(() => Number(remembered("vx-size", ["0", "1", "2", "3"], "0")));
  const [theme, setTheme] = useState(() => {
    const system = window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    return remembered("vx-theme", ["light", "dark"], system);
  });
  const resultHeading = useRef<HTMLHeadingElement>(null);

  const process = useProcessBrailleImage();
  const correct = useCorrectBrailleText();
  const createScan = useCreateScan();
  const deleteScan = useDeleteScan();
  const { data: scans } = useListScans({ limit: 30 });

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    remember("vx-theme", theme);
  }, [theme]);
  useEffect(() => {
    document.documentElement.style.fontSize = `${SIZES[size] * 100}%`;
    remember("vx-size", String(size));
  }, [size]);

  /** Screen readers get the status line; voice guidance also speaks it. */
  const say = useCallback((text: string) => {
    setStatus(text);
    if (guidance) announce(text);
  }, [guidance]);

  const readImage = useCallback(async (dataUrl: string, mimeType: string) => {
    speech.stop();
    setBusy(true);
    setError("");
    setReading(null);
    setOpenScan(null);
    say("Reading the Braille");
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
      setTimeout(() => resultHeading.current?.focus(), 50);

      if (!text) {
        say(`No Braille was read. ${(result.warnings ?? []).join(" ")}`);
        return;
      }
      setStatus("Finished reading");
      if (guidance) speech.speak(text);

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
        setStatus("Finished reading, but it could not be added to past readings");
      }
    } catch (err) {
      const message = errorText(err);
      setError(message);
      if (guidance) announce(message);
    } finally {
      setBusy(false);
    }
  }, [mode, grade, guidance, speech, say, process, correct, createScan, queryClient]);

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

  // Alt is required so that these never clash with typing or screen readers
  const shownText = shown?.text ?? "";
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.code === "KeyR" && shownText) {
        e.preventDefault();
        speech.toggle(shownText);
      } else if (e.code === "KeyX") {
        e.preventDefault();
        speech.stop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shownText, speech]);

  const removeScan = async (id: number) => {
    try {
      await deleteScan.mutateAsync({ id });
      if (openScan === id) setOpenScan(null);
      setStatus("Reading deleted");
      void queryClient.invalidateQueries({ queryKey: getListScansQueryKey() });
    } catch {
      setError("That reading could not be deleted. Try again.");
    }
  };

  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <header className="top">
        <div className="wrap top-in">
          <p className="brand">
            <span className="cell cell-brand" aria-hidden="true">
              {[1, 0, 1, 0, 1, 1].map((on, i) => <i key={i} data-on={!!on} />)}
            </span>
            VisionX
          </p>
          <div className="controls" role="group" aria-label="Display and sound">
            <button type="button" className="btn btn-small" onClick={() => setSize((s) => Math.max(0, s - 1))} disabled={size === 0}>A−<span className="sr-only"> smaller text</span></button>
            <button type="button" className="btn btn-small" onClick={() => setSize((s) => Math.min(SIZES.length - 1, s + 1))} disabled={size === SIZES.length - 1}>A+<span className="sr-only"> larger text</span></button>
            <button type="button" className="btn btn-small" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
              {theme === "dark" ? "Light" : "Dark"}<span className="sr-only"> colours</span>
            </button>
            {speech.supported && (
              <button type="button" className="btn btn-small" aria-pressed={guidance}
                onClick={() => {
                  const next = !guidance;
                  setGuidance(next);
                  if (next) announce("Voice guidance is on. Results will be read aloud.");
                  else speech.stop();
                }}>
                Voice guidance {guidance ? "on" : "off"}
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="main" className="wrap" tabIndex={-1}>
        <div className="intro">
          <h1>Read Braille from a photo</h1>
          <p>Works with printed and raised English Braille. Read the text, hear it, or save it.</p>
        </div>

        <div className="work">
          <section aria-labelledby="add-title">
            <h2 id="add-title">Add your Braille</h2>
            <div className="tabs" role="group" aria-label="Where the Braille comes from">
              {MODES.map((m) => (
                <button key={m.id} type="button" aria-pressed={mode === m.id} disabled={busy} onClick={() => setMode(m.id)}>{m.label}</button>
              ))}
            </div>
            {mode === "upload" && <ImageUploadInput onCapture={readImage} disabled={busy} />}
            {mode === "camera" && <CameraInput onCapture={readImage} disabled={busy} />}
            {mode === "video" && <VideoUploadInput onCapture={readImage} disabled={busy} />}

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
              <h2 id="result-title" ref={resultHeading} tabIndex={-1}>{past ? "Past reading" : "Text"}</h2>
              {past && <button type="button" className="btn btn-small" onClick={() => { speech.stop(); setOpenScan(null); }}>Close</button>}
            </div>
            {error && <p className="note note-bad" role="alert">{error}</p>}
            {busy ? (
              <p className="empty-title working">Reading the Braille…</p>
            ) : shown ? (
              <ResultsPanel key={past?.id ?? "now"} reading={shown} speech={speech} />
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
                      speech.stop();
                      setError("");
                      setOpenScan(s.id);
                      setTimeout(() => resultHeading.current?.focus(), 50);
                    }}>
                    <span className="past-text">{s.correctedText}</span>
                    <span className="past-meta">{new Date(s.createdAt).toLocaleString()} · {kindOf(s.brailleSystem ?? "")}</span>
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => void removeScan(s.id)}
                    aria-label={`Delete reading: ${s.correctedText.slice(0, 40)}`}>Delete</button>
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
        <p>Keyboard: Alt+R reads aloud or pauses, Alt+X stops. © 2026 Madhan Kumar T</p>
      </footer>
      <p className="sr-only" role="status">{status}</p>
    </>
  );
}
