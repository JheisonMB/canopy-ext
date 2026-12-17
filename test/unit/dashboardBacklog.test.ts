import type { ProjectOverviewSnapshot } from "../../shared/protocol";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildSync } from "esbuild";
import { expect, it } from "vitest";

const chromium = spawnSync("chromium", ["--version"]).status === 0;

const snapshot: ProjectOverviewSnapshot = {
  projectHash: "p", name: "Test", path: "/test", status: "active", daemonLabel: "ok", updatedAt: 1,
  specs: [{ id: "z", name: "Zulu", status: "failed" }, { id: "a", name: "Alpha", status: "pending" },
    { id: "c", name: "Done", status: "completed" }],
  members: ["First", "Last"].map(name => ({ id: name, name, status: "pending" })),
  queues: [{ id: "11111111-1111-4111-8111-111111111111", name: "" }],
  counts: { total: 3, done: 1, failed: 1, active: 0, queued: 0, skipped: 0 },
  graphs: [{ id: "g", name: "Build", status: "idle", blocked: false, queueId: "11111111-1111-4111-8111-111111111111" }], activity: [], signals: [], specsByScope: [],
};

it.skipIf(!chromium)("preserves Dashboard sort, disclosure focus and queue move guards across refreshes", () => {
  const dir = mkdtempSync(resolve("dashboard-"));
  try {
    buildSync({
      stdin: { resolveDir: resolve("webview-ui/src"), loader: "tsx", contents: `
        import { createRoot } from "react-dom/client";
        import { flushSync } from "react-dom";
        import { PanelView } from "./components/PanelView";
        import "./styles/vscode.css";

        const root = createRoot(document.querySelector("main"));
        const moves = [];
        const snapshot = ${JSON.stringify(snapshot)};
        const graph = { ...snapshot.graphs[0], busy: false };
        const detail = { ...snapshot.specs[1], description:"", sections:[], notes:[],
          projectGraphs:[graph, { ...graph, id:"alternate", name:"Other" }] };
        function render(specs = snapshot.specs) {
          const overview = { ...snapshot, specs };
          flushSync(() => root.render(<PanelView specDetail={detail} overview={overview} onChangeQueue={m => moves.push(m)} />));
        }
        const find = selector => document.querySelector(selector);
        function check(ok, label) {
          if (!ok) { document.body.dataset.result = label; throw Error(label); }
        }
        function click(button) {
          button.focus();
          flushSync(() => button.click());
          check(document.activeElement === button, "lost focus on " + button.outerHTML);
        }
        render();
        const add = find('[aria-label="Add Zulu to queue"]');
        click(add);
        click(add);
        check(window.posts.length === 1 && window.posts[0].type === "queueSpec" &&
          !find("[role=region]") && add.textContent === "Queueing…", "row add");
        flushSync(() => window.dispatchEvent(new MessageEvent("message", { data: {
          type:"specActionResult", action:"queue", specId:"z", projectHash:"p", ok:true, message:"Queued"
        }})));
        check(document.activeElement === add && add.textContent === "Queued", "add focus");
        click(find('[aria-label="Expand Zulu"]'));
        click(find('[aria-label="Sort by Name"]'));
        check(find("tbody tr").dataset.spec === "a" && find("[aria-expanded=true]").closest("tr")
          .nextElementSibling.querySelector("[role=region]"), "disclosure moved");
        find(".backlog-detail button").focus();
        flushSync(() => find(".backlog-detail button").click());
        check(document.activeElement.matches("[aria-expanded=true]"), "retry focus");
        render(snapshot.specs.map(s => s.id === "z" ? {...s, status:"completed"} : s));
        check(!find("[role=region]") && !document.body.textContent.includes("Spec unavailable"), "completed selection");
        check(document.activeElement === find(".backlog-tab h2"), "completion focus");
        setTimeout(() => {
          render();
          check(!find("[role=region]"), "selection restored after completion");
          click(find("#workspace-backlog"));
          check(find('[aria-sort=ascending]') && document.querySelectorAll(".backlog-disclosure").length === 3 && find("input[type=search]"), "sort or filters");
          click(find("#workspace-dashboard"));
          click(find('[aria-label="Expand Zulu"]'));
          render(snapshot.specs.slice(1));
          setTimeout(() => {
            check(document.activeElement === find(".backlog-tab h2") &&
              document.body.textContent.includes("Spec unavailable: z"), "missing row focus");
            const strip = find(".queue-strip");
            const drag = type => new DragEvent(type, { bubbles:true, dataTransfer:new DataTransfer(), clientX:9999 });
            find("[data-position]").dispatchEvent(drag("dragstart"));
            render();
            strip.dispatchEvent(drag("drop"));
            check(!moves.length, "accepted stale drag");
            click(find('[aria-label="Move First Right"]'));
            check(moves.length === 1 && moves[0].action === "move" && moves[0].beforeSpecId === null &&
              moves[0].expected.join() === "First,Last", "pending move");
            find("[data-position]").dispatchEvent(drag("dragstart"));
            strip.dispatchEvent(drag("drop"));
            check(moves.length === 2 && moves[1].action === "move" && moves[1].specId === "First" &&
              moves[1].beforeSpecId === null, "pending drag");
            click(find('[aria-label="Expand Alpha"]'));
            const select = find(".backlog-detail select");
            select.value = "alternate";
            flushSync(() => select.dispatchEvent(new Event("change", { bubbles:true })));
            const rowAdd = find('.backlog-add[aria-label="Add Alpha to queue"]');
            const readerAdd = find(".backlog-detail button.secondary");
            click(rowAdd);
            check(window.posts.at(-1).graphId === "g" && readerAdd.disabled &&
              find('[aria-label="Run now Alpha"]').disabled, "default graph and shared pending");
            flushSync(() => window.dispatchEvent(new MessageEvent("message", { data: {
              type:"specActionResult", action:"queue", specId:"a", projectHash:"p", ok:false, message:"Refused"
            }})));
            check(document.activeElement === rowAdd && !readerAdd.disabled &&
              find('.backlog-name [role="alert"]').textContent === "Refused" &&
              !find('.backlog-detail [role="alert"]'), "row error routing");
            flushSync(() => readerAdd.click());
            check(window.posts.at(-1).graphId === "alternate" && rowAdd.ariaDisabled === "true",
              "reader graph and shared pending");
            document.body.dataset.result = "passed";
          }, 50);
        }, 50);
      ` },
      bundle: true, jsx: "automatic", alias: { "@shared": resolve("shared") },
      outfile: resolve(dir, "test.js"),
    });
    const file = resolve(dir, "index.html");
    writeFileSync(file, `<link rel="stylesheet" href="test.css"><main></main>
      <script>window.posts = []; window.acquireVsCodeApi = () => ({postMessage: m => window.posts.push(m)}); window.onerror = msg => document.body.dataset.result ||= msg</script><script src="test.js"></script>`);
    const run = spawnSync("chromium", ["--headless", "--disable-gpu", "--no-first-run", "--no-sandbox",
      "--user-data-dir=" + resolve(dir, "profile"), "--virtual-time-budget=2000", "--dump-dom",
      pathToFileURL(file).href], { encoding: "utf8", timeout: 20000 });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.match(/data-result="([^"]*)"/)?.[1], run.stdout.slice(0, 500)).toBe("passed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
