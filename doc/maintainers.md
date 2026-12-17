# Maintainer notes

The Marketplace publisher is `lobo1111`. The extension ID is `lobo1111.canopy-ext`. Commands and settings keep the `canopy.*` prefix. Builds under another publisher may have separate editor storage, including chat history.

## Optional WSL and Windows delivery

Ordinary [development](development.md) needs no delivery graph. The Feature-to-VSIX workflow in `graphs/feature-to-vsix.json` expects `canopy-ext-feature.vsix` and runs `scripts/install-vsix.sh` from WSL.

The script force-installs the artifact, potentially replacing existing builds. It looks for Windows `cmd.exe` on PATH or in Windows System32 on the mounted drive and invokes the Windows Cursor and VS Code CLIs. If it cannot find `cmd.exe`, it tries the WSL editor CLIs. It also targets the WSL VS Code and Cursor servers. Cursor Server is optional.

The graph checks for `lobo1111.canopy-ext-*` in the Remote–WSL VS Code server extensions directory. A successful desktop install alone cannot satisfy that check.
