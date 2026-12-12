// Vercel Serverless Function: GET /api/config
const {
  getAllGeminiApiKeys,
  getXkiroApiKey,
  XKIRO_DEFAULT_MODEL,
  XKIRO_DEFAULT_REASONING,
  XKIRO_REASONING_LEVELS,
} = require("./batch-helper");

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const envKeys = getAllGeminiApiKeys();
  const hasEnvKey = envKeys.length > 0;
  const hasEnvKey2 = envKeys.length > 1;
  const hasXkiroEnvKey = !!getXkiroApiKey();

  const liteModels = [
    "gemini-3.1-flash-lite",
    "gemini-3.5-flash-lite"
  ];

  res.json({
    hasEnvKey,
    hasEnvKey2,
    envKeyCount: envKeys.length,
    hasXkiroEnvKey,
    defaultModel: "gemini-3.1-flash-lite",
    liteModels,
    defaultTone: "natural",
    xkiroDefaultModel: XKIRO_DEFAULT_MODEL,
    xkiroDefaultReasoning: XKIRO_DEFAULT_REASONING,
    xkiroReasoningLevels: XKIRO_REASONING_LEVELS,
  });
};
