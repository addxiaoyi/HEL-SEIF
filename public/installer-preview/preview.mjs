const $ = (selector) => document.querySelector(selector);
let progress = 0;
let timer;
let state = "setup";
let failedOnce = false;
let pausedByDialog = false;
const stages = ["setup", "install", "done"];
const workflowSteps = document.querySelectorAll(".workflow-steps li");
const downloadEnd = 64;
const verifyEnd = 80;
const exampleSize = 112;

function show(next) {
  clearInterval(timer);
  state = next;
  for (const id of stages) $(`#${id}`).hidden = id !== next;
  const currentStep = stages.indexOf(next);
  workflowSteps.forEach((step, index) => {
    step.classList.toggle("complete", index < currentStep);
    if (index === currentStep) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  });
  $("#scenario").disabled = next !== "setup";
  $("#skip").hidden = next !== "setup";
  if (next === "done") {
    $("#result-path").textContent = $("#directory").value.trim();
    $("#result-scope").textContent =
      $("input[name=scope]:checked").value === "user" ? "仅当前用户" : "所有用户";
    $("#result-desktop").textContent = $("#desktop").checked ? "创建" : "不创建";
    $("#result-startup").textContent = $("#startup").checked ? "开启" : "关闭";
  }
  if (next !== "setup") {
    const heading = $(`#${next} h2`);
    heading.tabIndex = -1;
    heading.focus();
  }
}

function validate() {
  const path = $("#directory").value.trim();
  // 预览只做路径格式检查；磁盘存在性和 ACL 必须交给正式安装器。
  const valid =
    /^[a-z]:\\[^<>:"/|?*]+$/i.test(path) &&
    ![...path].some((character) => character.charCodeAt(0) < 32) &&
    !path
      .split("\\")
      .slice(1)
      .some(
        (part) =>
          !part ||
          part === "." ||
          part === ".." ||
          /[. ]$/.test(part) ||
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
      );
  $("#path-error").hidden = valid;
  $("#path-error").textContent = valid
    ? ""
    : "请输入包含文件夹的 Windows 绝对路径，例如 D:\\Apps\\Helself。";
  $("#directory").setAttribute("aria-invalid", String(!valid));
  $("#start").disabled = !valid;
  return valid;
}

function updatePermission() {
  $("#permission-text").textContent =
    $("input[name=scope]:checked").value === "all"
      ? "安装时 Windows 会请求管理员授权。"
      : "请选择当前账户有写入权限的目录。";
}

function renderProgress() {
  const downloaded = Math.min(progress / downloadEnd, 1);
  const percent = Math.floor(downloaded * 100);
  $("#progress-number").textContent = percent;
  $("#progress-fill").style.width = `${percent}%`;
  $(".progress-track").setAttribute("aria-valuenow", String(percent));
  const current = progress < downloadEnd ? 0 : progress < verifyEnd ? 1 : 2;
  $("#stage-label").textContent = ["下载安装包", "校验文件", "安装程序"][current];
  $("#progress-detail").textContent = [
    `${(downloaded * exampleSize).toFixed(1)} / ${exampleSize} MB（模拟）`,
    "正在检查安装包的完整性。",
    "正在写入程序文件和快捷方式。",
  ][current];
  ["download", "verify", "install"].forEach((task, index) => {
    const element = $(`#task-${task}`);
    element.className = index < current ? "complete" : index === current ? "active" : "";
    element.querySelector("span").textContent =
      index < current ? "已完成" : index === current ? "进行中" : "等待中";
  });
}

function run() {
  state = "install";
  $("#pause").textContent = "暂停";
  $("#pause").hidden = false;
  $("#retry").hidden = true;
  $("#install-error").hidden = true;
  $("#install-heading").textContent = "正在安装 Helself";
  $("#install-subtitle").textContent = "请保持此窗口打开。";
  $("#install .status-mark").className = "status-mark downloading";
  clearInterval(timer);
  timer = setInterval(() => {
    progress = Math.min(100, progress + 2);
    renderProgress();
    if ($("#scenario").value === "offline" && progress >= 32 && !failedOnce) {
      failedOnce = true;
      clearInterval(timer);
      state = "error";
      $("#install-error").hidden = false;
      $("#pause").hidden = true;
      $("#retry").hidden = false;
      $("#install-heading").textContent = "下载中断";
      $("#install-subtitle").textContent = "安装设置已保留。";
      $("#install .status-mark").className = "status-mark problem";
      $("#task-download").className = "failed";
      $("#task-download span").textContent = "已中断";
    } else if (progress === 100) show("done");
  }, 240);
}

$("#start").addEventListener("click", () => {
  if (!validate()) return;
  progress = 0;
  failedOnce = false;
  $("#target-path").textContent = $("#directory").value.trim();
  show("install");
  renderProgress();
  run();
});
$("#directory").addEventListener("input", validate);
document
  .querySelectorAll("input[name=scope]")
  .forEach((input) => input.addEventListener("change", updatePermission));
$("#browse").addEventListener("click", () => {
  $("#custom-path").value = $("#directory").value;
  $("#path-dialog").showModal();
});
$("#path-dialog").addEventListener("close", () => {
  if ($("#path-dialog").returnValue === "save") {
    $("#directory").value = $("#custom-path").value.trim();
    validate();
  }
});
$("#scenario").addEventListener("change", () => {
  const noDrive = $("#scenario").value === "no-drive";
  $("#directory").value = noDrive
    ? "C:\\Users\\示例用户\\AppData\\Local\\Programs\\Helself"
    : "D:\\Apps\\Helself";
  $("#path-hint").textContent = noDrive
    ? "未检测到 D 盘，已使用当前用户的本地程序目录。"
    : "个人资料保存在独立的数据目录。";
  validate();
});
$("#pause").addEventListener("click", () => {
  if (state === "paused") return run();
  clearInterval(timer);
  state = "paused";
  $("#pause").textContent = "继续";
  $("#install-heading").textContent = "安装已暂停";
});
$("#retry").addEventListener("click", () => {
  progress = 0;
  renderProgress();
  run();
});
function requestCancel() {
  pausedByDialog = state === "install";
  clearInterval(timer);
  $("#cancel-dialog").showModal();
}
$("#cancel").addEventListener("click", requestCancel);
$("#exit").addEventListener("click", requestCancel);
$("#close").addEventListener("click", requestCancel);
$("#keep").addEventListener("click", () => $("#cancel-dialog").close());
$("#cancel-dialog").addEventListener("close", () => {
  if (pausedByDialog) run();
});
$("#confirm-cancel").addEventListener("click", () => {
  pausedByDialog = false;
  $("#cancel-dialog").close();
  show("setup");
  $("#start").focus();
});
$("#launch").addEventListener("click", () => $("#launch-dialog").showModal());
$("#restart").addEventListener("click", () => show("setup"));
$("#skip").addEventListener("click", () => {
  if (validate()) show("done");
});
validate();
