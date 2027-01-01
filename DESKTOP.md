# Pantheon on Windows

## Start a project

The app opens on Home. Drop files onto the upload button or into an open project. To keep read access to a directory, choose **Link a local folder** at the bottom of New project. Use **Browse linked folder** to open subfolders and import files on demand. The installer includes the Community art studio example.

Install [Windows Preview 3](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.3) on D: and open **CourseworkAgent.exe**. Start the offline grading demo using **Examples/Start here.txt**. See the [complete studio walkthrough](examples/studio-review/complete).

1. Open **New project**. Choose **Upload coursework files** to start with your brief, instructions or rubric. Review the suggested details. Review the suggested date and submission time against the source. Missing years and conflicting dates need confirmation. You can also choose **Enter details manually**. University and module are optional. They give the local model context when you send a question. Entering a name does not sign you in or fetch a syllabus.
2. For more files, choose **Add sources** on the project page or use **+** under **Sources**. Select PDF, DOCX, XLSX, CSV, TSV, HTML, Markdown or text files. The app stores extracted text, PDF page labels and Excel sheet names and cell references. Document inputs support up to 16 MiB with a 1 MiB extracted text limit. PDF pages with little or no text are read offline with Windows OCR, using an installed recognizer language, for up to 50 pages per file. Check OCR text against the original. Word headers, footnotes, embedded images and spreadsheet formatting are outside the reader’s current coverage.
3. Open the filename in **Sources**. HTML keeps headings, lists and tables. Scripts, external resources and embedded media are stripped from the view. Text and Markdown open as text. Ctrl+F searches the open file.
4. Choose **AI Chat**. Start a trusted local model service, select Magnitude or Ollama and click **Connect**. Choose an available model. With a brief attached, the suggested question fills the composer. Edit it or write your own and press **Send**.
5. Click a filename under a reply to open the passage sent with the question. The yellow highlight clears after three seconds. These links show what the model received. Check the answer against the original instructions.
6. Use **Notes** for private thoughts and **Work** for editable documents. Drag the dividers or focus them and use the arrow keys. The logo takes you Home. Use the gear for project settings, the palette for appearance and the bin for Trash.

## Review and approve a plan

Open Brief review in AI Chat to inspect findings and follow a passage back to its source. Expand Needs checking for missing information or possible conflicts. Connect a local model. Use Draft a work plan for a fixed assignment or Explore topic options for an open brief. Pick a suggestion or enter your own topic. Ask for changes and choose Approve plan to keep an editable copy under Work.

## What a model sees

Connect checks the local service for models. Send and Retry pass the project title, university, module, recent chat and up to four keyword-ranked passages to that service. The app uses Magnitude on 127.0.0.1 port 10100 or Ollama on port 11434. It does not install a model or start a service. Use a local runtime you trust with your work.

The search considers the full readable text of each imported file. Context is limited to 2,400 characters from sources and up to 12 recent messages. A broad question about the brief also considers each file's opening. A reply can miss details or make mistakes. No grades are issued.

## Saving and recovery

Home shows the database path. Closing the app waits for pending edits. The desktop build saves a version 3 workspace snapshot in SQLite. It reads version 1 notes and version 2 sources. Keep a backup before upgrading. An older app cannot open a newer snapshot.

- For a fresh setup, run the executable from a folder on D: and keep its adjacent `.local` directory with it. A plain `.courseworkagent-root` file in a parent folder selects that folder's `.local` instead. With no marker, an existing Preview 1 database on D: takes priority.
- The workspace limit is 32 MiB. One prior save can help recover an unreadable snapshot. It shares the same drive. If another window saved first, keep your unsaved text and reopen the latest version.
- Restore projects, note threads and working documents from Trash. Permanent deletion also clears the recovery copy. Removing an imported source is permanent for that copy. It leaves the original file and existing chat replies intact.
- Model selection lives in the local WebView profile. Notes and working documents aren't included in chat requests. The workspace database isn't encrypted by this app. Remembered API keys are.

## Prerequisites

