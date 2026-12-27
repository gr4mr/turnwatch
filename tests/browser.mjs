import assert from "node:assert/strict";
import { preview } from "vite";
import { chromium } from "playwright-core";
import { createServer } from "node:http";

// Two isolated browser profiles, each with a background frame and a popover.
// Use the real bundled SDK. Simulate only its parent window message protocol.
const base = (process.env.TURNWATCH_BASE_PATH || "").trim().replace(/\/+$/, "") + "/";
const site = await preview({ base, preview: { host: "127.0.0.1", port: 4329, strictPort: true } });
const url = "http://127.0.0.1:4329";
const parent = createServer((_, res) => {
  res.setHeader("Content-Type","text/html");
  res.end('<!doctype html><body style="margin:0"></body>');
});
await new Promise(resolve => parent.listen(0,"127.0.0.1",resolve));
let browser;
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome", headless: true });
  const reply = await fetch(url + base + "manifest.json", { headers: { Origin: "https://www.owlbear.rodeo" } });
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get("access-control-allow-origin"), "https://www.owlbear.rodeo");
  const manifest = await reply.json();
  for (const resource of [manifest.action.popover,manifest.background_url,manifest.action.icon,manifest.icon]) {
    assert.ok(resource.startsWith(base), "Unexpected manifest path " + resource);
    assert.equal((await fetch(url + resource)).status,200);
  }
  const pages = {};
  const characters = ["Knight","Scout","Reinforcement","Secret"].map((name,i) => ({
    id:"token-"+i, name, type:"IMAGE",layer:"CHARACTER",visible:i!==3,text:{plainText:""},
  }));
  const clients = { GM:"connection-gm", PLAYER:"connection-p" };
  const emit = (p,id,data) => p.evaluate(([id,data]) => {
    for (const frame of document.querySelectorAll("iframe"))
      frame.contentWindow.postMessage({id,data},"*");
  }, [id,data]);
  const all = async (id,data) => Promise.all(Object.values(pages).map(page=>emit(page,id,data)));
  const errors = [];
  let metadata = {};
  const history = [];
  const menus = {};
  const playerChange = { role:"PLAYER",connectionId:clients.PLAYER };
  async function handle(role, {id,data}) {
    if (process.env.DEBUG_TEST) console.log(role, id);
    switch (id) {
      case "OBR_PLAYER_GET_ROLE": return {role};
      case "OBR_PLAYER_GET_CONNECTION_ID": return {connectionId:clients[role]};
      case "OBR_THEME_GET_THEME": return {theme:{mode:"DARK"}};
      case "OBR_PLAYER_GET_SELECTION": return {selection:[]};
      case "OBR_PARTY_GET_PLAYERS": return {players:Object.entries(clients)
        .filter(([r])=>r!==role).map(([role,connectionId])=>({role,connectionId}))};
      case "OBR_SCENE_IS_READY": return {ready:true};
      case "OBR_SCENE_GET_METADATA": return {metadata};
      case "OBR_SCENE_ITEMS_GET_ALL_ITEMS": return {items:characters};
      case "OBR_SCENE_SET_METADATA":
        assert.equal(role,"GM");
        metadata = {...metadata,...data.update};
        history.push(structuredClone(metadata));
        await all("OBR_SCENE_METADATA_EVENT_CHANGE",{metadata});
        return {};
      case "OBR_BROADCAST_SEND_MESSAGE":
        assert.equal(data.options.destination,"REMOTE");
        await emit(pages[role==="GM"?"PLAYER":"GM"],"OBR_BROADCAST_MESSAGE_"+data.channel,{
          data:data.data,connectionId:clients[role],
        });
        return {};
      case "OBR_CONTEXT_MENU_CREATE": (menus[role] ??= []).push(data); return {};
      case "OBR_ACTION_OPEN": return {};
      case "OBR_NOTIFICATION_SHOW": errors.push(data.message); return {id:"n"};
      default: if (!id.endsWith("SUBSCRIBE")) errors.push("Unknown SDK message " + id);
    }
  }

  async function join(role) {
    const p = await browser.newPage({viewport:{width:520,height:610}});
    p.setDefaultTimeout(4500);
    if (process.env.DEBUG_TEST) {
      p.on("console", m=>console.log(m.text()));
      p.on("pageerror", console.error);
      p.on("requestfailed", r=>console.log(r.url(), r.failure()));
    }
    p.on("pageerror", e => errors.push(e.message));
    pages[role]=p;
    const origin = "http://127.0.0.1:" + parent.address().port;
    await p.exposeFunction("request", (packet)=>handle(role,packet));
    await p.goto(origin + "/room");
    await p.evaluate(({role,url,manifest})=>{
      const target = url;
      window.addEventListener("message",async event=>{
        if (event.origin!==target) return;
        const {id,nonce}=event.data;
        const data = await window.request(event.data);
        if (nonce) event.source.postMessage({id:id+"_RESPONSE"+nonce,data},target);
      });
      window.addFrame = name=>{
        const el=document.createElement("iframe");
        el.name=el.id=name;
        el.width=460; el.height=534;
        el.hidden=name==="bg";
        el.style.border="0";
        el.onload=()=>el.contentWindow.postMessage({id:"OBR_READY",data:{userId:role,ref:name}},target);
        const file=name==="bg"?manifest.background_url:manifest.action.popover;
        el.src=url+file+"?obrref="+encodeURIComponent(btoa(location.origin+" demo-room"));
        document.body.append(el);
      };
      window.addFrame("bg");
      window.addFrame("panel");
    },{role,url,manifest});
    const frame = p.frameLocator("#panel");
    await frame.locator("#add").waitFor().catch(async e=>{console.log(await frame.locator("body").innerText(),errors);throw e;});
    return frame;
  }
  const gm = await join("GM");
  const pl = await join("PLAYER");
  for (const menu of menus.GM) {
    assert.ok(menu.icons[0].icon.startsWith(url + base));
    assert.equal((await fetch(menu.icons[0].icon)).status,200);
  }
  assert.ok(menus.GM.find(m=>m.id.endsWith("/stage")).icons[0].filter.roles.includes("GM"));
  const menu = async (role,action,idx) => emit(pages[role],"OBR_CONTEXT_MENU_EVENT_CLICK",{
    id: menus[role].find(m=>m.id.endsWith("/"+action)).id,
    context:{items:idx.map(i=>characters[i])},
  });
  const row = (frame,n) => frame.locator('[data-id="token-' + n + '"]');
  async function change(frame,n,field,value) {
    const input=row(frame,n).locator('[data-field="'+field+'"]');
    await input.fill(String(value));
    await input.press("Enter");
  }
  await menu("PLAYER","toggle",[0,1]);
  await row(gm,0).waitFor();
  await row(pl,1).waitFor();
  await menu("GM","stage",[2]);
  await menu("GM","toggle",[3]);
  await row(gm,3).waitFor();
  await row(gm,2).getByText("Unstage").waitFor();
  assert.equal(await pl.locator(".combatant").count(),2);
  assert.equal(await pl.locator('[data-field="hp"],[data-field="max"]').count(),0);
  await change(gm,0,"max",119);
  await row(pl,0).getByText("Healthy").waitFor();
  await change(gm,0,"hp",41);
  await row(pl,0).getByText("Bloodied").waitFor();
  await change(pl,0,"init",12);
  await change(pl,1,"init",17);
  await change(pl,0,"ac",18);
  await gm.locator('#live .combatant:first-child[data-id="token-1"]').waitFor();
  await row(gm,0).locator('input.ac[value="18"]').waitFor();
  await change(gm,2,"init",23);
  await change(gm,2,"max",87);
  await menu("PLAYER","toggle",[2]);
  await row(gm,2).locator('[data-field="max"][value="87"]').waitFor();
  assert.equal(await row(pl,2).count(),0);
  for (const snapshot of history) {
    assert.doesNotMatch(JSON.stringify(snapshot),/"hp"|"max"|:119[,}]|token-2|token-3|staged|Secret|Knight|Scout|Reinforcement/);
  }
  await row(gm,2).getByText("Unstage").click();
  await pl.locator('#live .combatant:first-child[data-id="token-2"]').waitFor();
  await gm.locator("#next").click();
  await pl.locator(".active").getByText("Reinforcement").waitFor();
  characters[2].visible=false;
  await all("OBR_SCENE_ITEMS_EVENT_CHANGE",{items:characters});
  await row(pl,2).waitFor({state:"detached"});
  await row(gm,2).getByText("Hidden").waitFor();
  characters[2].visible=true;
  await all("OBR_SCENE_ITEMS_EVENT_CHANGE",{items:characters});
  await row(pl,2).waitFor();
  await pages.GM.evaluate(()=>document.querySelector("#panel").remove());
  await row(pl,0).locator(".remove").click();
  await row(pl,0).waitFor({state:"detached"});
  await emit(pages.PLAYER,"OBR_PLAYER_EVENT_CHANGE",{player:{...playerChange,selection:["token-0"]}});
  await pl.locator("#add").click();
  assert.equal(await pl.locator("#picker").getByText("Secret").count(),0);
  assert.ok(await pl.locator("#choices input").isChecked());
  await pl.locator(".confirm.primary").click();
  await row(pl,0).getByText("Bloodied").waitFor();
  await pages.GM.evaluate(()=>window.addFrame("panel"));
  await row(gm,0).locator('[data-field="hp"][value="41"]').waitFor();
  await all("OBR_SCENE_EVENT_READY_CHANGE",{ready:false});
  await gm.getByText("Open a scene",{exact:false}).waitFor();
  await all("OBR_SCENE_EVENT_READY_CHANGE",{ready:true});
  await row(gm,0).locator('[data-field="hp"][value="41"]').waitFor();
  await row(pl,0).getByText("Bloodied").waitFor();
  await emit(pages.GM,"OBR_THEME_EVENT_CHANGE",{theme:{mode:"LIGHT"}});
  await gm.locator('html[data-mode="LIGHT"]').waitFor();
  for (const width of [460,390,320]) {
    await pages.GM.locator("#panel").evaluate((el,width)=>{el.width=width;},width);
    assert.ok(await gm.locator(".combatant,header,footer,.headings").evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth)));
  }
  const demo = await browser.newPage();
  await demo.goto(url + base);
  await demo.getByRole("button",{name:"Player",exact:true}).click();
  assert.equal(await demo.locator(".combatant").count(),4);
  assert.equal(await demo.locator(".hp").count(),0);
  await demo.getByRole("button",{name:"GM",exact:true}).click();
  await demo.getByText("Unstage").click();
  assert.equal(await demo.locator("#live .combatant").count(),6);
  assert.deepEqual(errors,[]);
  console.log("Passed: manifest/CORS, SDK simulation, GM/player sync, privacy, visibility, selection, closed panel, reload, themes, small widths and standalone preview.");
} finally {
  await browser?.close();
  parent.close();
  await site.close();
}
