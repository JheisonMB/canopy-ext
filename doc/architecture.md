# Purpose and architecture

The Canopy daemon owns project registration, specs, queues and graph execution. This repository provides the editor commands, Activity Bar views, project panel, chat integration and local history.

## Follow a project update

1. `src/extension.ts` activates the extension. In `src/services`, `projectService.ts` polls the daemon through `canopyClient.ts` over MCP (Model Context Protocol).
2. A Projects tree item (`src/views/tree/canopyTreeItem.ts`) invokes a command in `src/commands/registerCommands.ts`. The panel manager in `src/views/webview/webviewPanelManager.ts` opens the editor view.
3. The React app in `webview-ui/src/App.tsx` renders `components/PanelView.tsx`. Messages defined in `shared/protocol.ts` connect it to the host. A tab sends `requestTabData`. The host uses the project overview and workspace services to return data such as `projectOverview`.
4. Queue edits travel back as `changeQueue`. Check `queueResult` for the outcome.

The optional [chat tool bridge](tools.md) lets a provider call editor actions. Project polling works independently of chat.

If Projects cannot connect, check that the daemon runs on the extension host's loopback interface. In Remote–WSL, check from WSL. Verify [the port](configuration.md), reload after changing it, inspect **Output → Canopy** and refresh Projects.

## Follow a chat turn

The chat view sends `sendChat` to the host. The chat webview provider passes the request to the chat service, which uses the AI provider router to select a CLI. The view receives streamed text through `chatChunk` and scoped history through `chatHistory`. See [Chat](chat.md) for the context sent with each request.
