import { useState } from "react";
import type { BrailleRegion } from "@workspace/api-client-react";
import type { useSpeech } from "@/lib/speech";
import { exportText } from "@/lib/export";

export interface Reading {
  text: string;
  confidence: number;
  brailleSystem: string;
  lineCount: number | null;
  warnings: string[];
  // Known only for a photo read in this session
  image?: string;
  braille?: string;
  regions?: BrailleRegion[];
  cellCount?: number;
  dotCount?: number;
  tiltDegrees?: number;
  processingMs?: number;
  cleanedBy?: string;
}

const KIND: Record<string, string> = {
  ueb_grade1: "Uncontracted English Braille (Grade 1)",
  ueb_grade2: "Contracted English Braille (Grade 2)",
};
export const kindOf = (system: string) => KIND[system] ?? "Braille";

export function matchLabel(confidence: number) {
  if (confidence >= 0.9) return { word: "Clear match", tone: "good" };
  if (confidence >= 0.8) return { word: "Fair match", tone: "ok" };
  return { word: "Weak match, please check", tone: "bad" };
}

interface Props {
  reading: Reading;
  speech: ReturnType<typeof useSpeech>;
}

export function ResultsPanel({ reading, speech }: Props) {
  const [copied, setCopied] = useState("");
  const [problem, setProblem] = useState("");

  if (!reading.text) {
    return (
      <div data-testid="results-none">
        <p className="empty-title">No Braille was read</p>
        {reading.warnings.map((w) => <p key={w}>{w}</p>)}
        <Tips />
      </div>
    );
  }

  const copy = async (what: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setProblem("");
      setCopied(what);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setProblem("Copying was blocked by the browser. Select the text and copy it by hand.");
    }
  };

  const match = matchLabel(reading.confidence);
  let at = 0;

  return (
    <div data-testid="results-panel">
      <p className="reading" data-testid="text-corrected">
        {reading.text.split(/(\s+)/).map((word, i) => {
          const start = at;
          at += word.length;
          const spoken = speech.position >= start && speech.position < at && word.trim() !== "";
          return spoken ? <mark key={i}>{word}</mark> : word;
        })}
      </p>

      <div className="row">
        {speech.supported && (
          <button type="button" className="btn btn-main" onClick={() => speech.toggle(reading.text)}>
            {speech.state === "playing" ? "Pause" : speech.state === "paused" ? "Continue" : "Read aloud"}
          </button>
        )}
        {speech.state !== "idle" && <button type="button" className="btn" onClick={speech.stop}>Stop</button>}
        <button type="button" className="btn" onClick={() => void copy("text", reading.text)}>
          {copied === "text" ? "Copied" : "Copy text"}
        </button>
        <button type="button" className="btn" onClick={() => exportText(reading.text, "braille-reading.txt")}>Save as .txt</button>
      </div>
      {problem && <p className="note note-bad" role="alert">{problem}</p>}

      <p className="match" data-tone={match.tone}>
        <strong data-testid="text-confidence">{match.word}</strong> ({Math.round(reading.confidence * 100)}%). {kindOf(reading.brailleSystem)}.
      </p>
      {reading.warnings.length > 0 && (
        <ul className="note">{reading.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      )}

      {speech.supported && speech.voices.length > 0 && (
        <details>
          <summary>Voice settings</summary>
          <div className="fields">
            <label>
              Speed: {speech.rate.toFixed(1)}×
              <input type="range" min={0.5} max={2} step={0.1} value={speech.rate} onChange={(e) => speech.setRate(Number(e.target.value))} />
            </label>
            <label>
              Voice
              <select value={speech.voiceName} onChange={(e) => speech.setVoiceName(e.target.value)}>
                {speech.voices.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
              </select>
            </label>
          </div>
        </details>
      )}

      {reading.image && reading.regions && (
        <details>
          <summary>How the photo was read</summary>
          <figure className="seen">
            <div className="seen-photo">
              <img src={reading.image} alt="" />
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
                aria-label={`The photo with a box around each of the ${reading.cellCount} Braille cells found`}>
                {reading.regions.map((r, i) => (
                  <rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} data-weak={r.confidence < 0.6} />
                ))}
              </svg>
            </div>
            <figcaption>Each box is one Braille cell. Dashed boxes were harder to read.</figcaption>
          </figure>
          <dl className="facts">
            <div><dt>Dots found</dt><dd>{reading.dotCount}</dd></div>
            <div><dt>Cells read</dt><dd>{reading.cellCount}</dd></div>
            <div><dt>Lines</dt><dd>{reading.lineCount}</dd></div>
            <div><dt>Page tilt</dt><dd>{Math.abs(reading.tiltDegrees ?? 0).toFixed(1)}°</dd></div>
            <div><dt>Time taken</dt><dd>{((reading.processingMs ?? 0) / 1000).toFixed(1)} s</dd></div>
            <div><dt>Text clean-up</dt><dd>{reading.cleanedBy}</dd></div>
          </dl>
          {reading.braille && (
            <>
              <p className="cells" lang="en-Brai" data-testid="text-raw">{reading.braille}</p>
              <button type="button" className="btn" onClick={() => void copy("braille", reading.braille!)}>
                {copied === "braille" ? "Copied" : "Copy Braille characters"}
              </button>
            </>
          )}
        </details>
      )}
      <p className="sr-only" role="status">{copied ? "Copied" : ""}</p>
    </div>
  );
}

export function Tips() {
  return (
    <ul className="tips">
      <li>Hold the camera straight above the page and fill the frame.</li>
      <li>For raised dots, put a lamp to one side so each dot casts a shadow.</li>
      <li>Keep the photo sharp. A few lines at a time work better than a whole page.</li>
    </ul>
  );
}
