import { Router, type IRouter } from "express";
import { BrailleRuleCorrector } from "../corrections/brailleRuleCorrector";
import { geminiModel, hasGemini } from "../lib/gemini";
import {
  AimCameraBody,
  ProcessBrailleImageBody,
  CorrectBrailleTextBody,
} from "@workspace/api-zod";

const router: IRouter = Router();

const READER_URL = process.env.BRAILLE_READER_URL ?? "http://127.0.0.1:8000";
const VALID_SYSTEMS = ["ueb_grade1", "ueb_grade2", "nemeth", "computer", "music"] as const;
type BrailleSystem = (typeof VALID_SYSTEMS)[number] | "unknown";

function toBrailleSystem(value: unknown): BrailleSystem {
  return VALID_SYSTEMS.find((s) => s === value) ?? "unknown";
}

// ─── Image -> text ───────────────────────────────────────────────────────────
// Every result here comes from the Python reader. When it is offline or finds
// nothing, the response says so; the app never substitutes sample text.
router.post("/braille/process", async (req, res): Promise<void> => {
  const parsed = ProcessBrailleImageBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { imageBase64, mimeType, scanMode } = parsed.data;
  const start = Date.now();

  let response: Response;
  try {
    response = await fetch(`${READER_URL}/api/cv/process`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64, mimeType, scanMode }),
    });
  } catch (err) {
    req.log.error({ err }, "Braille reader is not running");
    res.status(503).json({
      error: "The Braille reader is not running. Start the backend again and check for Python errors.",
    });
    return;
  }

  const result = (await response.json().catch(() => null)) as any;
  if (!response.ok || !result) {
    req.log.error({ status: response.status, detail: result?.detail }, "Braille reader failed");
    res.status(response.status === 400 ? 400 : 502).json({
      error: typeof result?.detail === "string" ? result.detail : "The Braille reader could not process this image.",
    });
    return;
  }

  res.json({
    rawText: result.rawText ?? "",
    brailleUnicode: result.brailleUnicode ?? "",
    confidence: Math.max(0, Math.min(1, result.confidence ?? 0)),
    lineCount: result.lineCount ?? 0,
    cellCount: result.cellCount ?? 0,
    dotCount: result.dotCount ?? 0,
    unknownCount: result.unknownCount ?? 0,
    tiltDegrees: result.tiltDegrees ?? 0,
    regions: result.regions ?? [],
    processingMs: Date.now() - start,
    warnings: result.warnings ?? [],
    brailleSystem: toBrailleSystem(result.brailleSystem),
    systemConfidence: result.systemConfidence ?? 0,
    systemReasoning: result.systemReasoning ?? "",
    debugImage: result.debugImage ?? null,
    dotOverlayImage: result.dotOverlayImage ?? null,
    debugDots: result.debugDots ?? [],
    cellDebug: result.cellDebug ?? [],
  });
});

// ─── Camera guidance ─────────────────────────────────────────────────────────
router.post("/braille/aim", async (req, res): Promise<void> => {
  const parsed = AimCameraBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const response = await fetch(`${READER_URL}/api/cv/aim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Reader returned ${response.status}`);
    res.json(await response.json());
  } catch (err) {
    req.log.warn({ err }, "Camera guidance failed");
    res.status(503).json({ error: "Camera guidance is not available right now." });
  }
});

// ─── Tidying the text ────────────────────────────────────────────────────────
const CORRECTION_PROMPT = `You fix small reading errors in text that was read from a photo of Braille.
Correct obvious misread letters and spacing only. Keep the wording, numbers, line breaks and meaning exactly the same.
Never add information. If you are not sure, leave the text as it is.
Return only the corrected text, with no quotes, notes or formatting.`;

function cleanModelReply(reply: string): string {
  let text = reply.trim().replace(/^```[a-zA-Z]*\n?/, "").replace(/\n?```$/, "").trim();
  if (text.startsWith('"') && text.endsWith('"')) text = text.slice(1, -1).trim();
  return text;
}

/** A model may fix a few letters. If it changed much more than that, ignore it. */
function isSmallEdit(before: string, after: string): boolean {
  if (!after) return false;
  const a = before.toLowerCase().split(/\s+/).filter(Boolean);
  const b = after.toLowerCase().split(/\s+/).filter(Boolean);
  if (Math.abs(a.length - b.length) > Math.max(1, a.length * 0.15)) return false;
  const digits = (s: string) => s.replace(/\D/g, "");
  return digits(before) === digits(after) && countChangedWords(before, after) <= Math.max(2, a.length * 0.4);
}

function countChangedWords(before: string, after: string): number {
  const left = new Map<string, number>();
  for (const w of before.split(/\s+/).filter(Boolean)) left.set(w, (left.get(w) ?? 0) + 1);
  let changed = 0;
  for (const w of after.split(/\s+/).filter(Boolean)) {
    const n = left.get(w) ?? 0;
    if (n > 0) left.set(w, n - 1);
    else changed++;
  }
  return changed;
}

async function askGemini(text: string): Promise<string> {
  const result = await geminiModel.generateContent(`${CORRECTION_PROMPT}\n\n${text}`);
  return cleanModelReply(result.response.text());
}

async function askOllama(text: string): Promise<string> {
  const response = await fetch("http://127.0.0.1:11434/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ model: "mistral", prompt: `${CORRECTION_PROMPT}\n\n${text}`, stream: false }),
  });
  if (!response.ok) throw new Error(`Ollama returned ${response.status}`);
  const data = (await response.json()) as { response?: string };
  return cleanModelReply(data.response ?? "");
}

router.post("/braille/correct", async (req, res): Promise<void> => {
  const parsed = CorrectBrailleTextBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { rawText } = parsed.data;
  if (!rawText.trim()) {
    res.json({ correctedText: "", changesApplied: 0, llmEngine: "local-rules" });
    return;
  }

  const tidied = BrailleRuleCorrector.correct(rawText);
  let correctedText = tidied;
  let llmEngine = "local-rules";

  const helpers: Array<[string, boolean, (t: string) => Promise<string>]> = [
    ["gemini-flash", hasGemini, askGemini],
    ["local-ollama-mistral", process.env.OLLAMA_ENABLED === "true", askOllama],
  ];
  for (const [name, enabled, ask] of helpers) {
    if (!enabled) continue;
    try {
      const suggestion = await ask(tidied);
      if (isSmallEdit(tidied, suggestion)) {
        correctedText = suggestion;
        llmEngine = name;
        break;
      }
      req.log.warn({ helper: name }, "Ignored a correction that changed too much of the text");
    } catch (err) {
      req.log.warn({ err, helper: name }, "Correction helper unavailable; keeping the text as read");
    }
  }

  res.json({
    correctedText,
    changesApplied: countChangedWords(rawText, correctedText),
    llmEngine,
  });
});

export default router;
