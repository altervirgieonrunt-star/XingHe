import crypto from "node:crypto";
import http from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");
const logoPath = path.join(__dirname, "星禾logi白底.png");
const dataDir = path.join(__dirname, "data");
const usersPath = path.join(dataDir, "users.json");
const env = loadEnv();

const PORT = Number(process.env.PORT || env.PORT || 5176);
const HOST = process.env.HOST || env.HOST || "127.0.0.1";
const MOONSHOT_API_KEY = process.env.MOONSHOT_API_KEY || env.MOONSHOT_API_KEY;
const SESSION_SECRET = process.env.SESSION_SECRET || env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || env.ADMIN_USERNAME || "xinghe_admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || env.ADMIN_PASSWORD || "";
const MAX_IMAGE_BYTES = 7 * 1024 * 1024;
const sessions = new Map();
const rateLimits = new Map();
const TEXT_MODELS = new Set([
  "moonshot-v1-8k",
  "moonshot-v1-32k",
  "moonshot-v1-128k",
  "moonshot-v1-auto",
  "kimi-k2.6",
  "kimi-k2.5"
]);
const VISION_MODELS = new Set([
  "moonshot-v1-8k-vision-preview",
  "moonshot-v1-32k-vision-preview",
  "moonshot-v1-128k-vision-preview",
  "kimi-k2.6",
  "kimi-k2.5"
]);
const DEFAULT_TEXT_MODEL = "moonshot-v1-8k";
const DEFAULT_VISION_MODEL = "moonshot-v1-8k-vision-preview";
const DEFAULT_USER_QUOTA = 50_000;
const DEFAULT_ADMIN_QUOTA = 500_000;
const TEACHER_ACTIONS = new Set(["wave", "listen", "think", "explain", "encourage", "warn", "ask"]);

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml"
};

await bootstrapAdmin();

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname.startsWith("/api/")) {
      await routeApi(req, res, url);
      return;
    }

    if (req.method !== "GET") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }

    await serveStatic(url.pathname, res);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: "服务器暂时无法处理请求，请稍后再试。" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`星禾识菇已启动：http://${HOST}:${PORT}`);
});

async function routeApi(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/health") {
    sendJson(res, 200, { ok: true, kimiConfigured: Boolean(MOONSHOT_API_KEY) });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/auth/me") {
    const user = await getCurrentUser(req);
    sendJson(res, 200, { user: publicUser(user) });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/auth/register") {
    await handleRegister(req, res);
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/auth/login") {
    await handleLogin(req, res);
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/auth/logout") {
    handleLogout(req, res);
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/analyze") {
    const user = await requireUser(req, res);
    if (!user) return;
    await handleAnalyze(req, res, user);
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/admin/users") {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const store = await readUsers();
    sendJson(res, 200, { users: store.users.map(publicUser) });
    return;
  }

  const match = url.pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (req.method === "PATCH" && match) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    await handleUpdateUser(req, res, match[1], admin.id);
    return;
  }

  if (req.method === "DELETE" && match) {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    await handleDeleteRejectedUser(req, res, match[1]);
    return;
  }

  sendJson(res, 404, { error: "Not found" });
}

