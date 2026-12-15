# CourseworkAgent

A local Windows desktop app built with Tauri 2 and a Vite + React 19 + TypeScript frontend.

## Status: stage D1.3

What works now:

- A Home screen with the CourseworkAgent top bar and a **New project** action.
- A create form: project title (required), institution and module (optional), Cancel.
- Creating a project opens its workspace chat-focused: a project explorer on the left and
  the chat filling the rest.
- **New document** creates an editable scratch document that opens in a centre editor
  pane, with the chat docked in a compact panel on the right.
- Both vertical dividers resize by drag or keyboard, and the explorer and the chat panel
  hide independently.
- Created projects appear under **Recent projects** on Home and can be reopened with their
  chats, notes, unsent drafts, documents and open document intact.

What does not exist yet:

- Persistence. Projects, chats, notes and documents live in memory and are lost when the
  app closes. Documents cannot be saved, exported or deleted.
- AI replies or any model connection. The chat only records the notes you type.
- Sources. The group is listed but nothing can be added.
- Text formatting in documents (plain text only) and appearance or theme settings.
- Accounts or network access.

## User guide

- **Home**: click the logo or the CourseworkAgent wordmark at any time. Open a project
  from **Recent projects**, or use **New project**.
- **Project explorer**: the left panel lists every project as a folder. Click another
  project to switch to it; click the open project to collapse or expand it. Each project
  has **Chats**, **Sources** and **Work** groups that collapse independently. Sources is
  empty at this stage. The panel button at the left of the top bar hides or shows the
  explorer.
- **Chats**: each project starts with one chat. The **+** beside **Chats** adds another;
  click a chat in the explorer to switch to it (this is the only place chats are switched).
  A chat is named after the first line of its first note and is called "New chat" until then.
- **Writing notes**: type in the box at the bottom of the chat. **Enter** or the up-arrow
  button adds the note to the thread; **Shift+Enter** starts a new line. Nothing replies
  and nothing leaves the app.
- **Documents**: the **+** beside **Work**, or **New document** in an empty chat, creates
  "Untitled document" and opens it in the centre pane. Rename it in the toolbar name field
  or by editing the large title on the page; type the text beneath. The bar under the page
  shows a live word count and the session-only status. Documents are listed under **Work**;
  click one to open it. The toolbar's **X** closes the document and returns to the
  chat-focused view; the document stays listed with its content. Each project keeps its own
  documents and remembers which one was open, including after going Home.
- **Chat panel**: while a document is open the current chat sits in a panel on the right.
  Hide it with the icon in its heading and show or hide it with the panel button at the
  right of the top bar. Picking a chat in the explorer shows the panel again. The toolbar's
  focus button hides the explorer and the chat panel together, and restores both.
- **Resizing**: drag either divider, or focus it with Tab and use **Left**/**Right**
  (**Shift** for larger steps, **Home**/**End** for the limits); double-click resets it.
  The explorer starts at 220 px (180 to 360 px) and the chat panel at 31% of the width
  (at least 264 px). Widths are limited so the centre pane keeps at least 300 px, are
  re-limited when the window is resized, and are remembered until the app closes.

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
