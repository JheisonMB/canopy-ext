import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
const production = process.argv.includes("--production");

/** @type {import('esbuild').BuildOptions} */
const options = {
  entryPoints: ["src/extension.ts"],
  bundle: true,
  outfile: "dist/extension.js",
  external: ["vscode"],
  format: "cjs",
  platform: "node",
  target: "node18",
  sourcemap: !production,
  minify: production,
  logLevel: "info",
  alias: {
    "@shared": "./shared",
  },
};

async function main() {
  if (watch) {
    console.log("[watch] build started");
    const ctx = await esbuild.context({
      ...options,
      plugins: [
        {
          name: "watch-status",
          setup(build) {
            build.onEnd((result) => {
              if (result.errors.length > 0) {
                console.error("[watch] build failed");
              } else {
                console.log("[watch] build finished");
              }
            });
          },
        },
      ],
    });
    await ctx.watch();
  } else {
    await esbuild.build(options);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
