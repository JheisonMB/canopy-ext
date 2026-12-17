import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildSync } from "esbuild";
import { expect, it } from "vitest";

const chromium = spawnSync("chromium", ["--version"]).status === 0;

it.skipIf(!chromium)("keeps the same live transcript across Graph tab switches", () => {
  const dir = mkdtempSync(resolve("attempt-tabs-"));
  try {
    buildSync({
      stdin: { resolveDir: resolve("webview-ui/src"), loader: "tsx", contents: `
        import { createRoot } from "react-dom/client";
        import { flushSync } from "react-dom";
        import { AttemptDetails } from "./components/workspace/AttemptDetails";
        import "./styles/vscode.css";

        const requests = [];
        window.acquireVsCodeApi = () => ({ postMessage: m => requests.push(m) });
        const root = createRoot(document.querySelector("main"));
        function render(id, status) {
          flushSync(() => root.render(<AttemptDetails key={id} attempt={{id, node_id:"n", status, output:0}}
            data={{events:[]}} projectHash="p" graphId="g" generation="1" retry={() => {}} />));
        }
        function check(ok, label) {
          if (!ok) throw Error(label);
        }
        const transcript = () => document.querySelector('[aria-label="CLI conversation"]');
        function selected(name) {
          const panels = [...document.querySelectorAll('[role=tabpanel]')].filter(p => p.offsetHeight);
          const tabs = document.querySelectorAll('[aria-selected=true]');
          check(panels.length === 1 && tabs.length === 1 && tabs[0].textContent === name &&
            tabs[0].getAttribute("aria-controls") === panels[0].id &&
            panels[0].getAttribute("aria-labelledby") === tabs[0].id, "expected " + name);
          return tabs[0];
        }
        function arrow(tab, key) {
          flushSync(() => tab.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles:true})));
        }
        function page(seq) {
          flushSync(() => window.dispatchEvent(new MessageEvent("message", {data:{
            ...requests.at(-1), type:"conversationPage", page:{epoch:"e", first:1, last:seq,
              state:"Live · redacted", rows:[{seq, role:"Prompt", text:"turn" + seq}]}
          }})));
        }
        render("a", "pending");
        selected("Input");
        page(1);
        setTimeout(() => {
          const original = transcript();
          arrow(selected("Conversation"), "ArrowRight");
          check(selected("Output") === document.activeElement, "keyboard focus");
          arrow(selected("Output"), "ArrowRight");
          selected("Input");
          check(requests.length === 1, "poll restarted");
          render("a", "pass");
          selected("Input");
          setTimeout(() => {
            check(requests.at(-1).afterSeq === 1, "missing hidden poll");
            page(2);
            setTimeout(() => {
              arrow(selected("Input"), "ArrowLeft");
              arrow(selected("Output"), "ArrowLeft");
              selected("Conversation");
              check(original === transcript() && original.textContent.includes("turn2"), "lost transcript");
              render("b", "pass");
              selected("Output");
              document.body.dataset.result = "passed";
            }, 50);
          }, 550);
        }, 50);
      ` },
      bundle: true, jsx: "automatic", alias: { "@shared": resolve("shared") },
      outfile: resolve(dir, "test.js"),
    });
    const file = resolve(dir, "index.html");
    writeFileSync(file, `<link rel="stylesheet" href="test.css"><main></main>
      <script>window.onerror = msg => document.body.dataset.result = msg</script><script src="test.js"></script>`);
    const run = spawnSync("chromium", ["--headless", "--disable-gpu", "--no-first-run", "--no-sandbox",
      "--user-data-dir=" + resolve(dir, "profile"), "--virtual-time-budget=2000", "--dump-dom",
      pathToFileURL(file).href], { encoding: "utf8", timeout: 20000 });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.match(/data-result="([^"]*)"/)?.[1], run.stdout.slice(0, 500)).toBe("passed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
