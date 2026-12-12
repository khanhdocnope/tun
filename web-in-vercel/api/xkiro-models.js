// Vercel Serverless Function: GET /api/xkiro-models
// Proxy công khai danh mục model của xKiro (GET https://api.xkiro.com/v1/models).
// - Không cần API key (endpoint công khai)
// - Cache trong bộ nhớ của serverless instance 10 phút để tránh gọi lặp
// - Frontend dùng để đổ vào datalist trong Cài đặt Batch Studio
const {
  XKIRO_BASE_URL,
  XKIRO_DEFAULT_MODEL,
} = require("./batch-helper");

const CACHE_TTL_MS = 10 * 60 * 1000;
let modelsCache = { at: 0, items: null };

const TIER_ORDER = { free: 0, paid: 1, premium: 2 };

function normalizeModels(rawList) {
  const models = (Array.isArray(rawList) ? rawList : [])
    .filter((m) => m && m.id)
    .map((m) => {
      const caps = m.capabilities || {};
      const efforts = m.reasoning_efforts || {};
      return {
        id: String(m.id),
        name: m.display_name || String(m.id),
        provider: m.owned_by || String(m.id).split("/")[0],
        vision: !!caps.vision,
        reasoning: !!caps.reasoning,
        tools: !!caps.tools,
        accessTier: m.access_tier || "",
        contextLength: m.context_length || 0,
        maxOutputTokens: m.max_output_tokens || 0,
        reasoningLevels: Array.isArray(efforts.levels) ? efforts.levels : [],
        reasoningDefault: efforts.default || "",
      };
    });

  models.sort((a, b) => {
    if (a.id === XKIRO_DEFAULT_MODEL) return -1;
    if (b.id === XKIRO_DEFAULT_MODEL) return 1;
    if (a.vision !== b.vision) return a.vision ? -1 : 1;
    const ta = TIER_ORDER[a.accessTier] ?? 9;
    const tb = TIER_ORDER[b.accessTier] ?? 9;
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });

  return models;
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Method Not Allowed" });
  }

  if (modelsCache.items && Date.now() - modelsCache.at < CACHE_TTL_MS) {
    return res.status(200).json({ success: true, cached: true, models: modelsCache.items });
  }

  try {
    const resp = await fetch(`${XKIRO_BASE_URL}/models`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) throw new Error(`xKiro trả về HTTP ${resp.status}`);

    const data = await resp.json();
    const rawList = Array.isArray(data && data.data)
      ? data.data
      : (Array.isArray(data && data.models) ? data.models : []);

    const models = normalizeModels(rawList);
    if (!models.length) throw new Error("Danh mục model xKiro rỗng.");

    modelsCache = { at: Date.now(), items: models };
    return res.status(200).json({ success: true, cached: false, models });
  } catch (err) {
    console.warn("[xkiro-models] Không tải được danh mục model:", err.message);
    return res.status(200).json({
      success: false,
      error: err.message || "Không tải được danh mục model xKiro.",
      models: [{
        id: XKIRO_DEFAULT_MODEL,
        name: "SubQ Savant 1.4 (Free)",
        provider: "subquadratic",
        vision: true,
        reasoning: true,
        accessTier: "free",
        reasoningLevels: [],
        reasoningDefault: "",
      }],
    });
  }
};
