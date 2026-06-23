const authGate = document.querySelector("#authGate");
const main = document.querySelector("main");
const siteNav = document.querySelector("#siteNav");
const adminNavLink = document.querySelector("#adminNavLink");
const accountBar = document.querySelector("#accountBar");
const accountName = document.querySelector("#accountName");
const logoutButton = document.querySelector("#logoutButton");
const loginTab = document.querySelector("#loginTab");
const registerTab = document.querySelector("#registerTab");
const loginForm = document.querySelector("#loginForm");
const registerForm = document.querySelector("#registerForm");
const authMessage = document.querySelector("#authMessage");
const adminSection = document.querySelector("#admin");
const adminFeedback = document.querySelector("#adminFeedback");
const usersTableBody = document.querySelector("#usersTableBody");
const refreshUsersButton = document.querySelector("#refreshUsersButton");

const imageInput = document.querySelector("#imageInput");
const dropZone = document.querySelector("#dropZone");
const previewWrap = document.querySelector("#previewWrap");
const previewImage = document.querySelector("#previewImage");
const clearButton = document.querySelector("#clearButton");
const noteInput = document.querySelector("#noteInput");
const suggestedQuestions = document.querySelector("#suggestedQuestions");
const rotateQuestionsButton = document.querySelector("#rotateQuestionsButton");
const textModelSelect = document.querySelector("#textModelSelect");
const visionModelSelect = document.querySelector("#visionModelSelect");
const modelModeHint = document.querySelector("#modelModeHint");
const analyzeButton = document.querySelector("#analyzeButton");
const statusPill = document.querySelector("#statusPill");
const resultTitle = document.querySelector("#resultTitle");
const confidenceText = document.querySelector("#confidenceText");
const riskText = document.querySelector("#riskText");
const evidenceList = document.querySelector("#evidenceList");
const scienceText = document.querySelector("#scienceText");
const extensionText = document.querySelector("#extensionText");
const questionText = document.querySelector("#questionText");
const riskMeter = document.querySelector(".risk-meter");
const uploadPanel = document.querySelector(".upload-panel");
const teacherGuide = document.querySelector("#teacherGuide");
const teacherSprite = document.querySelector("#teacherSprite");
const teacherBubbleText = document.querySelector("#teacherBubbleText");
const teacherProgress = document.querySelector("#teacherProgress");
const teacherPreviousButton = document.querySelector("#teacherPreviousButton");
const teacherPauseButton = document.querySelector("#teacherPauseButton");
const teacherNextButton = document.querySelector("#teacherNextButton");

let imageDataUrl = "";
let currentUser = null;
let suggestionSetIndex = 0;
let isImageProcessing = false;
let conversationHistory = [];
let teacherDialogue = [];
let teacherDialogueIndex = 0;
let teacherAutoplay = true;
let teacherDialogueTimer = null;
let teacherFrameTimer = null;

const teacherActions = {
  wave: { row: 3, frames: 4, interval: 260, label: "正在向你挥手" },
  listen: { row: 6, frames: 6, interval: 420, label: "正在认真倾听" },
  think: { row: 8, frames: 6, interval: 360, label: "正在认真思考" },
  explain: { row: 0, frames: 6, interval: 380, label: "正在温柔讲解" },
  encourage: { row: 4, frames: 5, interval: 240, label: "正在为你鼓励" },
  warn: { row: 5, frames: 8, interval: 330, label: "正在提醒安全事项" },
  ask: { row: 8, frames: 6, interval: 380, label: "正在引导你继续思考" }
};

const defaultSuggestionSets = [
  ["香菇为什么喜欢潮湿环境？", "菌丝到底是什么？", "AI 是怎么看懂图片的？"],
  ["菌棒为什么会长出绿色斑块？", "健康香菇一般长什么样？", "拍照识别时要注意什么？"],
  ["香菇和普通蘑菇有什么不同？", "霉菌会怎样影响菌棒？", "为什么 AI 也可能判断错？"],
  ["农业里还能怎样使用 AI？", "菇棚为什么要通风？", "如果图片模糊怎么办？"]
];

init();

async function init() {
  bindAuth();
  bindUploader();
  renderSuggestedQuestions(defaultSuggestionSets[0]);
  playTeacherDialogue([
    { action: "wave", text: "你好呀，我是星禾支教队的小日月老师。" },
    { action: "listen", text: "把照片或问题交给我，我们一起认真观察。" }
  ]);
  const { user } = await api("/api/auth/me");
  setSession(user);
}