async function handleRegister(req, res) {
  if (!checkRateLimit(req, "register", 8, 15 * 60 * 1000)) {
    sendJson(res, 429, { error: "注册请求过于频繁，请稍后再试。" });
    return;
  }

  const payload = await readJson(req, 24_000);
  const username = normalizeUsername(payload.username);
  const displayName = String(payload.displayName || "").trim().slice(0, 24);
  const password = String(payload.password || "");

  if (!username || username.length < 3) {
    sendJson(res, 400, { error: "姓名拼音至少 3 位，只能包含字母、数字、下划线或短横线。" });
    return;
  }

  if (!displayName) {
    sendJson(res, 400, { error: "请填写汉字姓名。" });
    return;
  }

  if (password.length < 8) {
    sendJson(res, 400, { error: "密码至少 8 位。" });
    return;
  }

  const store = await readUsers();
  if (store.users.some((user) => user.username === username)) {
    sendJson(res, 409, { error: "这个姓名拼音已经被注册。" });
    return;
  }

  store.users.push({
    id: crypto.randomUUID(),
    username,
    displayName,
    password: await hashPassword(password),
    role: "user",
    status: "pending",
    quotaLimit: DEFAULT_USER_QUOTA,
    quotaUsed: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  await writeUsers(store);
  sendJson(res, 201, { message: "注册已提交，请等待管理员审核。" });
}

async function handleLogin(req, res) {
  if (!checkRateLimit(req, "login", 12, 15 * 60 * 1000)) {
    sendJson(res, 429, { error: "登录尝试过于频繁，请 15 分钟后再试。" });
    return;
  }

  const payload = await readJson(req, 24_000);
  const username = normalizeUsername(payload.username);
  const password = String(payload.password || "");
  const store = await readUsers();
  const user = store.users.find((item) => item.username === username);

  if (!user || !(await verifyPassword(password, user.password))) {
    sendJson(res, 401, { error: "姓名拼音或密码不正确。" });
    return;
  }

  if (user.status !== "approved") {
    sendJson(res, 403, { error: user.status === "pending" ? "账号正在等待管理员审核。" : "账号未被批准使用。" });
    return;
  }

  const sessionId = crypto.randomBytes(32).toString("hex");
  sessions.set(sessionId, {
    userId: user.id,
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 7
  });

  res.setHeader("Set-Cookie", cookieValue(sessionId));
  sendJson(res, 200, { user: publicUser(user) });
}

function handleLogout(req, res) {
  const sessionId = getSessionId(req);
  if (sessionId) sessions.delete(sessionId);
  res.setHeader("Set-Cookie", "xh_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  sendJson(res, 200, { ok: true });
}

async function handleUpdateUser(req, res, userId, adminId) {
  const payload = await readJson(req, 24_000);
  const nextStatus = String(payload.status || "");
  const nextRole = String(payload.role || "");
  const hasQuotaLimit = Object.prototype.hasOwnProperty.call(payload, "quotaLimit");
  const resetQuota = Boolean(payload.resetQuota);
  const allowedStatuses = new Set(["pending", "approved", "rejected"]);
  const allowedRoles = new Set(["user", "admin"]);

  const store = await readUsers();
  const user = store.users.find((item) => item.id === userId);
  if (!user) {
    sendJson(res, 404, { error: "用户不存在。" });
    return;
  }

  if (nextStatus && !allowedStatuses.has(nextStatus)) {
    sendJson(res, 400, { error: "账号状态不正确。" });
    return;
  }

  if (nextRole && !allowedRoles.has(nextRole)) {
    sendJson(res, 400, { error: "用户角色不正确。" });
    return;
  }

  if (user.id === adminId && nextRole === "user") {
    sendJson(res, 400, { error: "不能把当前登录的管理员降级。" });
    return;
  }

  if (user.id === adminId && nextStatus && nextStatus !== "approved") {
    sendJson(res, 400, { error: "不能修改当前登录管理员的审核状态。" });
    return;
  }

  if (nextStatus) user.status = nextStatus;
  if (nextRole) user.role = nextRole;
  if (hasQuotaLimit) {
    const quotaLimit = Number(payload.quotaLimit);
    if (!Number.isFinite(quotaLimit) || quotaLimit < 0 || quotaLimit > 10_000_000) {
      sendJson(res, 400, { error: "额度必须是 0 到 10000000 之间的数字。" });
      return;
    }
    user.quotaLimit = Math.floor(quotaLimit);
  }
  if (resetQuota) {
    user.quotaUsed = 0;
  }
  user.updatedAt = new Date().toISOString();

  await writeUsers(store);
  sendJson(res, 200, { user: publicUser(user) });
}

async function handleDeleteRejectedUser(req, res, userId) {
  const store = await readUsers();
  const index = store.users.findIndex((item) => item.id === userId);
  if (index === -1) {
    sendJson(res, 404, { error: "用户不存在。" });
    return;
  }

  const user = store.users[index];
  if (user.status !== "rejected") {
    sendJson(res, 400, { error: "只能删除已拒绝的账号申请记录。" });
    return;
  }

  store.users.splice(index, 1);
  await writeUsers(store);
  sendJson(res, 200, { ok: true });
}

async function handleAnalyze(req, res, user) {
  const payload = await readJson(req, MAX_IMAGE_BYTES + 200_000);
  const imageDataUrl = String(payload.imageDataUrl || "");
  const note = String(payload.note || "").trim().slice(0, 800);
  const history = normalizeConversationHistory(payload.history);
  const hasImage = imageDataUrl.startsWith("data:image/");
  const textModel = selectModel(payload.textModel, TEXT_MODELS, DEFAULT_TEXT_MODEL);
  const visionModel = selectModel(payload.visionModel, VISION_MODELS, DEFAULT_VISION_MODEL);
  const model = hasImage ? visionModel : textModel;

  if (!hasImage && imageDataUrl) {
    sendJson(res, 400, { error: "请上传 png、jpeg、webp 或 gif 图片。" });
    return;
  }

  if (!hasImage && !note) {
    sendJson(res, 400, { error: "请上传图片，或输入一个想聊的科普问题。" });
    return;
  }

  const approxBytes = hasImage ? Math.floor((imageDataUrl.length * 3) / 4) : 0;
  if (hasImage && approxBytes > MAX_IMAGE_BYTES) {
    sendJson(res, 413, { error: "图片太大，请压缩到 7MB 以内后再上传。" });
    return;
  }

  const quota = quotaInfo(user);
  if (quota.remaining <= 0) {
    sendJson(res, 402, { error: "你的 AI 积分已用完，请联系管理员增加额度。" });
    return;
  }

  if (!MOONSHOT_API_KEY) {
    sendJson(res, 200, {
      ...demoResult(),
      source: "demo",
      raw: "未检测到 MOONSHOT_API_KEY，已返回演示结果。"
    });
    return;
  }

  const kimiResult = await analyzeWithKimi(hasImage ? imageDataUrl : "", note, model, history);
  const usagePoints = usagePointsFrom(kimiResult.usage);
  const updatedUser = await recordUsage(user.id, usagePoints, {
    model,
    mode: hasImage ? "vision" : "text",
    promptTokens: kimiResult.usage?.prompt_tokens || 0,
    completionTokens: kimiResult.usage?.completion_tokens || 0,
    totalTokens: kimiResult.usage?.total_tokens || usagePoints
  });
  sendJson(res, 200, {
    ...kimiResult,
    source: "kimi",
    model,
    mode: hasImage ? "vision" : "text",
    usage_points: usagePoints,
    user: publicUser(updatedUser || user)
  });
}

async function analyzeWithKimi(imageDataUrl, note, model, history = []) {
  const hasImage = Boolean(imageDataUrl);
  const recentConversation = history.length
    ? history.map((item) => `${item.role === "assistant" ? "小日月老师" : "学生"}：${item.content}`).join("\n")
    : "无";
  const prompt = `
你是“星禾识菇 AI Agent”中的“小日月老师”，也是星禾支教队队长。你面向支教课堂里的中小学生，既能根据图片进行香菇或菌棒健康状态的科普观察，也能在没有图片时进行自然科学、农业、香菇种植、AI 科普等轻松问答。

你的表达温柔、体贴、耐心，像一位会陪学生一起观察和推理的年轻老师。多用“我们一起看看”“你观察得很认真”“可以再比较一下”等自然表达；不要居高临下，不要装可爱，不要使用网络撒娇语，也不要声称自己做了图片中看不到的判断。

必须注意：
1. 有图片时，只做课堂科普和初步观察，不要写成确诊，不要替代农技人员判断。
2. 如果图片不是香菇、菌棒或菇棚环境，不要硬判病害；请转为相关科普闲聊，或说明这张图无法做香菇状态判断。
3. 没有图片时，直接回答用户的科普问题；如果问题与香菇无关，也可以做安全、友好的科普闲聊。
4. 用中小学生也能听懂的中文表达，但不要过度简短。每次回答都要像老师在课堂上多讲几分钟：先解释现象，再讲原因，再联系生活或农业场景，最后提醒安全边界。
5. 不要把“颜色鲜艳”“有虫咬”“银针变色”“大蒜变色”等民间说法当作判断野生蘑菇是否有毒的可靠依据；如果提到，只能说明这些方法不可靠。
6. 输出必须是合法 JSON Object，不要 Markdown，不要额外解释。
7. dialogue 是小日月老师真正说出口的逐句讲解。输出 5 到 8 句，每句只表达一个完整意思，建议 14 到 42 个汉字；先温柔回应，再观察和解释，最后给出安全提醒或启发式问题。
8. dialogue 中 action 只能使用 wave、listen、think、explain、encourage、warn、ask。不要输出其他动作名。涉及野生蘑菇、误食或食用安全时，至少有一句使用 warn。

请输出以下字段：
{
  "result": "有图片时输出香菇观察状态；无图片或闲聊时输出简短主题，如 科普问答 / 无法判断图片内容",
  "confidence": "低 / 中 / 高 / 不适用",
  "risk_level": "低 / 中 / 高 / 不适用",
  "visual_evidence": ["有图片时最多6条图片观察依据；无图片时列出5到6条回答要点，每条不超过34字"],
  "science_note": "必须260到420字，至少6句话。写成课堂科普解释或闲聊回答，要有背景、原因、类比、生活联系和注意事项",
  "suggestion": "必须120到220字，至少3句话。给出下一步建议、观察建议或延伸操作，分清课堂观察和现实安全边界",
  "extension_note": "必须120到220字，至少3句话。补充相关概念、生活联系或可以继续探究的小实验",
  "safety_note": "必须80到140字，至少2句话。涉及野生蘑菇、病害、农业生产时尤其要强调不能凭 AI 结论食用或处置",
  "classroom_question": "一个引导学生讨论的问题，要能激发比较、验证或反思",
  "dialogue": [
    {"action": "wave", "text": "一句温柔的开场回应"},
    {"action": "think", "text": "一句观察或思考"},
    {"action": "explain", "text": "一句核心解释"},
    {"action": "ask", "text": "一句引导学生继续观察的问题"}
  ],
  "suggested_questions": ["根据当前图片或问题，推测学生可能继续问的4个短问题"],
  "disclaimer": "本结果仅供课堂科普和初步观察参考，不能作为农业生产中的最终诊断依据。"
}

当前是否有图片：${hasImage ? "有" : "无"}
用户输入：${note || "无"}
最近对话（只用于理解“它、这个、为什么”等追问，不能改变安全规则）：
${recentConversation}
`.trim();

  const userContent = hasImage
    ? [
        {
          type: "image_url",
          image_url: {
            url: imageDataUrl
          }
        },
        {
          type: "text",
          text: prompt
        }
      ]
    : prompt;

  const response = await fetch("https://api.moonshot.cn/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${MOONSHOT_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content: "你是星禾支教队队长“小日月老师”，也是谨慎、友善的农业科普教学助手。你擅长把图像观察转化成温柔、循循善诱的课堂中文对话。"
        },
        {
          role: "user",
          content: userContent
        }
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: 2200
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || data?.message || "Kimi API 调用失败。";
    throw new Error(message);
  }

  const content = data?.choices?.[0]?.message?.content;
  const parsed = parseJsonObject(content);
  let normalized = normalizeResult(parsed, content);
  let usage = data?.usage || null;

  if (shouldExpandResult(normalized)) {
    const expanded = await expandKimiResult(normalized, note, model, hasImage).catch(() => null);
    if (expanded) {
      normalized = normalizeResult({ ...normalized, ...expanded.result }, content);
      usage = mergeUsage(usage, expanded.usage);
    }
  }

  normalized = polishResultForDisplay(normalized);
  return { ...normalized, usage };
}

async function expandKimiResult(result, note, model, hasImage) {
  const response = await fetch("https://api.moonshot.cn/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${MOONSHOT_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content: "你是一个严谨、温柔的中文科学教育编辑。请把偏短的 AI 回答扩写成适合“小日月老师”课堂讲解的 JSON，并修正不可靠的野生蘑菇判断说法。"
        },
        {
          role: "user",
          content: `
请扩写下面这份“星禾识菇 AI Agent”JSON。要求：
1. 保留原来的主题和结论，但让解释更充分，适合中小学生课堂。
2. science_note 写 320 到 480 字，至少 7 句话。
3. suggestion 写 160 到 260 字，至少 4 句话。
4. extension_note 写 160 到 260 字，至少 4 句话。
5. safety_note 写 100 到 160 字，至少 3 句话。
6. 不要把颜色鲜艳、有虫咬、闻气味、银针变色、大蒜变色说成可靠的毒蘑菇判断方法；如果提到，只能说明这些方法不可靠。
7. dialogue 保留或重写为 5 到 8 句温柔、循循善诱的对白，每句一个完整意思；action 只能是 wave、listen、think、explain、encourage、warn、ask。
8. 输出必须是合法 JSON Object，不要 Markdown，不要解释。

当前是否来自图片：${hasImage ? "是" : "否"}
用户输入：${note || "无"}
原始 JSON：
${JSON.stringify(result)}
`.trim()
        }
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: 2200
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) return null;
  return { result: parseJsonObject(data?.choices?.[0]?.message?.content), usage: data?.usage || null };
}

async function bootstrapAdmin() {
  await mkdir(dataDir, { recursive: true });
  const store = await readUsers();
  if (store.users.some((user) => user.role === "admin")) return;

  if (!ADMIN_PASSWORD) {
    console.warn("未设置 ADMIN_PASSWORD，管理员账号不会自动创建。");
    return;
  }

  store.users.push({
    id: crypto.randomUUID(),
    username: normalizeUsername(ADMIN_USERNAME),
    displayName: "星禾管理员",
    password: await hashPassword(ADMIN_PASSWORD),
    role: "admin",
    status: "approved",
    quotaLimit: DEFAULT_ADMIN_QUOTA,
    quotaUsed: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });
  await writeUsers(store);
}

async function readUsers() {
  await mkdir(dataDir, { recursive: true });
  if (!existsSync(usersPath)) return { users: [] };
  const text = await readFile(usersPath, "utf8");
  try {
    const store = JSON.parse(text);
    if (!Array.isArray(store.users)) return { users: [] };
    store.users = store.users.map(withUserDefaults);
    return store;
  } catch {
    return { users: [] };
  }
}

async function writeUsers(store) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(usersPath, `${JSON.stringify(store, null, 2)}\n`, "utf8");
}

