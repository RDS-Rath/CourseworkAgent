# CourseworkAgent

A local Windows desktop app built with Tauri 2 and a Vite + React 19 + TypeScript frontend.

## Status: stage D1.2

What works now:

- A Home screen with the CourseworkAgent top bar and a **New project** action.
- A create form: project title (required), institution and module (optional), Cancel.
- Creating a project opens its workspace: a project explorer on the left and a chat on the right.
- Created projects appear under **Recent projects** on Home and can be reopened with their
  chats, notes and unsent drafts intact.

What does not exist yet:

- Persistence. Projects, chats and notes live in memory and are lost when the app closes.
- AI replies or any model connection. The chat only records the notes you type.
- Sources, Work documents, the editor pane and resizable panels (planned for D1.3).
- Accounts or network access.

## User guide

- **Home**: click the logo or the CourseworkAgent wordmark at any time. Open a project
  from **Recent projects**, or use **New project**.
- **Project explorer**: the left panel lists every project as a folder. Click another
  project to switch to it; click the open project to collapse or expand it. Each project
  has **Chats**, **Sources** and **Work** groups that collapse independently. Sources and
  Work are empty at this stage. The panel button in the top bar hides or shows the explorer.
- **Chats**: each project starts with one chat. The **+** beside **Chats** adds another;
  click a chat to switch to it. A chat is named after the first line of its first note and
  is called "New chat" until then.
- **Writing notes**: type in the box at the bottom of the chat. **Enter** or the up-arrow
  button adds the note to the thread; **Shift+Enter** starts a new line. Nothing replies
  and nothing leaves the app.

## Layout

- `frontend/` - Vite + React frontend (`src/`), built to `frontend/dist`.
- `frontend/src-tauri/` - Tauri 2 Rust shell. `build.rs` generates `icons/icon.ico`
  at build time, so no binary icon is committed.

## Prerequisites

- Node.js 20.19+ and npm
- Rust (stable, 1.77.2+) with the MSVC toolchain and Visual Studio C++ Build Tools
- Microsoft Edge WebView2 Runtime (preinstalled on Windows 10/11)

## Build

From `frontend/`:

```powershell
npm install
npm run build
```

Then from `frontend/src-tauri/`:

```powershell
cargo build --features custom-protocol
```

The `custom-protocol` feature embeds `frontend/dist` into the executable, including for
debug builds, so the app runs without a dev server or network access. The binary is
`frontend/src-tauri/target/debug/CourseworkAgent.exe`. Add `--release` for a build without
a console window.

Building without `custom-protocol` in debug produces a binary that expects the dev server.

## Develop

From `frontend/`:

```powershell
npm run tauri dev
```

This starts Vite on `http://127.0.0.1:1420` (loopback only) and opens the app window
against it with hot reload.

Installer bundling is disabled (`bundle.active` is `false`) at this stage.
