const $ = (id) => document.getElementById(id);
const BEHAVIOR_KEYS = ["normal", "inprivate", "killSwitch", "autoRestart"];
let settings = null;
let currentConf = "";

function setMsg(el, text, ok) {
  el.textContent = text || "";
  el.className = "msg" + (ok ? " ok" : text ? " error" : "");
}

function maskKeys(text) {
  return text.replace(/^(\s*(PrivateKey|PresharedKey)\s*=\s*).*$/gim, "$1••••••••");
}

// Reads the fields shown in the summary from a WireGuard config.
function parseConf(text) {
  const out = {};
  let section = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const sec = line.match(/^\[(.+)\]$/);
    if (sec) { section = sec[1]; continue; }
    const kv = line.match(/^([^=#]+?)\s*=\s*(.*)$/);
    if (kv) out[section + "." + kv[1]] = kv[2];
  }
  return out;
}

function renderConf(text, generated) {
  currentConf = text;
  $("noConf").hidden = !!text;
  const dl = $("summary");
  dl.hidden = !text;
  dl.innerHTML = "";
  if (text) {
    const c = parseConf(text);
    const rows = [
      ["Server", c["Peer.Endpoint"]],
      ["Address", c["Interface.Address"]],
      ["DNS", c["Interface.DNS"] || "not set"],
      ["AllowedIPs", c["Peer.AllowedIPs"]],
      ["Server public key", c["Peer.PublicKey"]]
    ];
    for (const [k, v] of rows) {
      const dt = document.createElement("dt"); dt.textContent = k;
      const dd = document.createElement("dd"); dd.textContent = v || "-";
      dl.append(dt, dd);
    }
  }
  $("generated").textContent = generated ? maskKeys(generated) : "-";
}

async function loadConf() {
  try {
    const res = await hostCall("getConfig");
    renderConf(res.conf || "", res.generated || "");
  } catch (e) {
    setMsg($("confMsg"), hostErrorText(e));
  }
}

async function saveConf(text) {
  setMsg($("confMsg"), "Validating…", true);
  try {
    const res = await hostCall("setConfig", { conf: text });
    renderConf(text, res.generated);
    $("editor").hidden = true;
    settings = await getSettings();
    if (settings.enabled) {
      await hostCall("restart");
      await notifyRestarted();
      setMsg($("confMsg"), "Saved. The VPN was restarted.", true);
    } else {
      setMsg($("confMsg"), "Saved.", true);
    }
    refreshStatus();
  } catch (e) {
    setMsg($("confMsg"), hostErrorText(e));
  }
}

async function refreshStatus() {
  const dot = $("dot"), text = $("statusText");
  try {
    settings = await getSettings();
    const res = await hostCall(settings.enabled ? "check" : "status");
    if (!res.hasExe) { dot.className = "dot bad"; text.textContent = "wireproxy.exe not found"; }
    else if (!settings.enabled) { dot.className = "dot"; text.textContent = "VPN is off"; }
    else if (res.ip) { dot.className = "dot on"; text.textContent = "VPN is on · " + res.ip; }
    else if (res.running) { dot.className = "dot warn"; text.textContent = "No traffic getting through"; }
    else { dot.className = "dot bad"; text.textContent = "wireproxy is not running"; }
  } catch (e) {
    dot.className = "dot bad";
    text.textContent = hostErrorText(e);
  }
}

async function refreshLog() {
  try {
    const res = await hostCall("log", { lines: 400 });
    const pre = $("log");
    const atBottom = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 20;
    pre.textContent = maskKeys(res.log || "") || "The log is empty.";
    if (atBottom) pre.scrollTop = pre.scrollHeight;
  } catch (e) {
    $("log").textContent = hostErrorText(e);
  }
}

async function updateIncogNote() {
  const s = await getSettings();
  $("incogNote").hidden = !s.inprivate || (await chrome.extension.isAllowedIncognitoAccess());
}

// --- Config ---
$("upload").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", async (ev) => {
  const f = ev.target.files[0];
  ev.target.value = "";
  if (!f) return;
  if (f.size > 64 * 1024) { setMsg($("confMsg"), "File is too large to be a WireGuard config."); return; }
  await saveConf(await f.text());
});
$("edit").addEventListener("click", () => {
  $("confText").value = currentConf;
  $("editor").hidden = false;
  $("confText").focus();
});
$("cancelEdit").addEventListener("click", () => { $("editor").hidden = true; });
$("saveConf").addEventListener("click", () => saveConf($("confText").value));

// --- Port ---
$("savePort").addEventListener("click", async () => {
  const port = parseInt($("port").value, 10);
  if (!(port >= 1024 && port <= 65535)) { setMsg($("portMsg"), "The port must be between 1024 and 65535."); return; }
  await chrome.storage.local.set({ port });
  settings = await getSettings();
  try {
    if (settings.enabled) {
      await hostCall("restart");
      await notifyRestarted();
      setMsg($("portMsg"), "Saved. The VPN was restarted on the new port.", true);
    } else {
      setMsg($("portMsg"), "Saved.", true);
    }
    const res = await hostCall("getConfig");
    renderConf(res.conf || "", res.generated || "");
  } catch (e) {
    setMsg($("portMsg"), hostErrorText(e));
  }
  refreshStatus();
});

// --- Behavior switches ---
for (const key of BEHAVIOR_KEYS) {
  $(key).addEventListener("change", async (ev) => {
    await chrome.storage.local.set({ [key]: ev.target.checked });
    updateIncogNote();
  });
}

// --- Log ---
$("refreshLog").addEventListener("click", refreshLog);
$("clearLog").addEventListener("click", async () => {
  try { await hostCall("clearLog"); setMsg($("logMsg"), ""); refreshLog(); }
  catch (e) { setMsg($("logMsg"), hostErrorText(e)); }
});
setInterval(() => { if ($("autoLog").checked && !document.hidden) refreshLog(); }, 2000);
setInterval(() => { if (!document.hidden) refreshStatus(); }, 15000);

// Keep the page in sync when settings change from the popup.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  for (const key of BEHAVIOR_KEYS) {
    if (key in changes) $(key).checked = changes[key].newValue;
  }
  if ("enabled" in changes) refreshStatus();
});

(async () => {
  settings = await getSettings();
  $("port").value = settings.port;
  for (const key of BEHAVIOR_KEYS) $(key).checked = settings[key];
  updateIncogNote();
  await loadConf();
  refreshStatus();
  refreshLog();
})();