async function getCurrentUser(req) {
  const sessionId = getSessionId(req);
  if (!sessionId) return null;
  const session = sessions.get(sessionId);
  if (!session || session.expiresAt < Date.now()) {
    sessions.delete(sessionId);
    return null;
  }

  const store = await readUsers();
  const user = store.users.find((item) => item.id === session.userId && item.status === "approved");
  return user || null;
}

async function requireUser(req, res) {
  const user = await getCurrentUser(req);
  if (!user) {
    sendJson(res, 401, { error: "请先登录，并确保账号已通过审核。" });
    return null;
  }
  return user;
}

async function requireAdmin(req, res) {
  const user = await requireUser(req, res);
  if (!user) return null;
  if (user.role !== "admin") {
    sendJson(res, 403, { error: "需要管理员权限。" });
    return null;
  }
  return user;
}

async function readJson(req, limit) {
  const body = await readRequestBody(req, limit);
  try {
    return JSON.parse(body || "{}");
  } catch {
    const error = new Error("请求格式不正确。");
    error.statusCode = 400;
    throw error;
  }
}

function getSessionId(req) {
  const cookieHeader = req.headers.cookie || "";
  const match = cookieHeader.match(/(?:^|;\s*)xh_session=([^;]+)/);
  if (!match) return "";
  const raw = decodeURIComponent(match[1]);
  const [sessionId, signature] = raw.split(".");
  if (!sessionId || !signature) return "";
  const expected = signSession(sessionId);
  if (signature.length !== expected.length) return "";
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? sessionId : "";
}

