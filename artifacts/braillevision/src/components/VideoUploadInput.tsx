import { useEffect, useRef, useState } from "react";

interface Props {
  onCapture: (dataUrl: string, mimeType: string) => void;
  disabled?: boolean;
}

/** Lets the person pause a video on a sharp frame and read that frame. */
export function VideoUploadInput({ onCapture, disabled }: Props) {
  const [url, setUrl] = useState("");
  const [problem, setProblem] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const readFrame = () => {
    const v = video.current;
    if (!v || !v.videoWidth) {
      setProblem("The video has not loaded yet. Wait a moment and try again.");
      return;
    }
    v.pause();
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")?.drawImage(v, 0, 0);
    setProblem("");
    onCapture(canvas.toDataURL("image/jpeg", 0.95), "image/jpeg");
  };

  return (
    <div className="drop">
      <input
        ref={picker}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        hidden
        data-testid="input-video-upload"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            setProblem("");
            setUrl(URL.createObjectURL(file));
          }
        }}
      />
      {url ? (
        <>
          <video ref={video} src={url} controls muted playsInline className="preview"
            onError={() => setProblem("This video format cannot be played here. Try an MP4 file.")} />
          <div className="row">
            <button type="button" className="btn btn-main grow" onClick={readFrame} disabled={disabled}>
              {disabled ? "Reading…" : "Read this frame"}
            </button>
            <button type="button" className="btn" onClick={() => picker.current?.click()} disabled={disabled}>Change video</button>
          </div>
        </>
      ) : (
        <div className="drop-empty">
          <p>Choose a video, then pause it where the Braille is sharp.</p>
          <button type="button" className="btn btn-main" onClick={() => picker.current?.click()} disabled={disabled}>Choose a video</button>
        </div>
      )}
      {problem && <p className="note note-bad" role="alert">{problem}</p>}
    </div>
  );
}
