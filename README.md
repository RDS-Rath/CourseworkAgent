# CourseworkAgent

CourseworkAgent is a desktop workspace for turning assignment instructions into a project you can inspect, edit and review. The first target is Windows. Files stay local by default. You choose whether an external provider or remote computer gets access.

**Project status** — The [Windows preview](https://github.com/RDS-Rath/CourseworkAgent/pull/24) has session-only projects, local conversation threads and editable documents. Closing the app clears them. See the [build guide](https://github.com/RDS-Rath/CourseworkAgent/blob/da7420b8f9d314941f4d6a5c3917e2d7e31f9ec0/README.md) to run it. This branch contains the plan. The [browser prototype](https://github.com/RDS-Rath/CourseworkAgent/tree/079d50ec2f98678a13118a5087791642f736f304) is separate.

## What the desktop app will do

1. Start from **Home → New project**. Add the instructions and any supporting material. Supply the university or module if it helps.
2. Read the assistant’s interpretation and correct any misunderstanding. If a choice matters, answer one question at a time. A fixed lab task can go straight to a test plan. A design assignment might need a choice between layouts.
3. Open a file in the centre while keeping the conversation on the right. Switch chats from the project tree. Follow citations to the original document.
4. Review suggested changes and actual test results. Inspect any remaining gaps against the rubric, then choose what to export and submit.

## Try the earlier browser prototype

From a fresh checkout of this repository, use Node 24 and npm 11 in PowerShell. These commands leave the current checkout in place and create a separate folder for the prototype.

```powershell
git fetch origin feature/ide-chat
git worktree add --detach ../CourseworkAgent-browser 079d50ec2f98678a13118a5087791642f736f304
Set-Location ../CourseworkAgent-browser
npm ci --prefix frontend
$env:VITE_DEMO = "true"
npm run dev --prefix frontend
```

Open the loopback URL printed by Vite. Use synthetic files. This checks the browser interface. It does not start a desktop process or require AWS. See the [prototype guide](https://github.com/RDS-Rath/CourseworkAgent/blob/079d50ec2f98678a13118a5087791642f736f304/README.md) for its separate backend and provider setup.

## Project guide

- [Roadmap](ROADMAP.md) lists delivery order and acceptance checks.
- [Feature list](featurelist.md) tracks what has been demonstrated and what remains.
- [Architecture](DESIGN.md) explains local storage, agent permissions and optional cloud work.
- [Contributor instructions](AGENTS.md) cover environments, testing, handoffs and publishing.

Use synthetic projects for development. Keep credentials, private coursework and local databases out of version control. Cloud deployment requires separate authorization. The out-of-pocket AWS budget is **£0**.
