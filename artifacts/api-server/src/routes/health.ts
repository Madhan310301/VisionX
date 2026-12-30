import { Router, type IRouter } from "express";
import { isDatabaseConfigured } from "@workspace/db";
import { hasGemini } from "../lib/gemini";

const router: IRouter = Router();

router.get(["/health", "/healthz"], (_req, res) => {
  res.json({
    status: "ok",
    message: "VisionX API is running",
    features: {
      reading: "Local image reader (Python and OpenCV)",
      textCleanup: hasGemini ? "Gemini" : "Local rules only",
      history: isDatabaseConfigured ? "Database" : "Memory (cleared on restart)",
    },
  });
});

export default router;