function bindAuth() {
  loginTab.addEventListener("click", () => setAuthMode("login"));
  registerTab.addEventListener("click", () => setAuthMode("register"));

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setAuthMessage("正在登录...");
    const form = new FormData(loginForm);
    try {
      const result = await api("/api/auth/login", {
        method: "POST",
        body: {
          username: form.get("username"),
          password: form.get("password")
        }
      });
      loginForm.reset();
      setSession(result.user);
    } catch (error) {
      setAuthMessage(error.message, true);
    }
  });

  registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setAuthMessage("正在提交注册...");
    const form = new FormData(registerForm);
    try {
      const result = await api("/api/auth/register", {
        method: "POST",
        body: {
          displayName: form.get("displayName"),
          username: form.get("username"),
          password: form.get("password")
        }
      });
      registerForm.reset();
      setAuthMode("login");
      setAuthMessage(result.message || "注册已提交，请等待管理员审核。");
      if (currentUser?.role === "admin") loadUsers();
    } catch (error) {
      setAuthMessage(error.message, true);
    }
  });

  logoutButton.addEventListener("click", async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    setSession(null);
  });

  refreshUsersButton.addEventListener("click", () => loadUsers());
}

function bindUploader() {
  dropZone.addEventListener("dragover", (event) => {
    event.preventDefault();
    dropZone.classList.add("drag-over");
  });

  dropZone.addEventListener("dragleave", () => {
    dropZone.classList.remove("drag-over");
  });

  dropZone.addEventListener("drop", (event) => {
    event.preventDefault();
    dropZone.classList.remove("drag-over");
    const file = event.dataTransfer.files?.[0];
    if (file) loadImage(file);
  });

  imageInput.addEventListener("change", () => {
    const file = imageInput.files?.[0];
    if (file) loadImage(file);
  });

  clearButton.addEventListener("click", () => {
    imageDataUrl = "";
    isImageProcessing = false;
    imageInput.value = "";
    previewImage.removeAttribute("src");
    previewWrap.hidden = true;
    statusPill.textContent = noteInput.value.trim() ? "可直接聊天" : "等待输入";
    updateAnalyzeButton();
  });

  noteInput.addEventListener("input", updateAnalyzeButton);
  textModelSelect.addEventListener("change", updateAnalyzeButton);
  visionModelSelect.addEventListener("change", updateAnalyzeButton);
  suggestedQuestions.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    fillQuestion(button.dataset.question || button.textContent);
  });
  rotateQuestionsButton.addEventListener("click", () => {
    suggestionSetIndex = (suggestionSetIndex + 1) % defaultSuggestionSets.length;
    renderSuggestedQuestions(defaultSuggestionSets[suggestionSetIndex]);
  });
  teacherPreviousButton.addEventListener("click", () => showTeacherDialogueStep(teacherDialogueIndex - 1, false));
  teacherNextButton.addEventListener("click", () => showTeacherDialogueStep(teacherDialogueIndex + 1, false));
  teacherPauseButton.addEventListener("click", () => {
    teacherAutoplay = !teacherAutoplay;
    teacherPauseButton.textContent = teacherAutoplay ? "暂停" : "继续";
    if (teacherAutoplay) scheduleTeacherDialogueStep();
    else clearTimeout(teacherDialogueTimer);
  });

  analyzeButton.addEventListener("click", async () => {
    if (isImageProcessing || (!imageDataUrl && !noteInput.value.trim())) return;

    const userQuestion = noteInput.value.trim() || "请观察这张图片。";
    setLoading(true);
    try {
      const result = await api("/api/analyze", {
        method: "POST",
        body: {
          imageDataUrl,
          note: noteInput.value.trim(),
          textModel: textModelSelect.value,
          visionModel: visionModelSelect.value,
          history: conversationHistory.slice(-6)
        }
      });
      renderResult(result);
      rememberConversation(userQuestion, result);
      if (result.user) {
        currentUser = result.user;
        renderAccountName(result.user);
      }
    } catch (error) {
      renderError(error);
    } finally {
      setLoading(false);
    }
  });
}

function setAuthMode(mode) {
  const isLogin = mode === "login";
  loginTab.classList.toggle("active", isLogin);
  registerTab.classList.toggle("active", !isLogin);
  loginForm.hidden = !isLogin;
  registerForm.hidden = isLogin;
}

