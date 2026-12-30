import { useMemo, useState } from "react";
import { textToBraille, toBrf } from "@/lib/braille";
import { exportText } from "@/lib/export";

const GRID = [1, 4, 2, 5, 3, 6];
const MAX_CELLS = 300;

export function TextToBraille() {
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const { braille, cells, skipped } = useMemo(() => textToBraille(text), [text]);
  const shown = cells.slice(0, MAX_CELLS);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(braille);
      setStatus("Copied");
    } catch {
      setStatus("Copying was blocked by the browser. Select the Braille and copy it by hand.");
    }
    setTimeout(() => setStatus(""), 3000);
  };

  return (
    <div>
      <label className="stack">
        Text to turn into Braille
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Good morning" />
      </label>

      {braille.trim() && (
        <>
          <p className="cells" lang="en-Brai">{braille}</p>
          <div className="row">
            <button type="button" className="btn" onClick={() => void copy()}>Copy Braille</button>
            <button type="button" className="btn" onClick={() => exportText(toBrf(braille), "braille.brf")}>Save for an embosser (.brf)</button>
          </div>
          <p role="status" className="status">{status}</p>
          {skipped.length > 0 && (
            <p className="note">Left out because this tool has no Braille sign for them: {skipped.join(" ")}</p>
          )}
          <details>
            <summary>See the dots for each letter</summary>
            <ul className="grid-cells">
              {shown.map((c, i) =>
                c.braille === "\n" ? (
                  <li key={i} className="line-break" aria-hidden="true" />
                ) : (
                  <li key={i} aria-label={`${c.name}: ${c.dots.length ? `dots ${c.dots.join(", ")}` : "blank cell"}`}>
                    <span className="cell" aria-hidden="true">
                      {GRID.map((d) => <i key={d} data-on={c.dots.includes(d)} />)}
                    </span>
                    <span className="cell-label" aria-hidden="true">{c.label || "\u00a0"}</span>
                  </li>
                ),
              )}
            </ul>
            {cells.length > MAX_CELLS && <p>Showing the first {MAX_CELLS} of {cells.length} cells.</p>}
          </details>
        </>
      )}
    </div>
  );
}
