import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from typing import Optional
import re
import traceback

from braille_cv_engine import aim_camera, execute_braille_cv_pipeline

app = FastAPI(
    title="VisionX Braille reader",
    description="Finds Braille dots in an image and turns them into text",
    version="1.0.0"
)

class BrailleProcessRequest(BaseModel):
    imageBase64: str
    mimeType: Optional[str] = "image/png"
    scanMode: Optional[str] = "auto"

@app.post("/api/cv/process")
def process_braille(payload: BrailleProcessRequest):
    """Reads the Braille in one image."""
    try:
        raw_b64 = payload.imageBase64
        
        # Remove a "data:image/png;base64," header if there is one
        if "," in raw_b64:
            parts = raw_b64.split(",", 1)
            raw_b64 = parts[1]
            
        # Remove any spaces or line breaks
        raw_b64 = re.sub(r"\s+", "", raw_b64)
        
        # Read the page
        result = execute_braille_cv_pipeline(raw_b64, payload.scanMode)
        
        if "error" in result:
            raise HTTPException(status_code=400, detail=result["error"])
            
        return result
        
    except HTTPException as he:
        # Re-raise HTTP exceptions
        raise he
    except Exception:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail="The Braille reader could not process this image.")

class AimRequest(BaseModel):
    imageBase64: str


@app.post("/api/cv/aim")
def aim(payload: AimRequest):
    """Says how to move the camera so that the Braille can be read."""
    try:
        result = aim_camera(re.sub(r"\s+", "", payload.imageBase64.split(",", 1)[-1]))
    except Exception:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail="The camera picture could not be checked.")
    if "error" in result:
        raise HTTPException(status_code=400, detail=result["error"])
    return result


if __name__ == "__main__":
    # Start the server on port 8000
    uvicorn.run(app, host="127.0.0.1", port=8000)
