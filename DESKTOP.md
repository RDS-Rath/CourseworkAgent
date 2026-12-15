# CourseworkAgent

A local Windows desktop app built with Tauri 2 and a Vite + React 19 + TypeScript frontend.

## Status: stage D2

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
- An **Appearance** dialog, opened from the palette button in the top bar on every screen:
  System, Light or Dark theme, an accent colour (presets or any custom colour), a reading
  text size, and a reset for pane widths.
- **Project settings**: edit a project's title, institution, module and optional deadline,
  see what it contains, and move it to Trash.
- **Trash**: projects, chats and documents can be moved to Trash, restored intact, or
  deleted permanently after a confirmation.
- Automatic saving to a local SQLite workspace file. Everything, including projects,
  chats, notes, unsent drafts, documents, project settings, Trash, the open project and
  panes, pane widths and appearance, is restored on the next start. The storage path is
  shown at the bottom of Home.

What does not exist yet:

- Export. Documents cannot be exported.
- Renaming chats (a chat is named after its first note).
- AI replies or any model connection. The chat only records the notes you type.
- Sources. The group is listed but nothing can be added.
- Text formatting in documents (plain text only).
- Accounts or network access.

## User guide

- **Home**: click the logo or the CourseworkAgent wordmark at any time. Open a project
  from **Recent projects**, or use **New project**. A project with a deadline shows it as
  "Due" followed by the date.
- **Saving**: the status is "Saving...", "Saved to D:" (the drive of the storage path)
  or "Not saved". Saves are debounced (about a quarter second, at most 1.5 s under
  continuous typing) and written one at a time. On a failure a bar shows the reason with
  **Retry save**, and work stays in the window. Closing waits for the last save; if it
  fails I can choose **Keep working**, **Retry save and close**, or **Close without
  saving** with a second confirmation. If the saved workspace cannot be read the app shows
  **Retry** and, when a backup exists, **Restore last valid backup** with confirmation,
  and writes nothing until I choose. A workspace changed by another window is never
  overwritten (stale revision). Permanently deleting from Trash also removes the previous
  backup copy. A browser dev session without Tauri is a temporary session with nothing
  stored.
- **Project settings**: open them with the gear beside the project name in the top bar
  (shown even when the explorer is hidden), the gear at the end of a project's row on Home,
  or the **...** project menu beside a project in the explorer. Edit the title (required),
  institution, module and deadline, then **Save changes**. **Cancel**, the **X** or
  **Escape** close the dialog without saving. The dialog also lists how many chats,
  documents and notes the project holds.
- **Moving to Trash**: hover or Tab to a chat or document in the explorer and use its bin
  button; it moves straight to Trash. If it was the project's last chat, a new empty chat
  takes its place (an only chat that is already empty cannot be moved). If the document was
  open, the workspace returns to the chat-focused view. To move a whole project, use
  **Move to Trash** at the bottom of Project settings, or **Move to Trash...** in the
  explorer's project menu, and confirm. The project leaves Home and the explorer together
  with its chats and documents; if it was open, the app returns to Home.
- **Trash**: the bin button at the right of the top bar is on every screen and shows how
  many items Trash holds. The dialog lists each item with its type, the project it belongs
  to and when it was deleted. **Restore** puts an item back exactly as it was, including
  notes, unsent drafts and document text. A chat or document whose project is also in Trash
  cannot be restored until the project is. **Delete** asks for confirmation, naming the
  item, and then removes it for good; deleting a project also deletes its chats and
  documents, including any already in Trash. **Escape** cancels a confirmation, or closes
  the dialog.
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
  shows a live word count and the save status. Documents are listed under **Work**;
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
  re-limited when the window is resized, and are saved with the workspace.
- **Appearance**: the palette button at the right of the top bar opens the dialog. Changes
  apply immediately as a live preview; there is nothing to confirm. Close it with **Done**,
  the **X**, **Escape** or a click outside the dialog.
  - **Theme**: **System** (the default) follows the Windows light or dark setting and
    switches with it; **Light** and **Dark** override it.
  - **Accent colour**: pick a preset swatch, use the **Custom** colour picker, or type a hex
    value such as `#0f7a72`. The default is purple `#6548d0`. Primary buttons are filled
    with the exact colour and their text switches between white and black to stay readable.
    Accent-coloured text, icons, focus outlines and the tinted selection are darkened (light
    theme) or lightened (dark theme) from the chosen colour until they reach a readable
    contrast, so very pale, very dark or grey choices still give a visible selection but
    may look less like the colour picked.
  - **Reading text size**: Small, Default, Large or Extra large. It scales chat notes and
    the document page (title and text) only; menus, the explorer and the note box keep
    their size.
  - **Reset pane widths** returns the explorer and chat panel to their default widths.
  - **Restore defaults** resets theme, accent colour and text size. It does not change
    pane widths.

## Layout

- `frontend/` - Vite + React frontend (`src/`), built to `frontend/dist`. Appearance lives
  in `AppState.appearance` (`src/state.ts`); `src/appearance.ts` derives the accent palette
  and applies it as CSS variables. `src/snapshot.ts` validates and serialises the versioned
  snapshot `{ version: 1, state: AppState }` (dates as ISO strings); `src/useWorkspace.ts`
  loads it, autosaves through `SaveQueue` in `src/storage.ts` and handles window close. No
  browser storage or WebView settings are used. Trashed items live in `AppState.trash` as
  `TrashItem` entries (`src/types.ts`) holding the
  original project, chat or document unchanged; `AppState.purgeSeq` increases by one on each
  permanent deletion and on nothing else. IDs come from `AppState.nextId` and are never
  reused, so they stay unique across live and trashed items.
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