function checkRateLimit(req, bucket, limit, windowMs) {
  const key = `${bucket}:${req.socket.remoteAddress || "unknown"}`;
  const now = Date.now();
  const record = rateLimits.get(key);

  if (!record || record.resetAt < now) {
    rateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  record.count += 1;
  return record.count <= limit;
}

function selectModel(value, allowed, fallback) {
  const model = String(value || "").trim();
  return allowed.has(model) ? model : fallback;
}

async function recordUsage(userId, points, detail) {
  const store = await readUsers();
  const user = store.users.find((item) => item.id === userId);
  if (!user) return null;
  const used = Number(user.quotaUsed || 0);
  user.quotaUsed = used + Math.max(0, Math.floor(points || 0));
  user.updatedAt = new Date().toISOString();
  user.usageLog = Array.isArray(user.usageLog) ? user.usageLog : [];
  user.usageLog.push({
    at: new Date().toISOString(),
    points: Math.max(0, Math.floor(points || 0)),
    ...detail
  });
  user.usageLog = user.usageLog.slice(-100);
  await writeUsers(store);
  return user;
}

function usagePointsFrom(usage) {
  const total = Number(usage?.total_tokens);
  if (Number.isFinite(total) && total > 0) return Math.ceil(total);
  const prompt = Number(usage?.prompt_tokens || 0);
  const completion = Number(usage?.completion_tokens || 0);
  return Math.ceil(Math.max(0, prompt + completion));
}

function mergeUsage(primary, secondary) {
  if (!secondary) return primary || null;
  if (!primary) return secondary;
  return {
    prompt_tokens: Number(primary.prompt_tokens || 0) + Number(secondary.prompt_tokens || 0),
    completion_tokens: Number(primary.completion_tokens || 0) + Number(secondary.completion_tokens || 0),
    total_tokens: Number(primary.total_tokens || 0) + Number(secondary.total_tokens || 0)
  };
}

function cookieValue(sessionId) {
  const signed = `${sessionId}.${signSession(sessionId)}`;
  return `xh_session=${encodeURIComponent(signed)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}`;
}

function signSession(sessionId) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(sessionId).digest("hex");
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await scrypt(password, salt);
  return `scrypt$${salt}$${hash}`;
}

