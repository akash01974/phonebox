<p align="center">
  <img src="agent/PhoneBox.Agent/phonebox.ico" width="80" alt="PhoneBox">
</p>

<h1 align="center">PhoneBox</h1>

<p align="center">
  <strong>Turn an old Android phone into a desk panel for your computer.</strong><br>
  PC telemetry, AI coding sessions, music, media controls and touch shortcuts over USB or Wi-Fi.
</p>

<p align="center">
  <a href="https://github.com/akash01974/phonebox/releases/latest"><strong>Download</strong></a>
  · <a href="https://github.com/akash01974/phonebox"><strong>Repository</strong></a>
  · <a href="#quick-start"><strong>Quick start</strong></a>
  · <a href="docs/GUIDE.md"><strong>User guide</strong></a>
  · <a href="docs/SETUP.md"><strong>Installation</strong></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%20%C2%B7%20Linux%20%C2%B7%20macOS-512bd4" alt="Windows, Linux and macOS">
  <img src="https://img.shields.io/badge/Android-5%2B-3ddc84" alt="Android 5+">
  <img src="https://img.shields.io/badge/.NET-10-512bd4" alt=".NET 10">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

## 0.10.8 showcase

| Phone panel | Spicy Lyrics |
|---|---|
| <img src="docs/screenshots/phonebox-0.10.8-panel.png" alt="Neo-brutalist PhoneBox panel"> | <img src="docs/screenshots/phonebox-0.10.8-lyrics.png" alt="Spicy Lyrics with word highlighting"> |
| **Desktop settings** | **Website** |
| <img src="docs/screenshots/phonebox-0.10.8-settings.png" alt="PhoneBox desktop settings"> | <img src="docs/screenshots/phonebox-0.10.8-website.png" alt="PhoneBox website"> |

Version 0.10.8 introduces a cream-and-ink neo-brutalist interface across the phone panel, desktop settings and website. The music experience includes album artwork, synchronized line and word highlighting, plain-LRC timing synthesis and animated song changes.

## Overview

PhoneBox combines a full-screen Android app with a desktop agent for Windows, Linux and macOS. The browser-based layout editor lets you build a personal dashboard from widgets, templates and multiple pages, then show live computer data on one or several phones.

No PhoneBox account, cloud service or root access is required.

## Features

### Computer monitoring

- CPU, GPU, memory, disks, network and process information
- Charts, ping, GPU details and process controls
- System volume, microphone state and media playback
- Battery and device monitoring

### AI coding sessions

- Claude Code, Codex, OpenCode, Cursor and other local coding sessions
- Session status, models, timing and token details
- GitHub reviews and CI status
- Claude, Codex, Grok and other quota providers
- Permission prompts and questions that can be answered from the phone

### Touch controls

- App and URL shortcuts
- Keyboard combinations, macros and executable tasks
- Media, OBS and system controls
- Application audio, microphone routing and push-to-talk
- Custom HTML widgets and HTTP actions

### Everyday dashboard

- Now Playing and internet radio
- Weather, world clocks and calendars
- Prayer times, timers and pomodoro
- Notes, checklists and notifications
- Slack, MQTT and Home Assistant integrations

### Panels and appearance

- 12 × 6 grid with portrait and landscape layouts
- 30 templates and Smart Stack groups
- Global and per-page appearance controls
- Custom fonts, borders, corners, surfaces, spacing and shadows
- OLED burn-in protection and configurable night mode

## Quick start

You need an Android 5+ phone and a supported desktop platform.

### 1. Install the desktop agent

**Windows 10/11** — open normal PowerShell and run:

```powershell
irm https://raw.githubusercontent.com/ersinkoc/phonebox/main/setup.ps1 | iex
```

**Linux or macOS** — open a terminal and run:

```sh
curl -fsSL https://raw.githubusercontent.com/ersinkoc/phonebox/main/setup.sh | bash
```

The setup scripts install or update the desktop agent, offer optional dependencies and can install the Android app over USB. Run setup as your own user, not with `sudo`.

Read the scripts before running them:

- [Windows setup](setup.ps1)
- [Linux and macOS setup](setup.sh)
- [Detailed installation guide](docs/SETUP.md)

