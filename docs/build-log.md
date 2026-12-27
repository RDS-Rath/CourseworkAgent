# Pantheon build log

## Milestone 5 provider preview

Build tested: [64e21fa](https://github.com/RDS-Rath/CourseworkAgent/commit/64e21faf8b9041d7be4c6ceb71d5ebe214f28fc0). The Windows release build and frontend build passed. All 29 native tests passed. The local MCP isolation checks passed with synthetic sources.

The preview adds provider settings, session-only API keys, a chat model picker, project source export and citation opening. Both hosted APIs returned the expected unauthorized response for invalid test keys.

Still to verify:

- Receive a successful model response from each hosted provider with an authorized test key.
- Start the official tunnel client with a runtime key and confirm readiness.
- Search the synthetic project from ChatGPT, read the passage and open its citation in the desktop app.

The installer linked from the README is Preview 2. This branch does not publish a replacement installer.