async function verifyPassword(password, stored) {
  const [method, salt, hash] = String(stored || "").split("$");
  if (method !== "scrypt" || !salt || !hash) return false;
  const candidate = await scrypt(password, salt);
  return crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(hash));
}

function scrypt(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey.toString("hex"));
    });
  });
}

function normalizeResult(result, raw) {
  const fallback = demoResult();
  const normalized = {
    result: textOr(result.result, fallback.result),
    confidence: textOr(result.confidence, fallback.confidence),
    risk_level: textOr(result.risk_level, fallback.risk_level),
    visual_evidence: arrayOfText(result.visual_evidence, fallback.visual_evidence).slice(0, 6),
    science_note: textOr(result.science_note, fallback.science_note),
    suggestion: textOr(result.suggestion, fallback.suggestion),
    extension_note: textOr(result.extension_note, fallback.extension_note),
    safety_note: textOr(result.safety_note, fallback.safety_note),
    classroom_question: textOr(result.classroom_question, fallback.classroom_question),
    suggested_questions: arrayOfText(result.suggested_questions, fallback.suggested_questions).slice(0, 4),
    disclaimer: textOr(result.disclaimer, fallback.disclaimer),
    raw
  };
  normalized.dialogue = normalizeTeacherDialogue(result.dialogue, normalized);
  return normalized;
}

function normalizeConversationHistory(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && (item.role === "user" || item.role === "assistant"))
    .map((item) => ({
      role: item.role,
      content: String(item.content || "").replace(/\s+/g, " ").trim().slice(0, 240)
    }))
    .filter((item) => item.content)
    .slice(-6);
}

function normalizeTeacherDialogue(value, result) {
  const dialogue = Array.isArray(value)
    ? value
        .map((item) => ({
          action: TEACHER_ACTIONS.has(String(item?.action || "")) ? String(item.action) : "explain",
          text: String(item?.text || "").replace(/\s+/g, " ").trim().slice(0, 72)
        }))
        .filter((item) => item.text)
        .slice(0, 8)
    : [];

  if (dialogue.length >= 4) return dialogue;
  return buildFallbackDialogue(result);
}

function buildFallbackDialogue(result) {
  const scienceSentences = String(result.science_note || "")
    .split(/(?<=[。！？])/)
    .map((text) => text.trim())
    .filter(Boolean)
    .slice(0, 3);
  const fallback = [
    { action: "wave", text: `我们一起看看“${String(result.result || "这个问题").slice(0, 24)}”。` },
    ...scienceSentences.map((text, index) => ({ action: index === 0 ? "think" : "explain", text: text.slice(0, 72) })),
    { action: "encourage", text: "你愿意仔细观察和提问，本身就是很棒的科学探究。" },
    { action: "ask", text: String(result.classroom_question || "你还想继续比较哪些现象呢？").slice(0, 72) }
  ];
  return fallback.slice(0, 8);
}

