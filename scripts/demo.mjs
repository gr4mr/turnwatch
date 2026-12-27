import { build } from "vite";
import { readFile, writeFile } from "node:fs/promises";

// A single file for offline previews. It loads only sample data and never joins a room.
const result = await build({
  configFile:false, mode:"offline", publicDir:false,
  resolve:{alias:{"@owlbear-rodeo/sdk": "virtual:demo-sdk"}},
  plugins:[{
    name:"offline-sample",
    resolveId(id){ if(id==="virtual:demo-sdk") return id; },
    load(id){ if(id==="virtual:demo-sdk") return "export default {isAvailable:false}"; },
  }],
  build:{
    write:false, cssCodeSplit:false, modulePreload:false,
    rolldownOptions:{ input:"src/panel.ts", output:{format:"esm",codeSplitting:false} },
  },
});
const files = (Array.isArray(result) ? result[0] : result).output;
const js = files.find(f=>f.type==="chunk").code;
const css = files.find(f=>f.fileName.endsWith(".css")).source;
if (files.length!==2 || js.includes("</script")) throw new Error("Check preview dependencies");
const html = (await readFile("index.html","utf8"))
  .replace('<link rel="icon" type="image/svg+xml" href="./turnwatch.svg" />', () => "<style>"+css+"</style>")
  .replace('<script type="module" src="/src/panel.ts"></script>', () => '<script type="module">'+js+"</script>")
  .replace("Connecting to Owlbear Rodeo…","Loading the preview…")
  .replace("Turnwatch · Initiative","Turnwatch · Offline preview");
await writeFile("Turnwatch-preview.html", html);
