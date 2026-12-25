const $ = (id) => document.getElementById(id);
const dot = $("dot"), label = $("label"), ipEl = $("ip"), errEl = $("err"), noteEl = $("note");
const toggleBtn = $("toggle"), restartBtn = $("restart");
const switches = ["normal", "inprivate", "killSwitch"];

let settings = null;

function showError(e) {
  errEl.textContent = hostErrorText(e);
  errEl.hidden = false;
}

function busy(text) {
  toggleBtn.disabled = restartBtn.disabled = true;
  label.textContent = text;
  dot.className = "dot";
  ipEl.textContent = "";
  errEl.hidden = true;
}

async function updateNote() {
  const incognitoAllowed = await chrome.extension.isAllowedIncognitoAccess();
  let note = "";
  if (settings.inprivate && !incognitoAllowed) {
    note = "No access to private windows: enable “Allow in InPrivate” or “Allow in Incognito” on the extension's Details page.";
  } else if (settings.enabled && !settings.normal && !settings.inprivate) {
    note = "The VPN is on but no window type is selected.";
  }
  noteEl.textContent = note;
  noteEl.hidden = !note;
}

function render(res) {
  toggleBtn.disabled = false;
  restartBtn.disabled = !settings.enabled;
  toggleBtn.textContent = settings.enabled ? "Turn VPN off" : "Turn VPN on";

  if (res && !res.hasConfig) {
    dot.className = "dot warn";
    label.textContent = "No WireGuard config";
    ipEl.textContent = "Upload your .conf file on the settings page.";
    toggleBtn.disabled = !settings.enabled;
    return;
  }
  if (!settings.enabled) {
    dot.className = "dot";
    label.textContent = "VPN is off";
    ipEl.textContent = "";
    return;
  }
  if (res && res.ip) {
    dot.className = "dot on";
    label.textContent = "VPN is on";
    ipEl.textContent = "Exit IP: " + res.ip;
  } else if (res && res.running) {
    dot.className = "dot warn";
    label.textContent = "No traffic getting through";
    ipEl.textContent = "Try “Restart” or check the log.";
  } else {
    dot.className = "dot bad";
    label.textContent = "wireproxy is not running";
    ipEl.textContent = "";
  }
}

async function run(cmd, text) {
  busy(text);
  let res = null;
  try {
    res = await hostCall(cmd);
    if (cmd === "restart") await notifyRestarted();
    if (settings.enabled && res.running) res = await hostCall("check");
  } catch (e) {
    showError(e);
    dot.className = "dot bad";
    label.textContent = "Error";
  }
  render(res);
  await updateNote();
}

toggleBtn.addEventListener("click", async () => {
  if (!settings.enabled) {
    settings.enabled = true;
    await run("start", "Starting…");
    if (errEl.hidden) await chrome.storage.local.set({ enabled: true });
    else { settings.enabled = false; render(null); }
  } else {
    settings.enabled = false;
    await chrome.storage.local.set({ enabled: false });
    await run("stop", "Stopping…");
  }
});

restartBtn.addEventListener("click", () => run("restart", "Restarting…"));

for (const key of switches) {
  $(key).addEventListener("change", async (ev) => {
    settings[key] = ev.target.checked;
    await chrome.storage.local.set({ [key]: ev.target.checked });
    await updateNote();
  });
}

$("openOptions").addEventListener("click", () => chrome.runtime.openOptionsPage());

(async () => {
  settings = await getSettings();
  for (const key of switches) $(key).checked = settings[key];
  $("port").textContent = "127.0.0.1:" + settings.port;
  await run(settings.enabled ? "check" : "status", "Checking…");
})();
