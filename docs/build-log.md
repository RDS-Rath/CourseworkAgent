# Pantheon build log

## Windows Preview 3

Built from the integrated desktop sources with 91 frontend tests and 63 native tests passing. Installed Preview 3 into a fresh D: folder and ran the studio demo using only files shipped by the installer, without connecting a model. The installed executable matched the release binary. Its acceptance checks cover the missing drawing (25/100), wrong shell width (80/100), complete pair (100/100), automatic local regrading and original file hashes after export. Earlier entries below describe their own builds. [Installer, checksum and release notes](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.3)

## Milestone 5 provider preview

Build tested: [64e21fa](https://github.com/RDS-Rath/CourseworkAgent/commit/64e21faf8b9041d7be4c6ceb71d5ebe214f28fc0). The Windows release build and frontend build passed. All 29 native tests passed. The local MCP isolation checks passed with synthetic sources.

The preview adds provider settings, session-only API keys, a chat model picker, project source export and citation opening. Both hosted APIs returned the expected unauthorized response for invalid test keys.

Still to verify:

- Receive a successful model response from each hosted provider with an authorized test key.
- Start the official tunnel client with a runtime key and confirm readiness.
- Search the synthetic project from ChatGPT, read the passage and open its citation in the desktop app.

The installer linked from the README is Preview 2. This branch does not publish a replacement installer.
