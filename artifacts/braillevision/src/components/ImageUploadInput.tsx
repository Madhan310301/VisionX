import { useCallback, useEffect, useState } from "react";
import { useDropzone } from "react-dropzone";
import { ImageUp } from "lucide-react";

interface Props {
  onCapture: (dataUrl: string, mimeType: string) => void;
  disabled?: boolean;
}

export function ImageUploadInput({ onCapture, disabled }: Props) {
  const [photo, setPhoto] = useState<{ url: string; type: string; name: string } | null>(null);
  const [problem, setProblem] = useState("");

  const onDrop = useCallback((accepted: File[], rejected: unknown[]) => {
    const file = accepted[0];
    if (!file) {
      if (rejected.length) setProblem("That file is not a photo this app can open. Use a JPEG, PNG or WebP image.");
      return;
    }
    setProblem("");
    const reader = new FileReader();
    reader.onload = () => setPhoto({ url: String(reader.result), type: file.type, name: file.name });
    reader.onerror = () => setProblem("The photo could not be opened. Try another one.");
    reader.readAsDataURL(file);
  }, []);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    accept: { "image/jpeg": [], "image/png": [], "image/webp": [] },
    multiple: false,
    noClick: true,
    noKeyboard: true,
    disabled,
  });

  // Pasting a screenshot is quicker than saving it first
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (file && !disabled) onDrop([file], []);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [disabled, onDrop]);

  return (
    <div {...getRootProps()} className={`drop ${isDragActive ? "is-over" : ""}`}>
      <input {...getInputProps({ "aria-label": "Choose a photo of Braille" })} data-testid="input-image-upload" />
      {photo ? (
        <>
          <img src={photo.url} alt={`Chosen photo: ${photo.name}`} className="preview" />
          <div className="row">
            <button type="button" className="btn btn-main grow" disabled={disabled} onClick={() => onCapture(photo.url, photo.type)}>
              {disabled ? "Reading…" : "Read this photo"}
            </button>
            <button type="button" className="btn" disabled={disabled} onClick={open}>
              Change photo
            </button>
          </div>
        </>
      ) : (
        <div className="drop-empty">
          <ImageUp aria-hidden="true" size={36} strokeWidth={1.75} />
          <p>{isDragActive ? "Drop the photo here" : "Drop a photo here, paste one, or"}</p>
          <button type="button" className="btn btn-main" onClick={open} disabled={disabled}>
            Choose a photo
          </button>
        </div>
      )}
      {problem && <p className="note note-bad" role="alert">{problem}</p>}
    </div>
  );
}
