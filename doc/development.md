# Installation and development

For a packaged build, choose **Install from VSIX…** in the Extensions menu, select the supplied file and reload if prompted. In remote workspaces check that the extension runs on the host with daemon access. Follow the [Quick Start](../README.md) to open a project.

## Run from a clone

Use Node.js and npm with workspace support. From the repository root run

```sh
npm install
npm run build
```

Open that root in VS Code. Select **Run Extension** and press **F5**. The launch configuration starts the **watch** task for both bundles. Use the new Extension Development Host window for testing. Reload that window after changing host code.

## Scripts

Run each with `npm run`.

| Script | Effect |
| --- | --- |
| `build:ext`, `build:webview` | Bundle the host with esbuild or the React UI with Vite |
| `watch:ext`, `watch:webview`, `watch` | Rebuild the host, UI or both on changes |
| `typecheck` | Check TypeScript in both workspaces, including unit tests |
| `lint` | Run ESLint |
| `test:unit` | Run Vitest |
| `test:integration` | Run the VS Code test runner |

## Create a local VSIX

Save any needed smoke profiles and reports first. `npm run package` uses Bash to run `scripts/package-prep.sh`, which removes root `attempt-tabs-*/`, `.playwright-mcp/`, `playwright-report/` and `test-results/`. It then runs `vsce package --no-dependencies`. The `vscode:prepublish` hook builds both bundles once. VSCE rewrites relative README links using the GitHub repository. To choose a filename, use `npm run package -- --out canopy-ext-feature.vsix`. See the [maintainer notes](maintainers.md) for dual publication and optional local delivery.