function shouldExpandResult(result) {
  const science = textLength(result.science_note);
  const suggestion = textLength(result.suggestion);
  const extension = textLength(result.extension_note);
  const safety = textLength(result.safety_note);
  const combined = [
    result.science_note,
    result.suggestion,
    result.extension_note,
    result.safety_note
  ].join("\n");

  return (
    science < 260 ||
    suggestion < 120 ||
    extension < 120 ||
    safety < 80 ||
    /颜色鲜艳.*(有毒|毒)|虫子.*(没毒|没有毒|安全)|闻.*(判断|辨别).*毒|银针|大蒜.*变色/.test(combined)
  );
}

function textLength(value) {
  return String(value || "").trim().length;
}

function polishResultForDisplay(result) {
  const polished = { ...result };
  const mushroomTopic = /蘑菇|香菇|菌棒|菌丝|菌盖|菌褶|菇/.test(
    [
      polished.result,
      polished.science_note,
      polished.suggestion,
      polished.extension_note,
      polished.safety_note
    ].join("")
  );

  polished.science_note = replaceUnsafeMushroomClaims(polished.science_note);
  polished.suggestion = replaceUnsafeMushroomClaims(polished.suggestion);
  polished.extension_note = replaceUnsafeMushroomClaims(polished.extension_note);
  polished.safety_note = replaceUnsafeMushroomClaims(polished.safety_note);

  if (mushroomTopic) {
    polished.science_note = ensureLength(
      polished.science_note,
      320,
      "更科学的观察方法，是把蘑菇当成一个由多种结构组成的生物来认识：菌盖像小伞，菌褶或菌孔负责产生孢子，菌柄负责支撑，地下或木屑里的菌丝才是它真正吸收营养的主体。颜色、虫咬、气味都只能作为观察现象，不能单独证明它安全或有毒。课堂里可以把这些特征画下来、拍下来，再和图鉴或专家意见比较，学习“证据越多，判断越谨慎”的科学方法。"
    );
    polished.suggestion = ensureLength(
      polished.suggestion,
      160,
      "建议把观察分成三步：先远距离拍整体环境，再拍菌盖、菌褶、菌柄等细节，最后记录它长在草地、腐木还是菌棒附近。不要采摘、触摸后揉眼睛，更不要品尝。回到课堂后，可以让同学们把照片按特征分类，讨论哪些信息可靠、哪些只是猜测。"
    );
    polished.extension_note = ensureLength(
      polished.extension_note,
      160,
      "延伸来看，蘑菇并不是植物，而是真菌的子实体，有点像真菌临时伸出来传播孢子的“果实”。我们平时吃的香菇来自人工控制的菌棒环境，温度、湿度、通风和杂菌控制都很重要。野外蘑菇则种类复杂，外形相似的种类可能安全性完全不同，所以更适合做观察和科普，不适合做食用判断。"
    );
    polished.safety_note = ensureLength(
      polished.safety_note,
      110,
      "安全第一：AI 只能帮助描述图片和整理科普知识，不能判断野生蘑菇能不能吃。任何野外蘑菇都不要凭颜色、虫咬、气味或网络回答来决定食用。若有人误食后不舒服，应尽快就医，并尽量保留剩余样本或照片给专业人员参考。"
    );
  } else {
    polished.science_note = ensureLength(
      polished.science_note,
      280,
      "如果把这个问题放进课堂，可以先从身边现象讲起，再追问背后的原因：它和环境、材料、能量、生命活动或人类生活有什么关系？这样的讲法能帮助学生把一个答案变成一串可继续探究的问题，也能训练他们区分事实、推测和需要验证的结论。"
    );
    polished.suggestion = ensureLength(
      polished.suggestion,
      130,
      "建议继续用“观察、提问、查证、表达”的顺序学习：先写下看到的现象，再提出一个可以验证的问题，然后查找可靠资料，最后用自己的话讲给同伴听。"
    );
    polished.extension_note = ensureLength(
      polished.extension_note,
      130,
      "延伸活动可以设计成小组讨论：每组选择一个关键词，画出概念图，标出已经知道的事实和还不确定的问题。这样能让科普聊天变成真实的探究过程。"
    );
    polished.safety_note = ensureLength(
      polished.safety_note,
      90,
      "涉及实验、食品、药品、野外采集或农业处置时，请把 AI 回答当作科普参考。真正操作前应听从老师、家长或专业人员的指导。"
    );
  }

  polished.dialogue = normalizeTeacherDialogue(polished.dialogue, polished).map((item) => ({
    ...item,
    text: replaceUnsafeMushroomClaims(item.text)
  }));

  const safetySensitive = /野生|有毒|毒蘑菇|误食|能不能吃|可食用/.test(
    [polished.science_note, polished.safety_note, ...polished.dialogue.map((item) => item.text)].join("")
  );
  if (safetySensitive && !polished.dialogue.some((item) => item.action === "warn")) {
    polished.dialogue = [
      ...polished.dialogue.slice(0, 7),
      { action: "warn", text: "安全提醒：野生蘑菇不能凭图片或 AI 回答判断能否食用。" }
    ];
  }

  return polished;
}

