import { createServer } from "node:http";
import { context } from "esbuild";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const bundle = await context({
  absWorkingDir: root, entryPoints: ["tests/ui/fixture.tsx"], bundle: true, write: false,
  platform: "browser", format: "iife", jsx: "automatic", sourcemap: "inline",
  define: { "process.env.NODE_ENV": '"development"', global: "globalThis" },
  alias: { "react-native": "react-native-web" },
  plugins: [{ name: "paseo-test-boundary", setup(build) {
    build.onResolve({ filter: /^@getpaseo\/plugin\/client$/ }, () => ({ path: `${root}tests/ui/sdk.tsx` }));
    build.onResolve({ filter: /^@getpaseo\/plugin\/client\/ui$/ }, () => ({ path: `${root}tests/ui/sdk-ui.tsx` }));
  } }],
});
const server = createServer(async (request, response) => {
  if (request.url === "/fixture.js") {
    try {
      const result = await bundle.rebuild();
      response.setHeader("Content-Type", "text/javascript; charset=utf-8");
      response.end(result.outputFiles[0].text);
    } catch (error) { response.writeHead(500); response.end(String(error)); }
  } else {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end('<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body,#root{margin:0;height:100%;overflow:hidden}#root{display:flex;flex-direction:column}body{font-family:system-ui,sans-serif}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>');
  }
});
server.listen(Number(process.env.UI_PORT ?? 4179), "127.0.0.1");
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { server.close(); void bundle.dispose().then(() => process.exit(0)); });
