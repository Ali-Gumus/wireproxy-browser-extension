importScripts("shared.js");

// The browser never falls back to a direct connection on its own: when a proxy in a
// list that also contains DIRECT fails once, Chromium marks it bad for several minutes and silently
// sends traffic around the VPN. Instead, the proxy is always a single fixed SOCKS5 server, and
// the health check below decides whether the tunnel is up. If it is down and the kill switch is
// off, the proxy is removed until the tunnel works again.

function proxyValue(port) {
  return {
    mode: "fixed_servers",
    rules: {
      singleProxy: { scheme: "socks5", host: "127.0.0.1", port: Number(port) },
      bypassList: ["<local>", "localhost", "127.0.0.1", "[::1]"]
    }
  };
}

async function getTunnelUp() {
  const { tunnelUp = true } = await chrome.storage.session.get("tunnelUp");
  return tunnelUp;
}

// Applies the proxy settings to the selected window types.
// There is no DIRECT fallback in the proxy list, so the browser never routes around the VPN by itself.
async function applyProxy() {
  const s = await getSettings();
  const incognitoAllowed = await chrome.extension.isAllowedIncognitoAccess();
  const tunnelUp = await getTunnelUp();
  const useProxy = s.enabled && (tunnelUp || s.killSwitch);
  const regularOn = useProxy && s.normal;
  const inprivateOn = useProxy && s.inprivate;
  const webrtc = chrome.privacy.network.webRTCIPHandlingPolicy;

  // Normal windows
  if (regularOn) {
    await chrome.proxy.settings.set({ scope: "regular", value: proxyValue(s.port) });
    await webrtc.set({ scope: "regular", value: "disable_non_proxied_udp" });
  } else {
    await chrome.proxy.settings.clear({ scope: "regular" });
    await webrtc.clear({ scope: "regular" });
  }

  // Private windows. Without private-window access they follow the normal-window setting.
  if (incognitoAllowed) {
    if (inprivateOn) {
      await chrome.proxy.settings.set({ scope: "incognito_persistent", value: proxyValue(s.port) });
      await webrtc.set({ scope: "incognito_persistent", value: "disable_non_proxied_udp" });
    } else if (regularOn) {
      // Normal windows use the VPN but private windows should not: fall back to system settings.
      await chrome.proxy.settings.set({ scope: "incognito_persistent", value: { mode: "system" } });
      await webrtc.set({ scope: "incognito_persistent", value: "default" });
    } else {
      await chrome.proxy.settings.clear({ scope: "incognito_persistent" });
      await webrtc.clear({ scope: "incognito_persistent" });
    }
  }

  await updateBadge(s, incognitoAllowed, tunnelUp);
}

async function updateBadge(s, incognitoAllowed, tunnelUp) {
  const applied = (s.enabled && s.normal) || (s.enabled && s.inprivate && incognitoAllowed);
  let text = "", color = "#2e7d32", title = "WireproxyVPN";
  if (s.enabled && !applied) {
    text = "!"; color = "#ef6c00"; title = "VPN is on but not applied to any window";
  } else if (s.enabled && !tunnelUp) {
    text = "!"; color = "#ef6c00";
    title = s.killSwitch ? "VPN tunnel is down, traffic is blocked" : "VPN tunnel is down, using your normal connection";
  } else if (s.enabled) {
    text = s.killSwitch ? "KS" : "ON"; color = s.killSwitch ? "#d32f2f" : "#2e7d32"; title = "VPN is on";
  }
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setTitle({ title });
}

async function setTunnelUp(up) {
  if (up === (await getTunnelUp())) return;
  await chrome.storage.session.set({ tunnelUp: up });
  await applyProxy();
}

// Health check: while the VPN is on, query the public IP through the proxy every 30 seconds.
// It decides whether the tunnel is up and, if enabled, restarts wireproxy after two failures in a row.
let checking = false;
async function healthCheck() {
  const s = await getSettings();
  if (!s.enabled || checking) return;
  checking = true;
  try {
    let res = await hostCall("check");
    let { fails = 0 } = await chrome.storage.session.get("fails");
    if (res.running && res.ip) {
      fails = 0;
    } else {
      fails++;
      if (s.autoRestart && (!res.running || fails >= 2)) {
        await hostCall("restart");
        res = await hostCall("check");
        if (res.ip) fails = 0;
      }
    }
    await chrome.storage.session.set({ fails });
    await setTunnelUp(!!(res.running && res.ip));
  } catch (e) {
    console.warn("Health check failed:", e);
    await setTunnelUp(false);
  } finally {
    checking = false;
  }
}

async function onBrowserStart() {
  const s = await getSettings();
  await chrome.storage.session.set({ tunnelUp: true, fails: 0 });
  if (s.enabled) {
    try { await hostCall("start"); } catch (e) { console.warn("Could not start wireproxy:", e); }
  }
  await applyProxy();
  healthCheck();
}

// The popup and the options page send "reapply" after starting or restarting wireproxy.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "reapply") {
    chrome.storage.session.set({ tunnelUp: true, fails: 0 })
      .then(() => applyProxy())
      .then(() => { healthCheck(); sendResponse({ ok: true }); });
    return true;
  }
});

chrome.alarms.create("health", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "health") healthCheck(); });

chrome.runtime.onInstalled.addListener((details) => {
  applyProxy();
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(onBrowserStart);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if ("enabled" in changes) {
    chrome.storage.session.set({ tunnelUp: true, fails: 0 }).then(() => applyProxy());
  } else if (["normal", "inprivate", "killSwitch", "port"].some((k) => k in changes)) {
    applyProxy();
  }
});
applyProxy(); // The extension reloads when private-window access changes, so apply the settings again.
