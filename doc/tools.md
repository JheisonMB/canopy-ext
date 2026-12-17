# Output and agent tools

Open **View → Output** and select **Canopy** to inspect extension logs, connection errors and chat bridge diagnostics. For a graph step's result and progress, select the attempt's [Output tab](graph.md).

## What chat can do

Try asking “Which projects are registered? Only list their names.” Tool selection depends on the agent. Review the intended scope before requesting changes to settings, projects or chat history.

The extension exposes an allow-list in `src/tools/actionRegistry.ts`.

| Task | Tools |
| --- | --- |
| Inspect projects | `canopy_refresh`, `canopy_list_projects`, `canopy_project_summary` |
| Change registration | `canopy_add_project`, `canopy_remove_project` |
| Manage chats | `canopy_list_chats`, `canopy_create_chat`, `canopy_select_chat`, `canopy_stop_chat`, `canopy_close_other_chats`, `canopy_delete_chat` |
| Navigate | `canopy_open_item`, `canopy_reveal_item`, `canopy_show_output`, `canopy_open_context_chat`, `canopy_focus_general_chat` |
| Inspect or change settings | `canopy_list_settings`, `canopy_get_setting`, `canopy_set_setting`, `canopy_open_settings` |
| Open files | `vscode_open_file` |

For supported CLI turns the extension starts a local MCP bridge with temporary credentials and revokes access after the turn. If bridge setup fails, the provider may receive tool descriptions alone. Verify actions in the editor. The [daemon MCP connection](architecture.md) handles project operations independently.
