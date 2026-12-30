import { useState } from "react";
import type { BrailleRegion } from "@workspace/api-client-react";
import type { Reader, Voice } from "@/lib/voice";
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

/** One spoken sentence that says what to expect before the text itself */
export function summary(reading: Reading): string {
  const lines = reading.text.split("\n").filter((l) => l.trim()).length;
  return [`${matchLabel(reading.confidence).word}. ${lines} ${lines === 1 ? "line" : "lines"}.`, ...reading.warnings].join(" ");
}

interface Props {
  reading: Reading;
  voice: Voice;
  reader: Reader;
}

export function ResultsPanel({ reading, voice, reader }: Props) {
  const [copied, setCopied] = useState("");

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
      setCopied(what);
      voice.say("Copied.");
      setTimeout(() => setCopied(""), 2000);
    } catch {
      voice.say("Copying was blocked by the browser.");
    }
  };

  const match = matchLabel(reading.confidence);

  return (
    <div data-testid="results-panel">
      <p className="match" data-tone={match.tone}>
        <strong data-testid="text-confidence">{match.word}</strong> ({Math.round(reading.confidence * 100)}%). {kindOf(reading.brailleSystem)}.
      </p>
      {reading.warnings.length > 0 && (
        <ul className="note">{reading.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      )}

      <div className="reading" data-testid="text-corrected">
        {reader.lines.map((line, i) => (
          <p key={i} data-now={i === reader.line}>
            {i === reader.line && reader.word >= 0
              ? line.trim().split(/\s+/).map((w, j) => <span key={j}>{j > 0 && " "}{j === reader.word ? <mark>{w}</mark> : w}</span>)
              : line}
          </p>
        ))}
      </div>

      {voice.supported && (
        <div className="listen" role="group" aria-label="Listen">
          <button type="button" className="btn btn-main wide" onClick={reader.toggle}>{reader.playing ? "Stop reading" : "Read aloud"}</button>
          <button type="button" className="btn" onClick={() => reader.moveLine(-1)}>Previous line</button>
          <button type="button" className="btn" onClick={() => reader.moveLine(1)}>Next line</button>
          <button type="button" className="btn" onClick={() => reader.moveWord(-1)}>Previous word</button>
          <button type="button" className="btn" onClick={() => reader.moveWord(1)}>Next word</button>
          <button type="button" className="btn wide" onClick={reader.spell}>Spell this word</button>
        </div>
      )}
      <div className="row">
        <button type="button" className="btn" onClick={() => void copy("text", reading.text)}>{copied === "text" ? "Copied" : "Copy text"}</button>
        <button type="button" className="btn" onClick={() => { exportText(reading.text, "braille-reading.txt"); voice.say("Saved to your downloads."); }}>Save text</button>
      </div>

      {reading.image && reading.regions && (
        <details>
          <summary>How the photo was read</summary>
          <figure className="seen">
            <div className="seen-photo">
              <img src={reading.image} alt="" />
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
                aria-label={`Your photo with a box around each of the ${reading.cellCount} Braille cells found`}>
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
    </div>
  );
}

export function Tips() {
  return (
    <ul className="tips">
      <li>Put the page on a dark, flat table.</li>
      <li>Hold the phone about 30 centimetres above it, level with the page.</li>
      <li>For raised dots, have a lamp or window to one side, not directly above.</li>
    </ul>
  );
}
