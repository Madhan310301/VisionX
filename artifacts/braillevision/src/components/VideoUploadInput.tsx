import { useEffect, useRef, useState } from "react";

interface Props {
  file: File;
  onCapture: (dataUrl: string, mimeType: string) => void;
  onClose: () => void;
}

/** Pause a video where the Braille is sharp, then read that frame. */
export function VideoUploadInput({ file, onCapture, onClose }: Props) {
  const [url, setUrl] = useState("");
  const [problem, setProblem] = useState("");
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    setProblem("");
    return () => URL.revokeObjectURL(next);
  }, [file]);

  const readFrame = () => {
    const v = video.current;
    if (!v?.videoWidth) {
      setProblem("The video has not loaded yet. Wait a moment and try again.");
      return;
    }
    v.pause();
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")?.drawImage(v, 0, 0);
    onCapture(canvas.toDataURL("image/jpeg", 0.95), "image/jpeg");
  };

  return (
    <div className="stage">
      {url && (
        <video ref={video} src={url} controls muted playsInline className="preview" aria-label={`Video: ${file.name}`}
          onError={() => setProblem("This video cannot be played here. Try an MP4 file.")} />
      )}
      {problem && <p className="note note-bad" role="alert">{problem}</p>}
      <div className="row">
        <button type="button" className="btn btn-main grow" onClick={readFrame}>Read this frame</button>
        <button type="button" className="btn" onClick={onClose}>Close video</button>
      </div>
    </div>
  );
}
