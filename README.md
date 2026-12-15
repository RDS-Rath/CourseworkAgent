# CourseworkAgent

A local Windows desktop app built with Tauri 2 and a Vite + React 19 + TypeScript frontend.

## Status: stage D1.1

What works now:

- A Home screen with the CourseworkAgent top bar and a **New project** action.
- A create form: project title (required), institution and module (optional), Cancel.
- Creating a project opens an empty project screen with **Back to Home**.
- Created projects appear under **Recent projects** on Home and can be reopened.

What does not exist yet:

- Persistence. Projects live in memory and are lost when the app closes.
- The project workspace (planned for D1.2), any AI features, accounts, or network access.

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
