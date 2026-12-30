import { useCallback, useEffect, useRef, useState } from "react";
import { useAimCamera, type AimResultAdvice } from "@workspace/api-client-react";
import { play } from "@/lib/sound";

interface Props {
  onCapture: (dataUrl: string, mimeType: string) => void;
  onClose: () => void;
  say: (text: string) => void;
}

type Advice = AimResultAdvice | "moving";

/** With a phone the person moves the camera; with a webcam they move the page. */
const ADVICE: Record<Advice, { camera: string; page: string }> = {
  none: { camera: "No Braille in view. Move the camera slowly over the page.", page: "No Braille in view. Hold the page in front of the camera." },
  closer: { camera: "Move closer.", page: "Bring the page closer." },
  back: { camera: "Move back.", page: "Move the page back." },
  left: { camera: "Move left.", page: "Move the page to your left." },
  right: { camera: "Move right.", page: "Move the page to your right." },
  up: { camera: "Move up.", page: "Move the page down." },
  down: { camera: "Move down.", page: "Move the page up." },
  dark: { camera: "It is too dark. Turn on a light.", page: "It is too dark. Turn on a light." },
  blurry: { camera: "Not sharp yet. Move back a little and hold still.", page: "Not sharp yet. Move the page back a little and hold still." },
  moving: { camera: "Hold still.", page: "Hold still." },
  ready: { camera: "Hold still.", page: "Hold still." },
};
const REPEAT_AFTER = 4500;

function grab(video: HTMLVideoElement, maxWidth: number, quality: number): string {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, maxWidth / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

/** A tiny grey copy of the frame, used only to notice movement */
function sketch(video: HTMLVideoElement): Uint8ClampedArray | null {
  const canvas = document.createElement("canvas");
  canvas.width = 48;
  canvas.height = 36;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(video, 0, 0, 48, 36);
  return context.getImageData(0, 0, 48, 36).data;
}
function difference(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let total = 0;
  for (let i = 1; i < a.length; i += 4) total += Math.abs(a[i] - b[i]);
  return total / (a.length / 4);
}

export function CameraInput({ onCapture, onClose, say }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState("");
  const [advice, setAdvice] = useState("Starting the camera.");
  const { mutateAsync: aim } = useAimCamera();
  const latest = useRef({ onCapture, say, aim });
  latest.current = { onCapture, say, aim };

  const capture = useCallback(() => {
    const v = video.current;
    if (!v?.videoWidth) return;
    play("captured");
    latest.current.onCapture(grab(v, 4000, 0.95), "image/jpeg");
  }, []);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last: { text: string; at: number } = { text: "", at: 0 };
    let before: Uint8ClampedArray | null = null;
    let good = 0;
    let failures = 0;
    let facingPerson = false;

    const tell = (key: Advice) => {
      const text = ADVICE[key][facingPerson ? "page" : "camera"];
      setAdvice(text);
      if (text !== last.text || Date.now() - last.at > REPEAT_AFTER) {
        last = { text, at: Date.now() };
        latest.current.say(text);
      }
    };

    const check = async () => {
      const v = video.current;
      if (!active || !v?.videoWidth) {
        if (active) timer = setTimeout(check, 300);
        return;
      }
      const now = sketch(v);
      const moved = now && before ? difference(now, before) : 0;
      before = now;
      if (moved > 14) {
        good = 0;
        tell("moving");
      } else {
        try {
          const frame = grab(v, 1280, 0.8).replace(/^data:[^;]+;base64,/, "");
          const result = await latest.current.aim({ data: { imageBase64: frame } });
          if (!active) return;
          failures = 0;
          good = result.advice === "ready" ? good + 1 : 0;
          tell(result.advice);
          if (good >= 2) {
            capture();
            return;
          }
        } catch {
          if (!active) return;
          failures += 1;
          if (failures === 3) {
            const text = "Guidance is not available. Press Take photo when the page is in view.";
            setAdvice(text);
            latest.current.say(text);
            return;
          }
        }
      }
      if (active) timer = setTimeout(check, 350);
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1920 } },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        facingPerson = stream.getVideoTracks()[0]?.getSettings().facingMode !== "environment";
        if (video.current) {
          video.current.srcObject = stream;
          // Browsers hold back autoplay until a video is scrolled into view, and
          // someone who cannot see the page would never know to scroll.
          await video.current.play();
          video.current.scrollIntoView({ block: "center" });
        }
        if (!active) return;
        const text = facingPerson
          ? "Camera is on. Hold the page in front of it. The photo is taken by itself."
          : "Camera is on. Hold the phone above the page. The photo is taken by itself.";
        setAdvice(text);
        latest.current.say(text);
        last = { text, at: Date.now() };
        timer = setTimeout(check, 3500);
      } catch {
        if (!active) return;
        const text = "The camera could not be started. Allow camera access in your browser, or choose a photo instead.";
        setProblem(text);
        latest.current.say(text);
        play("problem");
      }
    })();

    return () => {
      active = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [capture]);

  return (
    <div className="stage">
      {problem ? (
        <p className="note note-bad">{problem}</p>
      ) : (
        <>
          <video ref={video} autoPlay playsInline muted className="preview" aria-hidden="true" tabIndex={-1}
            onLoadedData={() => setReady(true)} data-testid="camera-video" />
          <p className="advice" data-testid="advice">{advice}</p>
        </>
      )}
      <div className="row">
        {!problem && (
          <button type="button" className="btn btn-main grow" onClick={capture} disabled={!ready} data-testid="button-scan-camera">Take photo now</button>
        )}
        <button type="button" className="btn" onClick={onClose}>Close camera</button>
      </div>
    </div>
  );
}