- Node.js 20.19+ and npm
- Rust (stable, 1.77.2+) with the MSVC toolchain and Visual Studio C++ Build Tools
- Microsoft Edge WebView2 Runtime (preinstalled on Windows 10/11)

## Build

From `frontend/`:

```powershell
npm ci
npm run build
```

Then from `frontend/src-tauri/`:

```powershell
cargo build --locked --features custom-protocol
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

The release uses NSIS with `packaging/windows.nsi`. Pass APP, OUTPUT, NODEDIR and TUNNELDIR defines to makensis. Use the release-built x64 executable, Node for Windows with its LICENSE and the Windows amd64 tunnel-client v0.0.23 distribution including its notices.

### Connect the desktop preview to ChatGPT

In a project, open the gear beside the chat model and select **Web connections**. Enter the OpenAI tunnel ID and its runtime key, then choose **Connect project to ChatGPT**. Only readable sources from this project are shared. The client gets its key through its process environment. The key field clears after startup. Choose **Save project tunnel ID** to remember the ID for this project before entering a key. A tunnel ID saved by an earlier build was shared by all projects, so enter and save it again in the project that should use it. **Open ChatGPT** uses the Windows default HTTPS browser. Disconnect before changing projects or refreshing the snapshot.

To set this up once, tick **Remember this key for this project and tunnel ID** before connecting. **Reconnect automatically when I open this project** is a separate opt-in. It shares the project's readable sources each time you open it and shows a notice. It never replaces another project's connection. **Disconnect** pauses it, including after a restart, until you connect that project again. **Forget saved tunnel key** removes the key and turns it off. Deleting a project permanently removes both.

### Chat with OpenAI or Claude

No tunnel is needed. Open the gear beside the chat model, stay on **Models and providers**, pick **OpenAI API**, enter an API key and choose **Save and connect**. Pick a model from the list. After a restart the app reconnects with the saved key and your chosen model. **Use for this session only** keeps the key in memory until the app closes. **Forget API key** removes it. Magnitude stays the default until you choose another provider. Claude API works the same way.

### Saved keys

Saved keys are encrypted with Windows DPAPI for your Windows account and stored in `credentials` beside the workspace database. Provider keys and tunnel keys are separate files. They only decrypt in the same workspace folder, so enter them again after moving it. Other software running under your Windows account could decrypt them.

Once the status reads **Tunnel ready**, open ChatGPT Plugins and add a custom MCP server using the same tunnel and the main channel. Try searching a distinctive phrase in the brief and ask ChatGPT to read the passage and return its citation. Paste that citation into **Open cited source** in Pantheon.

For a developer build, put the official Windows tunnel-client.exe and node.exe in a tunnel-tools folder beside the application executable. Preview 3 includes both tools and their notices. See the [OpenAI setup guide](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) for workspace access and key permissions.

### Run a local table audit

Import a CSV or TSV, open AI Chat, then expand **Local tools · Table audit**. Pantheon looks up Windows PowerShell and shows its version. Choose a dataset and select **Run table audit…** to inspect the executable and input before approval. The fixed script reads the imported text through standard input and returns a report. Results show record and line numbers for malformed data. Inputs are limited to 1 MiB and each audit can run for up to 45 seconds. Results are visible in the open panel for the session.

### Create a deliverable in Work

Open **AI Chat**, connect a model and expand **Generate deliverable**. Name the file and describe what the brief requires. Review the proposed contents and select **Accept into Work**. To revise it, generate another preview using the same filename. Pantheon shows the changes and checks whether the original has been edited since generation.

**Version history** in the Work editor lets you save the current text or restore an earlier version. Restoring also keeps the text you replaced. **Download file** exports the accepted file under the workspace on D: and shows the full path. Every export gets its own folder so the exact filename can be reused.

Word reports support headings and paragraphs. For PowerPoint, each top-level Markdown heading starts a slide. Code and notebook files can be inspected in Work. Generating one does not execute it. Drafts waiting for approval are session-only; accepted files and their version histories are saved.