> Windows release agents are currently unsigned. SmartScreen or antivirus software may show a warning. The signing process and known installation warnings are documented in [the installation guide](docs/SETUP.md) and [code signing policy](#code-signing-policy).

### 2. Connect the phone

| USB | Wi-Fi |
|---|---|
| Enable **Developer options → USB debugging**, connect a data cable and approve the phone prompt. | Install the APK from the [latest release](https://github.com/akash01974/phonebox/releases/latest), enable Wi-Fi in desktop settings and pair with the QR code. |
| Best for installation, updates and automatic USB fallback. | No adb or developer options are required after the APK is installed. |

The Android APK is distributed from this repository's releases, not an app store.

### 3. Customize the panel

Open <http://127.0.0.1:8765>, choose a template or start from a blank page, drag widgets into place and click **Save**. Use **Live preview** to inspect unsaved changes with live data.

Swipe between pages or use the phone's volume keys and page navigation controls.

## Example layouts

| Home | AI sessions |
|---|---|
| <img src="docs/screenshots/home.png" alt="Clock, weather, media and PC metrics"> | <img src="docs/screenshots/work.png" alt="Coding sessions and GitHub activity"> |
| **System** | **Layout editor** |
| <img src="docs/screenshots/system.png" alt="CPU, GPU, memory and network charts"> | <img src="docs/screenshots/settings-editor.png" alt="Visual page and widget editor"> |

See [the template and widget gallery](docs/GUIDE.md#pages--templates) and [the appearance guide](docs/APPEARANCE.md).

## Platform support

| | Windows | Linux | macOS |
|---|---|---|---|
| CPU, memory, disks and network | ✓ | ✓ | ✓ |
| Process controls | ✓ | ✓ | ✓ |
| GPU data | Windows counters, NVIDIA and LibreHardwareMonitor | NVIDIA, AMD and Intel clock | Apple silicon and supported Intel GPUs |
| Media | System media sessions | `playerctl` | `nowplaying-cli` and app fallbacks |
| Volume | Native | `wpctl` / `pactl` | System output |
| Desktop interface | Tray + browser | Browser | Menu bar + browser |

Available data depends on the operating system, hardware, installed tools and permissions. Platform-specific requirements are listed in [SETUP.md](docs/SETUP.md).

## Documentation

| Guide | Purpose |
|---|---|
| [Installation and connections](docs/SETUP.md) | USB, Wi-Fi, Tailscale, updates, uninstall and troubleshooting |
| [User guide](docs/GUIDE.md) | Widgets, templates, AI integrations, prompts, webhooks and rules |
| [Appearance](docs/APPEARANCE.md) | Fonts, surfaces, borders, spacing and presets |
| [Control Deck](docs/CONTROL-DECK.md) | Audio, media, OBS, shortcuts and platform dependencies |
| [Discord](docs/DISCORD.md) | Discord application setup and controls |
| [Slack](docs/SLACK.md) | Slack widget setup and privacy |
| [Home Assistant](docs/HOME-ASSISTANT.md) | Displaying dashboards and controls |
| [MQTT](docs/MQTT.md) | Broker connection and subscriptions |
| [Development](docs/DEVELOPMENT.md) | Architecture, local preview, builds and tests |
| [Contributing](CONTRIBUTING.md) | Contribution and review guidelines |
| [Changelog](CHANGELOG.md) | Release history |

Additional integration guides cover Steam, GitHub Copilot CLI and QNAP NAS.

## Security and privacy

- The desktop settings server listens locally on `127.0.0.1:8765`.
- USB communication uses the app's loopback tunnel and pinned TLS.
- Optional Wi-Fi communication uses pinned HTTPS on port `8766`.
- Pairing credentials stay between the paired phone and desktop agent.
- The agent keeps commands and integration credentials on the computer.
- PhoneBox has no PhoneBox accounts or built-in telemetry.

Optional integrations contact third-party services for weather, quotas, GitHub data and other requested features. The [privacy policy](PRIVACY.md) lists outbound connections and controls.

## Development

### Requirements

- .NET 10 SDK
- JDK 17
- Android SDK Platform 35
- Python 3 for the local demo
- Node.js 22 for browser tests

### Preview

```sh
python tools/demo-server.py
```

Open <http://127.0.0.1:8790/panel/> or <http://127.0.0.1:8790/settings/>.

### Test

```sh
dotnet test agent/PhoneBox.Agent.Tests
```

```sh
cd tools/ui-tests
npm ci
npx playwright install chromium
npx playwright test
```

### Build

```sh
./scripts/build.sh
```

On Windows, use:

```powershell
.\scripts\build.ps1
```

See [DEVELOPMENT.md](docs/DEVELOPMENT.md) for architecture, targets, local demo data and build commands.

## Community add-ons

Community add-ons are maintained by their authors. Review each add-on before installing it because third-party software can make network requests or access the local settings API.

- [PhoneBox Games Tab](https://github.com/lucasaz/phonebox-games-tab)
- [PhoneBox for GNOME](https://github.com/Gabrielmororo180/phonebox-gnome)
- [Phonebox Keyboard Addon](https://github.com/Ultraalmir/Keyboard-Addon-for-PhoneBox)
- [PhoneBox Spellbox](https://github.com/OtosanX/phonebox-spellbox)
- [DeskPane](https://github.com/tomarai85/deskpane)

## Code signing policy

Windows agents are unsigned pending a release certificate from SignPath Foundation. SmartScreen or antivirus software may warn until a signed release is available.

Android release APKs use the project's signing key. Build provenance and checksums are included with release assets where supported.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before changing the project. Follow the existing architecture, test affected behavior and do not expose credentials or private data.

## License

Released under the [MIT License](LICENSE).
