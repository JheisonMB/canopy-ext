# Configuration

Search Settings for `@ext:lobo1111.canopy-ext`. Keep personal prompts in User Settings. Reload the editor window after changing the daemon port or polling interval. The manifest declares a log level, but the extension does not currently apply it as a filter.

| Setting | Default | Meaning |
| --- | --- | --- |
| `canopy.logLevel` | `"info"` | Minimum log level written to the Canopy Output channel (debug, info, warn, error) |
| `canopy.daemonPort` | `7755` | Local Canopy daemon MCP HTTP port |
| `canopy.refreshIntervalMs` | `5000` | Projects polling interval in milliseconds (minimum 1000 ms) |
| `canopy.ai.enabled` | `true` | Enable AI responses in Canopy chats |
| `canopy.ai.provider` | `"auto"` | Preferred AI provider. Use auto to follow canopy.ai.fallbackOrder (auto, cursor, codex) |
| `canopy.ai.autoFallback` | `true` | Automatically try the next enabled provider when the preferred one is unavailable or fails |
| `canopy.ai.fallbackOrder` | `["cursor","codex"]` | Provider priority order used for auto mode and fallback |
| `canopy.ai.timeoutMs` | `120000` | Per-turn timeout in milliseconds for CLI AI providers (minimum 1000 ms) |
| `canopy.ai.cursor.enabled` | `true` | Enable the Cursor CLI AI provider |
| `canopy.ai.cursor.command` | `"agent"` | Executable used for the Cursor CLI provider (agent or cursor-agent) |
| `canopy.ai.cursor.model` | `""` | Optional Cursor model override (empty uses CLI default) |
| `canopy.ai.cursor.extraArgs` | `[]` | Extra arguments appended to the Cursor CLI invocation |
| `canopy.ai.codex.enabled` | `true` | Enable the Codex CLI AI provider |
| `canopy.ai.codex.command` | `"codex"` | Executable used for the Codex CLI provider |
| `canopy.ai.codex.model` | `""` | Optional Codex model override (empty uses CLI default) |
| `canopy.ai.codex.extraArgs` | `[]` | Extra arguments appended to the Codex CLI invocation |
| `canopy.chat.generalSkill.enabled` | `true` | Enable the general-chat project management skill |
| `canopy.chat.generalSkill.prompt` | `""` | Empty uses built-in instructions |
| `canopy.chat.generalSkill.includeProjectSnapshot` | `true` | Include a live Canopy project snapshot in general-chat prompts |
| `canopy.chat.generalSkill.includeSettingsSnapshot` | `true` | Include current Canopy extension settings in general-chat prompts |
| `canopy.chat.projectSkill.enabled` | `true` | Enable default instructions for project context chat |
| `canopy.chat.projectSkill.prompt` | `""` | Empty supplies no instructions |

Use `cursor` and `codex` in the fallback list. Commands must resolve on the extension host. Extra arguments are arrays of strings. See [Chat](chat.md) for skill scope and next-send behavior.