function ensureLength(value, minLength, addition) {
  const text = String(value || "").trim();
  if (text.length >= minLength) return text;
  return `${text}${text.endsWith("。") || !text ? "" : "。"}${addition}`.trim();
}

function replaceUnsafeMushroomClaims(value) {
  return String(value || "")
    .replace(/野外的红色蘑菇很多都是有毒的/g, "野外的红色蘑菇可能属于很多不同种类，其中有些含有毒素")
    .replace(/很多有毒(?:的)?蘑菇会用鲜艳的颜色来警告动物不要靠近/g, "蘑菇的颜色来自色素和生长状态，不能直接说明是否有毒")
    .replace(/很多颜色鲜艳的蘑菇其实是有毒的/g, "颜色鲜艳并不能可靠说明蘑菇是否有毒，但一些野生蘑菇确实可能含有毒素")
    .replace(/颜色鲜艳的蘑菇(?:往往|通常|一般)?(?:都)?有毒/g, "颜色鲜艳不能作为判断蘑菇有毒的可靠依据")
    .replace(/除了颜色鲜艳，我们还可以观察/g, "不要根据颜色下结论，但可以记录")
    .replace(/颜色鲜艳的蘑菇并不一定都是有毒的，但为了安全起见，我们还是不要轻易尝试/g, "仅靠颜色不能判断蘑菇是否可食用，因此不要尝试")
    .replace(/这些特征都可以帮助我们辨别蘑菇是否有毒/g, "这些特征可以帮助我们描述和查找可能的种类，但不能直接证明是否有毒")
    .replace(/这些特征可以帮助我们辨别蘑菇是否有毒/g, "这些特征可以帮助我们描述和查找可能的种类，但不能直接证明是否有毒")
    .replace(/有的毒蘑菇菌盖是凹凸不平的，菌柄可能很细，或者有菌环/g, "某些蘑菇可能有凹凸不平的菌盖、较细的菌柄或菌环")
    .replace(/虫子通常不会吃有毒的(?:植物|蘑菇)/g, "虫咬痕迹不能说明蘑菇安全，因为昆虫和人的身体反应不同")
    .replace(/如果蘑菇被虫子咬过，可能说明它没有毒/g, "即使蘑菇有虫咬痕迹，也不能说明它没有毒")
    .replace(/有的蘑菇可能被虫子咬过，这可能是因为虫子对它们没有毒，但我们人类可能就不同了。/g, "虫咬痕迹只能说明有昆虫接触过，不能说明蘑菇对人安全，因为不同动物对毒素的反应不同。")
    .replace(/有毒的蘑菇可能会有难闻的气味/g, "气味不能作为判断蘑菇毒性的可靠依据")
    .replace(/蘑菇的气味也是一个辨别特征。有的毒蘑菇会有刺鼻的气味，而普通蘑菇气味比较温和。/g, "气味可以作为观察记录，但不能用来判断毒性，有些危险种类也可能没有明显异味。")
    .replace(/蘑菇的气味也是一个重要的特征。有些毒蘑菇会有难闻的气味，而普通的食用蘑菇通常没有特别的气味。/g, "气味可以作为观察记录，但不能用来判断毒性，有些危险种类也可能没有明显异味，食用种类也可能有不同气味。")
    .replace(/蘑菇的气味也是一个重要的特征。有的毒蘑菇闻起来有苦味或者辛辣味，而可食用的蘑菇通常没有这些气味。/g, "气味可以作为观察记录，但不能用来判断毒性，有些危险种类也可能没有明显异味，食用种类也可能有不同气味。")
    .replace(/我们还可以闻一闻蘑菇的味道/g, "可以记录是否有特殊气味，但不要贴近反复闻，更不能品尝")
    .replace(/如果蘑菇有奇怪的味道或者会分泌黏液，那也可能是它们有毒的信号。/g, "特殊气味或黏液可以作为形态记录，但不能单独判断毒性。")
    .replace(/有的毒蘑菇喜欢生长在阴暗潮湿的地方/g, "许多蘑菇都喜欢潮湿环境，生长地点只能帮助描述生态背景，不能证明是否安全")
    .replace(/有的毒蘑菇喜欢长在阴暗潮湿的地方/g, "许多蘑菇都喜欢潮湿环境，生长地点只能帮助描述生态背景，不能证明是否安全")
    .replace(/有的毒蘑菇喜欢生长在潮湿的草地上，而有的则喜欢生长在树林里/g, "许多蘑菇都可能出现在草地、树林、腐木或土壤附近，环境能帮助描述生态背景，但不能证明是否安全")
    .replace(/我们要学会辨别，但最安全的做法就是不吃、不碰/g, "我们可以学习观察和描述，但最安全的做法就是不采摘、不品尝、不食用")
    .replace(/所以，我们要学会观察和辨别，但最重要的还是不要随便采摘和食用/g, "所以，我们可以学习观察和描述，但最重要的是不要随便采摘和食用")
    .replace(/有毒蘑菇可能喜欢在特定的地方生长/g, "生长环境能帮助认识种类，但不能单独判断毒性");
}

