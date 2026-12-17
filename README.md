# Canopy for VS Code and Cursor

Canopy is an editor UI for the Canopy harness. Use it to review project specs, queue work and inspect graph runs. Contributors can develop the extension host and React views here.

## Quick Start

1. Use VS Code (`^1.85.0`) or a compatible Cursor version. Start the separately provided Canopy daemon where the extension host can reach it on loopback port `7755`.
2. Once published, search Extensions for `lobo1111.canopy-ext` and choose **Install**. VS Code uses the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=lobo1111.canopy-ext). Cursor, VSCodium and Windsurf use [Open VSX](https://open-vsx.org/extension/lobo1111/canopy-ext). If the listing is unavailable, install a supplied package via **Extensions → … → Install from VSIX…**. To **develop from source**, open the repository in VS Code with Node.js and npm available, run `npm install` and `npm run build`, then press **F5** with **Run Extension** selected.
3. In the installed editor or Extension Development Host, open **Canopy → Projects** in the Activity Bar. Select a project or run **Canopy: Add Project** with a directory such as `/path/to/project`, then select it.
4. Check **Queue** on the **Dashboard**. An empty queue is normal for a new project. Expand a **Backlog** spec if available and follow an execution link to **Graph**.

## Guides

- [Documentation index](doc/README.md) · [Purpose and architecture](doc/architecture.md) · [Installation and development](doc/development.md)
- [Projects, Dashboard and Queue](doc/projects.md) · [Graph and conversations](doc/graph.md) · [Knowledge](doc/knowledge.md)
- [General and Project Chat](doc/chat.md) · [Output and MCP tools](doc/tools.md) · [Configuration](doc/configuration.md)
- [Maintainer notes](doc/maintainers.md)
