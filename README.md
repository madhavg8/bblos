# 🤖 AI Chat - Bring Your Own Model

A Chromium browser extension that lets you chat with AI models directly from your browser. Bring your own model — OpenAI, Ollama, or any OpenAI-compatible endpoint.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue)
![React 18](https://img.shields.io/badge/React-18-61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6)
![Vite 5](https://img.shields.io/badge/Vite-5-646cff)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-3-06b6d4)

---

## ✨ Features

- **Bring Your Own Model** — Connect to OpenAI, Ollama, or any OpenAI-compatible API
- **Real-time Streaming** — See responses token-by-token as they're generated
- **Conversation History** — Chat history persists across sessions via `chrome.storage`
- **Multiple Models** — Configure multiple model endpoints and switch between them
- **Privacy First** — API keys stored locally in your browser, never sent anywhere except your chosen API endpoint
---

## 🛠️ Tech Stack

| Technology | Version | Purpose |
|---|---|---|
| **React** | 18.x | UI framework |
| **TypeScript** | 5.x | Type-safe development |
| **Vite** | 5.x | Build tool & dev server |
| **CRXJS** | 2.0.0-beta.25 | Vite plugin for Chrome Extension builds |
| **Tailwind CSS** | 3.x | Utility-first styling |
| **Chrome Extension Manifest V3** | — | Extension platform |

---

## 📋 Prerequisites

| Requirement | Minimum Version |
|---|---|
| **Node.js** | ≥ 18.0.0 |
| **npm** | ≥ 8.0.0 |
| **Chromium Browser** | Any recent version (Chrome, Edge, Brave, etc.) |

> ⚠️ **Node.js 12–17 will NOT work.** Use `node -v` to check your version. If you have an older version, install [nvm](https://github.com/nvm-sh/nvm) and run `nvm install 20`.

---

## 🚀 Quick Start

### 1. Clone & Install

```bash
git clone <repo-url>
cd extension-temp
npm install
```

### 2. Build for Production

```bash
npm run build
```

This runs TypeScript type-checking (`tsc`) followed by the Vite production build. The output goes to the `dist/` directory.

### 3. Load the Extension in Chrome

1. Open Chrome and navigate to `chrome://extensions`
2. Enable **Developer mode** (toggle in the top-right corner)
3. Click **Load unpacked**
4. Select the `dist/` directory from this project
5. The 🤖 AI Chat icon will appear in your browser toolbar

### 4. Development Mode (Hot Reload)

```bash
npm run dev
```

This starts the Vite dev server with HMR. Changes to React components will hot-reload in the extension popup.

> **Note:** After running `npm run dev`, you still need to load the extension from the `dist/` directory in `chrome://extensions`. CRXJS will handle live reloading when source files change.


---

## 🏗️ Architecture

```
┌──────────────┐     chrome.runtime.sendMessage     ┌──────────────────┐
│              │  ─────────────────────────────────▶  │                  │
│   Popup UI   │                                     │  Service Worker  │
│   (React)    │  ◀─────────────────────────────────  │  (Background)    │
│              │     streaming chunks + status         │                  │
└──────────────┘                                     └────────┬─────────┘
                                                              │
                                                              │ fetch (streaming)
                                                              │
                                                     ┌────────▼─────────┐
                                                     │   AI API Endpoint │
                                                     │  (OpenAI/Ollama/  │
                                                     │    Custom)        │
                                                     └──────────────────┘
```

**Communication flow:**
1. User types a message in the popup
2. Popup sends `SEND_CHAT` message to the service worker via `chrome.runtime.sendMessage`
3. Service worker routes the request to the correct API adapter (OpenAI or Ollama)
4. API adapter streams response chunks back
5. Service worker forwards chunks to the popup via `chrome.runtime.sendMessage`
6. Popup renders streaming text in real-time with Markdown support

**Why use a service worker?**
- Avoids CORS issues (especially for Ollama on localhost)
- Keeps API keys secure (not exposed in the popup's web context)
- Service worker can persist state across popup open/close cycles
- MV3 requires service workers instead of background pages

---

## 🔧 Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Vite dev server with HMR |
| `npm run build` | Type-check + production build to `dist/` |
| `npm run preview` | Preview the production build locally |

---

## 🐛 Troubleshooting

| Issue | Cause | Fix |
|---|---|---|
| **Ollama 403 error** | Ollama blocks `chrome-extension://` origins | Set `OLLAMA_ORIGINS="*"` env var and restart Ollama |
| **Node engine warnings** | Node.js version too old | Install Node 18+ via [nvm](https://github.com/nvm-sh/nvm): `nvm install 20` |
| **TypeScript build errors** | Missing `node_modules` | Run `npm install` |
| **Extension not loading** | Wrong directory selected | Select the `dist/` folder, not the project root |
| **No model configured** | First time using extension | Click ⚙️ Settings → Add a model |
| **Changes not reflecting** | Old build cached | Remove and re-load the extension from `chrome://extensions` |

---
