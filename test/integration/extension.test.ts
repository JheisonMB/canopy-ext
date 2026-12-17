import * as assert from "assert";
import * as vscode from "vscode";

suite("Canopy extension", () => {
  test("activates and registers commands", async () => {
    const ext = vscode.extensions.getExtension("lobo1111.canopy-ext");
    assert.ok(ext, "extension should be present");
    await ext.activate();
    assert.strictEqual(ext.isActive, true);

    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes("canopy.refresh"));
    assert.ok(commands.includes("canopy.showOutput"));
    assert.ok(commands.includes("canopy.focusGeneralChat"));
    assert.ok(commands.includes("canopy.openContextChat"));
  });
});
