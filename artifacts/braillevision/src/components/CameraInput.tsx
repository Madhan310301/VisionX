import { useCallback, useEffect, useRef, useState } from "react";

interface Props {
  onCapture: (dataUrl: string, mimeType: string) => void;
  disabled?: boolean;
}

export function CameraInput({ onCapture, disabled }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState("");
  const wanted = useRef(true);

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  const start = useCallback(async () => {
    setProblem("");
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (!wanted.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = s;
      if (video.current) video.current.srcObject = s;
    } catch {
      setProblem("The camera could not be started. Allow camera access in your browser, or upload a photo instead.");
    }
  }, []);

  useEffect(() => {
    wanted.current = true;
    void start();
    return () => {
      wanted.current = false;
      stop();
    };
  }, [start, stop]);

  const capture = () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")?.drawImage(v, 0, 0);
    onCapture(canvas.toDataURL("image/jpeg", 0.95), "image/jpeg");
  };

  if (problem) {
    return (
      <div className="drop">
        <p className="note note-bad" role="alert" data-testid="camera-error">{problem}</p>
        <button type="button" className="btn" onClick={() => void start()}>Try the camera again</button>
      </div>
    );
  }

  return (
    <div className="drop">
      <video ref={video} autoPlay playsInline muted className="preview" aria-label="Camera view"
        onLoadedData={() => setReady(true)} data-testid="camera-video" />
      <button type="button" className="btn btn-main grow" onClick={capture} disabled={disabled || !ready} data-testid="button-scan-camera">
        {disabled ? "Reading…" : ready ? "Take photo and read it" : "Starting the camera…"}
      </button>
    </div>
  );
}