function setSession(user) {
  currentUser = user;
  const loggedIn = Boolean(user);
  authGate.hidden = loggedIn;
  main.hidden = !loggedIn;
  siteNav.hidden = !loggedIn;
  accountBar.hidden = !loggedIn;
  adminSection.hidden = !loggedIn || user.role !== "admin";
  adminNavLink.hidden = !loggedIn || user.role !== "admin";

  if (!loggedIn) {
    conversationHistory = [];
    accountName.textContent = "未登录";
    setAuthMessage("姓名拼音只支持字母、数字、下划线和短横线。");
    return;
  }

  renderAccountName(user);
  if (user.role === "admin") loadUsers();
}

async function loadUsers() {
  if (!currentUser || currentUser.role !== "admin") return;
  usersTableBody.innerHTML = `<tr><td colspan="6">正在读取用户列表...</td></tr>`;

  try {
    const { users } = await api("/api/admin/users");
    if (!users.length) {
      usersTableBody.innerHTML = `<tr><td colspan="6">暂无用户。</td></tr>`;
      return;
    }

    usersTableBody.innerHTML = "";
    for (const user of users) {
      usersTableBody.append(renderUserRow(user));
    }
  } catch (error) {
    usersTableBody.innerHTML = `<tr><td colspan="6">${escapeHtml(error.message)}</td></tr>`;
  }
}

