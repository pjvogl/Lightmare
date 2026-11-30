import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";

const types = {
  html:"text/html; charset=utf-8", js:"text/javascript; charset=utf-8",
  mjs:"text/javascript; charset=utf-8", css:"text/css; charset=utf-8", json:"application/json"
};
const files = await readdir("dist",{withFileTypes:true});
const assets = Object.fromEntries(await Promise.all(files.filter(file => file.isFile()).map(async ({name}) => [
  "/" + name,{body:await readFile("dist/" + name,"utf8"),type:types[name.split(".").at(-1)] || "text/plain"}
])));
const worker = await readFile("scripts/alpaca-site-worker.mjs","utf8");
await mkdir("dist/server",{recursive:true});
const ledger = await readFile("scripts/paper-d1-ledger.mjs","utf8");
const api = await readFile("scripts/paper-ledger-api.mjs","utf8");
await writeFile("dist/server/index.js",ledger + "\n" + api + "\n" + worker + "\nconst assets = " + JSON.stringify(assets) +
  ";\nexport default { fetch(request, env) { return handle(request,assets,env); } };\n");
