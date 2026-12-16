# CourseworkAgent

**An IDE for coursework.** I'm building a desktop app where I can open an assignment, work on the files and check what I've done against the marking criteria, all in one place.

[Download the Windows preview](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.1) · [What's working](featurelist.md) · [How it works](DESIGN.md) · [Roadmap](ROADMAP.md)

![An audio coursework brief open in the centre and local AI chat with links to both sources on the right](docs/images/local-chat.png)

*I asked a local model what I needed to submit and when. Clicking the filename took me straight back to the highlighted passage. This is the Windows app running against a sample brief.*

## Why I'm building this

Say I've got a machine learning assignment. I need the brief, a dataset, somewhere to run the model and a way to explain the results. Next week I might have to put together a presentation for a completely different module. Why would both projects start with the same questionnaire?

I want to drop in the files and let the app work out what it can from them. If the brief gives me a topic, we can get straight to the plan. If I get to choose, show me a few ideas, tell me why they fit and let me pick one or add my own.

And if the app tells me something is required, I want to click the reference and see the exact sentence highlighted in the original document.

## Try the latest code

1. [Build the desktop app](DESKTOP.md) and choose **New project**. Start with your coursework files or enter the details manually.
2. Select **Upload coursework files** and choose your brief or rubric. Check the suggested title, university, module and deadline before you create the project. The files appear in **Sources**.
3. Open **AI Chat**. Start Magnitude or Ollama with a local model and click **Connect**. Try the suggested question or write your own. You choose when to send it.
4. Click a filename under a reply to see the passage sent to the model. Keep your own thoughts in **Notes**. They stay out of the model request.

I tested this with Qwen3.5 2B running locally through Magnitude. The source build needs a separate model runtime for AI chat. The app still works for reading and writing with no model installed.

## Workspace features

- Create a project, add your university and module, set a deadline and come back to it from Home.
- Keep separate note threads for different parts of the project. Switch between them without losing your place in the editor.
- Drag the dividers, hide a panel or change the theme, accent colour and text size.
- Move a document, note thread or whole project to Trash. Restore it or confirm permanent deletion.

### Preview status

I tested autosave by creating two projects with a document called *Observations* in each. I typed the last word, closed the app straight away and reopened it. Both documents had the right text, the draft was still there and the panels opened at the widths I'd left them.

**Preview 1** saves university and module details with the project. The panel labelled Chats holds local notes. Source import and AI Chat are available when you build from main. The old ZIP creates a data folder at the root of drive D. Grading is still on the roadmap.

## Try the Windows preview

[Download the ZIP](https://github.com/RDS-Rath/CourseworkAgent/releases/download/v0.1.0-preview.1/CourseworkAgent-Windows-x64.zip), extract it on D: and open **CourseworkAgent.exe**. You need 64-bit Windows, WebView2 and a writable D: drive. The preview is unsigned, so Windows may show a publisher warning. The [release page](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.1) includes a checksum.

Choose **New project**, enter a title and click **+** beside **Work**. The gear beside the project name opens settings. Use the palette to change the appearance and the bin to open Trash.

### Build the latest version on D:

You'll need Node.js, Rust with the MSVC toolchain, Microsoft C++ Build Tools, the Windows SDK and WebView2. The [desktop guide](DESKTOP.md) covers the build.

```powershell
# Run from your development folder on drive D
git clone https://github.com/RDS-Rath/CourseworkAgent.git
Set-Location CourseworkAgent/frontend
npm ci
npm run tauri dev
```

## Where's my work?

Click the logo to go Home. You'll find the database path at the bottom. The app waits for pending edits when you close the window.

The whole workspace can hold up to 32 MiB. SQLite keeps one previous save on the same drive. That can help if a save is unreadable, but it can't help if the drive fails. Permanent deletion clears that recovery copy.

## How I'm building it

The desktop app uses **React and TypeScript** for the workspace and **Tauri 2 with Rust** for the Windows app. I'm keeping storage and file access in the native layer so the editor can work offline.

| What I'm working towards | How I'll check it |
| --- | --- |
| Project search and retrieval (RAG) | Can a citation open the right passage when two files contain the same sentence? |
| Agents that plan, build and review | Can the reviewer spot a missed criterion and point to the evidence? |
| Bring your own CLI agents and MCP tools | Can I approve one file for a tool and keep everything else private? |
| Optional remote compute | If a training job is running on a cluster, can I reconnect without starting it twice? |

The [architecture](DESIGN.md) explains how the pieces fit. The [feature list](featurelist.md) links to the work I've tested. The [earlier browser prototype](https://github.com/RDS-Rath/CourseworkAgent/tree/079d50ec2f98678a13118a5087791642f736f304) is available separately.

## Can I use this?

You can download, build and try CourseworkAgent for personal, non-commercial evaluation. Please share the link to this repo if you want to show it to someone. Ask me before redistributing the app or using it in a product.

Copyright © 2026 Rishidevrath Shetty. All rights reserved. See the [personal preview licence](LICENSE). Third-party components keep their own licences.
