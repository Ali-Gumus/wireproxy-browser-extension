# WireproxyVPN

Use your own WireGuard VPN only in the browser, while the rest of your computer keeps its normal connection. You choose whether it applies to private windows, normal windows or both.

WireproxyVPN is a browser extension for Windows with a small local helper. The helper runs [wireproxy], which turns your WireGuard connection into a local SOCKS5 proxy. It needs no drivers, no virtual network adapter and no administrator rights.

## Features

- Turn the VPN on and off from the toolbar
- Separate switches for normal and private windows
- Works with a standard WireGuard `.conf` file
- Optional blocking of traffic when the VPN drops
- Automatic restart when the tunnel gets stuck
- Adjustable local port
- Live log and dark interface

## Requirements

- Windows 10 or 11
- Microsoft Edge, Google Chrome or Brave
- A WireGuard `.conf` file from your VPN provider or your own server

## Installation

1. Download this repository with **Code > Download ZIP** and extract it to a permanent folder.
2. Download `wireproxy_windows_amd64.tar.gz` from the [wireproxy releases page][releases], extract it and put `wireproxy.exe` in the `host` folder.
3. Double-click `install.bat`.
4. Open `edge://extensions` in Edge, `chrome://extensions` in Chrome or `brave://extensions` in Brave.
5. Turn on **Developer mode**, click **Load unpacked** and select the `extension` folder.
6. To use the VPN in private windows, open the extension's **Details** page and enable **Allow in InPrivate**. Chrome calls this option **Allow in Incognito**.
7. On the settings page that opens, click **Upload .conf file** and select your WireGuard file.

If you move the folder later, run `install.bat` again and load the extension from its new location.

## Usage

Click the extension icon and choose **Turn VPN on**. The popup shows your exit IP when the tunnel works.

| Option | What it does |
| --- | --- |
| Normal windows | Sends traffic from normal windows through the VPN |
| Private windows | Sends traffic from private windows through the VPN |
| Block traffic if VPN drops | Keeps the selected windows offline while the tunnel is down |
| Restart | Restarts wireproxy and applies the proxy settings again |

When blocking is off and the tunnel goes down, the extension moves the selected windows to your normal connection. It moves them back once the tunnel works again.

The icon shows the current state:

| Badge | Meaning |
| --- | --- |
| ON | The VPN is on |
| KS | The VPN is on and traffic blocking is enabled |
| ! | The tunnel is down or no window type is using the VPN. Hover over the icon for details. |

## Privacy and security

- Your WireGuard file, keys and log are stored in `%LOCALAPPDATA%\WireproxyVPN`, outside this folder. The keys are saved as plain text, so never share that folder.
- The proxy listens only on `127.0.0.1`. Other devices on your network cannot reach it, but any program on your computer can use it while the VPN is on.
- While the VPN is on, the extension requests `https://api.ipify.org` through the tunnel every 30 seconds to check that it works.
- WebRTC is restricted in windows that use the VPN so that it does not reveal your real IP.

## Troubleshooting

**The extension says the native host was not found.** Run `install.bat` and restart the browser.

**The tunnel connects but no traffic gets through.** Check that the same WireGuard file is not active on another device or in the WireGuard app. Two clients with the same key push each other offline, so create a separate peer for each device.

**The VPN stops working while a game is open.** Some anti-cheat systems interfere with VPN software. Close the game and try again.

**The log shows only handshake lines.** This is normal. wireproxy does not log every data packet.

## Uninstalling

Run `uninstall.bat`, then remove the extension from the browser.

## License

WireproxyVPN is released under the [MIT License][license]. wireproxy is a separate project under the ISC License and is not included in this repository.

This project is not affiliated with WireGuard or wireproxy.

[wireproxy]: https://github.com/windtf/wireproxy
[releases]: https://github.com/windtf/wireproxy/releases
[license]: LICENSE