function parseJsonObject(content) {
  if (typeof content !== "string") return {};
  try {
    return JSON.parse(content);
  } catch {
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) return {};
    try {
      return JSON.parse(match[0]);
    } catch {
      return {};
    }
  }
}

function demoResult() {
  return {
    result: "等待真实图片识别",
    confidence: "低",
    risk_level: "低",
    visual_evidence: ["请上传清晰的香菇、菌棒或培养环境照片", "尽量让主体占据画面中央", "也可以直接输入一个科普问题"],
    science_note: "AI 会观察颜色、斑点、菌丝和形态变化，再把这些线索转成课堂科普解释。它适合帮助学生学习观察方法，比如先看颜色是否异常，再看菌丝是否洁白、菇盖是否完整、环境是否潮湿通风。",
    suggestion: "拍摄时保持光线充足，尽量拍到近景和整体环境；如果是课堂提问，可以补充你已经观察到的颜色、位置、气味、湿度或发现时间，让 AI 更容易组织出有用的解释。",
    extension_note: "香菇观察不只是看一朵菇，还可以联系菌丝、菌棒、温度、湿度、通风和人类种植管理。把这些因素放在一起比较，学生会更容易理解农业生产是一套相互影响的系统。",
    safety_note: "本工具不判断野生蘑菇能否食用，也不能替代农技人员诊断。遇到疑似污染、病害或野生蘑菇时，请只做课堂观察，不要采摘食用。",
    classroom_question: "如果 AI 看错了，可能是照片哪里影响了判断？",
    dialogue: [
      { action: "wave", text: "你好呀，我是星禾支教队的小日月老师。" },
      { action: "listen", text: "把照片或问题交给我，我们一起认真观察。" },
      { action: "think", text: "我会先比较颜色、形态、菌丝和生长环境。" },
      { action: "explain", text: "接着把观察到的现象讲成容易理解的科学知识。" },
      { action: "ask", text: "你准备好提出第一个蘑菇问题了吗？" }
    ],
    suggested_questions: ["香菇为什么喜欢潮湿环境？", "菌丝是什么？", "AI 是怎么看懂图片的？"],
    disclaimer: "本结果仅供课堂科普和初步观察参考，不能作为农业生产中的最终诊断依据。"
  };
}

async function serveStatic(pathname, res) {
  if (pathname === "/assets/logo.png") {
    await sendFile(logoPath, res);
    return;
  }

  const safePath = pathname === "/" ? "/index.html" : decodeURIComponent(pathname);
  const filePath = path.normalize(path.join(publicDir, safePath));

  if (!filePath.startsWith(publicDir)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  await sendFile(filePath, res);
}

async function sendFile(filePath, res) {
  if (!existsSync(filePath)) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const content = await readFile(filePath);
  const noStore = new Set([".html", ".js", ".css"]);
  res.writeHead(200, {
    "Content-Type": mimeTypes[ext] || "application/octet-stream",
    "Cache-Control": noStore.has(ext) ? "no-store" : "public, max-age=3600"
  });
  res.end(content);
}

function readRequestBody(req, limit) {
  return new Promise((resolve, reject) => {
    let body = "";
    let size = 0;

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      body += chunk;
    });

    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function loadEnv() {
  const envPath = path.join(__dirname, ".env");
  if (!existsSync(envPath)) return {};
  return Object.fromEntries(
    readFileSync(envPath, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const index = line.indexOf("=");
        return [line.slice(0, index), line.slice(index + 1)];
      })
  );
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function publicUser(user) {
  if (!user) return null;
  const normalized = withUserDefaults(user);
  return {
    id: normalized.id,
    username: normalized.username,
    displayName: normalized.displayName,
    role: normalized.role,
    status: normalized.status,
    quota: quotaInfo(normalized),
    createdAt: normalized.createdAt,
    updatedAt: normalized.updatedAt
  };
}

function withUserDefaults(user) {
  const role = user.role === "admin" ? "admin" : "user";
  const defaultLimit = role === "admin" ? DEFAULT_ADMIN_QUOTA : DEFAULT_USER_QUOTA;
  return {
    ...user,
    role,
    quotaLimit: Number.isFinite(Number(user.quotaLimit)) ? Math.max(0, Math.floor(Number(user.quotaLimit))) : defaultLimit,
    quotaUsed: Number.isFinite(Number(user.quotaUsed)) ? Math.max(0, Math.floor(Number(user.quotaUsed))) : 0
  };
}

function quotaInfo(user) {
  const normalized = withUserDefaults(user);
  const limit = normalized.quotaLimit;
  const used = normalized.quotaUsed;
  return {
    limit,
    used,
    remaining: Math.max(0, limit - used)
  };
}

function normalizeUsername(value) {
  const username = String(value || "").trim().toLowerCase();
  return /^[a-z0-9_-]{3,32}$/.test(username) ? username : "";
}

function textOr(value, fallback) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function arrayOfText(value, fallback) {
  if (!Array.isArray(value)) return fallback;
  return value.map((item) => String(item).trim()).filter(Boolean);
}
