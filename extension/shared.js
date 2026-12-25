// Helpers shared by the popup, the options page and the background service worker.
const HOST_NAME = "com.wireproxyvpn.host";

const DEFAULTS = {
  enabled: false,     // VPN is on
  normal: false,      // route normal windows through the VPN
  inprivate: true,    // route InPrivate or Incognito windows through the VPN
  killSwitch: false,  // block traffic when the VPN is down
  autoRestart: true,  // restart wireproxy automatically when it stalls
  port: 25344         // local SOCKS5 port
};

async function getSettings() {
  return Object.assign({}, DEFAULTS, await chrome.storage.local.get(Object.keys(DEFAULTS)));
}

async function hostCall(cmd, extra) {
  const { port } = await getSettings();
  const res = await chrome.runtime.sendNativeMessage(HOST_NAME, Object.assign({ cmd, port }, extra || {}));
  if (!res || !res.ok) throw new Error((res && res.error) || "No response from the native host");
  return res;
}

// Tells the background worker that wireproxy was restarted so it re-applies the proxy right away.
async function notifyRestarted() {
  try { await chrome.runtime.sendMessage({ type: "reapply" }); } catch (e) { /* worker not ready */ }
}

function hostErrorText(e) {
  const msg = String((e && e.message) || e);
  if (/native messaging host not found|Specified native messaging host/i.test(msg)) {
    return "Native host not found. Run install.bat in the package folder, then restart the browser.";
  }
  return msg;
}