function renderUserRow(user) {
  const quota = user.quota || { limit: 0, used: 0, remaining: 0 };
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td>
      <div class="user-cell">
        <b>${escapeHtml(user.displayName || user.username)}</b>
        <span>@${escapeHtml(user.username)}</span>
      </div>
    </td>
    <td><span class="status-badge ${escapeHtml(user.status)}">${statusText(user.status)}</span></td>
    <td>
      <select class="role-select" aria-label="设置 ${escapeHtml(user.username)} 的权限"${user.id === currentUser?.id ? " disabled" : ""}>
        <option value="user"${user.role === "user" ? " selected" : ""}>用户</option>
        <option value="admin"${user.role === "admin" ? " selected" : ""}>管理员</option>
      </select>
    </td>
    <td>
      <div class="quota-cell">
        <span>${formatNumber(quota.used)} / ${formatNumber(quota.limit)}</span>
        <input class="quota-input" type="number" min="0" max="10000000" step="1000" value="${quota.limit}" aria-label="设置 ${escapeHtml(user.username)} 的额度" />
      </div>
    </td>
    <td>${formatDate(user.createdAt)}</td>
    <td>
      <div class="row-actions">
        <button type="button" data-action="approved"${user.id === currentUser?.id || user.status === "approved" ? " disabled" : ""}>${user.status === "approved" ? "已通过" : "通过"}</button>
        <button type="button" class="danger" data-action="rejected"${user.id === currentUser?.id || user.status === "rejected" ? " disabled" : ""}>${user.status === "rejected" ? "已拒绝" : "拒绝"}</button>
        <button type="button" data-reset="quota">重置额度</button>
        ${user.status === "rejected" ? `<button type="button" class="danger delete" data-delete="record">删除记录</button>` : ""}
      </div>
    </td>
  `;

  const select = tr.querySelector("select");
  select.addEventListener("change", async () => {
    await updateUser(user.id, { role: select.value });
  });

  const quotaInput = tr.querySelector(".quota-input");
  quotaInput.addEventListener("change", async () => {
    await updateUser(user.id, { quotaLimit: Number(quotaInput.value) });
  });

  tr.querySelectorAll("button[data-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const action = button.dataset.action;
      await updateUser(user.id, { status: action }, button, action === "approved" ? "已通过该用户。" : "已拒绝该用户。");
    });
  });

  tr.querySelector("button[data-reset='quota']").addEventListener("click", async () => {
    await updateUser(user.id, { resetQuota: true }, tr.querySelector("button[data-reset='quota']"), "已重置该用户额度。");
  });

  const deleteButton = tr.querySelector("button[data-delete='record']");
  deleteButton?.addEventListener("click", async () => {
    const label = user.displayName || user.username;
    const confirmed = window.confirm(`确定删除“${label}”这条已拒绝申请记录吗？删除后列表里不会再显示。`);
    if (!confirmed) return;
    await deleteRejectedUser(user.id, deleteButton, "已删除该拒绝记录。");
  });

  return tr;
}

async function updateUser(id, patch, button, successMessage = "已更新用户信息。") {
  const originalText = button?.textContent;
  try {
    if (button) {
      button.disabled = true;
      button.textContent = "处理中...";
    }
    setAdminFeedback("正在提交修改...");
    await api(`/api/admin/users/${id}`, {
      method: "PATCH",
      body: patch
    });
    await loadUsers();
    setAdminFeedback(successMessage);
  } catch (error) {
    setAdminFeedback(error.message, true);
    await loadUsers();
  } finally {
    if (button && originalText) {
      button.textContent = originalText;
    }
  }
}

async function deleteRejectedUser(id, button, successMessage = "已删除该拒绝记录。") {
  const originalText = button?.textContent;
  try {
    if (button) {
      button.disabled = true;
      button.textContent = "删除中...";
    }
    setAdminFeedback("正在删除记录...");
    await api(`/api/admin/users/${id}`, {
      method: "DELETE"
    });
    await loadUsers();
    setAdminFeedback(successMessage);
  } catch (error) {
    setAdminFeedback(error.message, true);
    await loadUsers();
  } finally {
    if (button && originalText) {
      button.textContent = originalText;
    }
  }
}

function setAdminFeedback(message, isError = false) {
  if (!adminFeedback) return;
  adminFeedback.textContent = message;
  adminFeedback.classList.toggle("is-error", isError);
}

async function loadImage(file) {
  if (!isImageFile(file)) {
    renderError(new Error("请上传图片文件。"));
    return;
  }

  isImageProcessing = true;
  imageDataUrl = "";
  previewWrap.hidden = true;
  statusPill.textContent = "正在处理图片...";
  updateAnalyzeButton();

  try {
    const preparedDataUrl = await prepareImageForUpload(file);
    imageDataUrl = preparedDataUrl;
    previewImage.src = preparedDataUrl;
    previewWrap.hidden = false;
    statusPill.textContent = "图片已就绪";
    updateAnalyzeButton();
  } catch (error) {
    imageInput.value = "";
    renderError(error);
    statusPill.textContent = noteInput.value.trim() ? "可直接聊天" : "等待输入";
    updateAnalyzeButton();
  } finally {
    isImageProcessing = false;
    updateAnalyzeButton();
  }
}

function setLoading(isLoading) {
  uploadPanel.classList.toggle("is-loading", isLoading);
  analyzeButton.disabled = isLoading || isImageProcessing || (!imageDataUrl && !noteInput.value.trim());
  analyzeButton.querySelector("span").textContent = isLoading ? "AI 正在组织回复..." : "发送给星禾识菇 Agent";
  statusPill.textContent = isLoading ? "思考中" : statusPill.textContent;
  if (isLoading) {
    clearTimeout(teacherDialogueTimer);
    teacherBubbleText.textContent = imageDataUrl
      ? "我正在仔细看看照片里的颜色、形态和生长环境。"
      : "我正在整理这个问题，马上一步一步讲给你听。";
    teacherProgress.textContent = "思考中";
    teacherPreviousButton.disabled = true;
    teacherNextButton.disabled = true;
    setTeacherAction("think");
  }
}

function updateAnalyzeButton() {
  const canSend = Boolean(imageDataUrl || noteInput.value.trim());
  if (isImageProcessing) {
    analyzeButton.disabled = true;
    modelModeHint.textContent = "正在处理相册图片，完成后会自动启用发送";
    return;
  }
  analyzeButton.disabled = !canSend;
  modelModeHint.textContent = imageDataUrl
    ? `将使用图片识别模型：${visionModelSelect.value}`
    : `将使用文字模型：${textModelSelect.value}`;
  if (!imageDataUrl && noteInput.value.trim()) {
    statusPill.textContent = "可直接聊天";
  } else if (!imageDataUrl) {
    statusPill.textContent = "等待输入";
  }
}

function isImageFile(file) {
  const type = String(file?.type || "");
  const name = String(file?.name || "").toLowerCase();
  return type.startsWith("image/") || /\.(png|jpe?g|webp|gif|heic|heif)$/.test(name);
}

async function prepareImageForUpload(file) {
  const type = String(file.type || "");
  const isDirectlySupported = /^image\/(png|jpe?g|webp|gif)$/i.test(type);
  const shouldCompress = file.size > 2.5 * 1024 * 1024 || /heic|heif/i.test(type) || /\.(heic|heif)$/i.test(file.name || "");

  if (isDirectlySupported && !shouldCompress) {
    return readFileAsDataUrl(file);
  }

  try {
    return await compressImageToJpeg(file);
  } catch {
    if (isDirectlySupported && file.size <= 7 * 1024 * 1024) {
      return readFileAsDataUrl(file);
    }
    throw new Error("这张相册图片可能是 HEIC 或过大的原图，当前浏览器没有成功转换。请换一张照片，或用相机直接拍一张再上传。");
  }
}

function readFileAsDataUrl(file) {
  if (file.size > 7 * 1024 * 1024) {
    throw new Error("图片太大，请换一张较小的图片，或用相机直接拍照上传。");
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", () => reject(new Error("图片读取失败，请重新选择。")));
    reader.readAsDataURL(file);
  });
}

async function compressImageToJpeg(file) {
  const image = await loadImageElement(file);
  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height));
  let width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
  let height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("浏览器无法处理这张图片。");
  }

  for (const quality of [0.86, 0.78, 0.68]) {
    canvas.width = width;
    canvas.height = height;
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    if (dataUrlBytes(dataUrl) <= 6.8 * 1024 * 1024) return dataUrl;
    width = Math.max(1, Math.round(width * 0.82));
    height = Math.max(1, Math.round(height * 0.82));
  }

  throw new Error("图片压缩后仍然太大，请换一张较小的图片。");
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.addEventListener("load", () => {
      URL.revokeObjectURL(url);
      resolve(image);
    });
    image.addEventListener("error", () => {
      URL.revokeObjectURL(url);
      reject(new Error("图片解码失败。"));
    });
    image.src = url;
  });
}

function dataUrlBytes(dataUrl) {
  return Math.floor((String(dataUrl).length * 3) / 4);
}

function playTeacherDialogue(dialogue) {
  const normalized = Array.isArray(dialogue)
    ? dialogue
        .map((item) => ({
          action: teacherActions[item?.action] ? item.action : "explain",
          text: String(item?.text || "").trim()
        }))
        .filter((item) => item.text)
        .slice(0, 8)
    : [];

  teacherDialogue = normalized.length
    ? normalized
    : [{ action: "listen", text: "我已经准备好了，我们一起从观察开始吧。" }];
  teacherDialogueIndex = 0;
  teacherAutoplay = true;
  teacherPauseButton.textContent = "暂停";
  teacherGuide.classList.add("has-dialogue");
  showTeacherDialogueStep(0, true);
}

function showTeacherDialogueStep(index, keepAutoplay = teacherAutoplay) {
  if (!teacherDialogue.length) return;
  clearTimeout(teacherDialogueTimer);
  teacherDialogueIndex = Math.max(0, Math.min(index, teacherDialogue.length - 1));
  teacherAutoplay = keepAutoplay;
  teacherPauseButton.textContent = teacherAutoplay ? "暂停" : "继续";

  const item = teacherDialogue[teacherDialogueIndex];
  teacherBubbleText.textContent = item.text;
  teacherProgress.textContent = `${teacherDialogueIndex + 1} / ${teacherDialogue.length}`;
  teacherPreviousButton.disabled = teacherDialogueIndex === 0;
  teacherNextButton.disabled = teacherDialogueIndex === teacherDialogue.length - 1;
  setTeacherAction(item.action);

  if (teacherAutoplay) scheduleTeacherDialogueStep();
}

function scheduleTeacherDialogueStep() {
  clearTimeout(teacherDialogueTimer);
  if (!teacherAutoplay || teacherDialogueIndex >= teacherDialogue.length - 1) return;
  const textLength = teacherDialogue[teacherDialogueIndex]?.text.length || 0;
  const delay = Math.min(6000, Math.max(2800, 1700 + textLength * 92));
  teacherDialogueTimer = setTimeout(() => showTeacherDialogueStep(teacherDialogueIndex + 1, true), delay);
}

function setTeacherAction(actionName) {
  const action = teacherActions[actionName] || teacherActions.explain;
  clearInterval(teacherFrameTimer);
  let frame = 0;

  const paintFrame = () => {
    teacherSprite.style.setProperty("--teacher-row", action.row);
    teacherSprite.style.setProperty("--teacher-frame", frame);
  };

  teacherSprite.setAttribute("aria-label", `小日月老师${action.label}`);
  paintFrame();

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || action.frames <= 1) return;
  teacherFrameTimer = setInterval(() => {
    frame = (frame + 1) % action.frames;
    paintFrame();
  }, action.interval);
}

function rememberConversation(question, result) {
  const answer = Array.isArray(result.dialogue)
    ? result.dialogue.map((item) => item.text).filter(Boolean).join("")
    : result.science_note || "";
  conversationHistory.push(
    { role: "user", content: String(question || "").slice(0, 240) },
    { role: "assistant", content: String(answer || "").slice(0, 240) }
  );
  conversationHistory = conversationHistory.slice(-6);
}

function renderResult(result) {
  statusPill.textContent = result.source === "kimi" ? `Kimi 已返回 · ${result.model || ""}`.trim() : "演示结果";
  resultTitle.textContent = result.result || "无法判断";
  confidenceText.textContent = result.confidence || "-";
  riskText.textContent = result.risk_level || "-";
  scienceText.textContent = result.science_note || "暂时没有科普解释。";
  extensionText.textContent = result.extension_note || "可以继续比较菌丝、湿度、通风和光照这些影响因素。";
  questionText.textContent = result.classroom_question || "我们还能收集什么证据来验证 AI 的判断？";
  if (Array.isArray(result.suggested_questions) && result.suggested_questions.length) {
    renderSuggestedQuestions(result.suggested_questions);
  }
  playTeacherDialogue(result.dialogue);

  evidenceList.innerHTML = "";
  const evidence = Array.isArray(result.visual_evidence) && result.visual_evidence.length
    ? result.visual_evidence
    : ["图片信息不足，建议重新拍摄。"];

  for (const item of evidence) {
    const li = document.createElement("li");
    li.textContent = item;
    evidenceList.append(li);
  }

  updateRiskMeter(result.risk_level);
}

function renderAccountName(user) {
  const quota = user.quota || { remaining: 0, limit: 0 };
  accountName.textContent = `${user.displayName || user.username} · ${user.role === "admin" ? "管理员" : "用户"} · 剩余 ${formatNumber(quota.remaining)}/${formatNumber(quota.limit)}`;
}

function renderError(error) {
  statusPill.textContent = "需要处理";
  resultTitle.textContent = "暂时无法识别";
  confidenceText.textContent = "-";
  riskText.textContent = "-";
  scienceText.textContent = "接口或图片读取出现问题。";
  extensionText.textContent = "可以换一个更具体的问题，或补充图片里的主体、颜色、位置和环境。";
  questionText.textContent = "遇到回复失败时，我们可以如何改进提问、图片和描述？";
  evidenceList.innerHTML = "<li>请检查图片格式、问题内容、登录状态或网络连接。</li>";
  playTeacherDialogue([
    { action: "warn", text: "这次没有顺利收到回答，先别着急。" },
    { action: "listen", text: "我们可以检查网络、图片格式，或者换一个更具体的问题。" }
  ]);
  updateRiskMeter("");
}

function renderSuggestedQuestions(questions) {
  suggestedQuestions.innerHTML = "";
  for (const question of questions.slice(0, 4)) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.question = question;
    button.textContent = question;
    suggestedQuestions.append(button);
  }
}

function fillQuestion(question) {
  noteInput.value = String(question || "").trim();
  noteInput.focus();
  updateAnalyzeButton();
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    method: options.method || "GET",
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "请求失败。");
  return result;
}

function setAuthMessage(message, isError = false) {
  authMessage.textContent = message;
  authMessage.style.color = isError ? "#843c2b" : "";
}

function updateRiskMeter(riskLevel) {
  riskMeter.classList.remove("low", "medium", "high");
  const text = String(riskLevel || "");
  if (text.includes("高")) {
    riskMeter.classList.add("high");
  } else if (text.includes("中") || text.includes("较")) {
    riskMeter.classList.add("medium");
  } else if (text.includes("低")) {
    riskMeter.classList.add("low");
  }
}

function statusText(status) {
  return {
    approved: "已通过",
    pending: "待审核",
    rejected: "已拒绝"
  }[status] || status;
}

function formatDate(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function formatNumber(value) {
  return new Intl.NumberFormat("zh-CN").format(Number(value || 0));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
