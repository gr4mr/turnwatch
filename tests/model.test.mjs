import test from "node:test";
import assert from "node:assert/strict";
import { apply, empty, health, ordered, playerView, reconcile, valid } from "../src/model.ts";
import { checkRequest, extractTokens, readPublic, Session } from "../src/session.ts";
import { readFileSync, existsSync } from "node:fs";

const tokens = ["a","b","c","hidden","extra"].map(id => ({
  id, name: "Token " + id, visible: id !== "hidden",
}));
const run = (state, action, ids, role = "GM") => apply(state, tokens, { action, ids }, role);
const set = (s, id, field, value, role = "GM") => apply(s, tokens, { action: "set", id, field, value }, role);
const base = run(empty(), "add", ["a","b","c"]);
const ids = s => ordered(s.rows).map(r => r.id);

test("manifest advertises existing entry points with supported dimensions", () => {
  const m = JSON.parse(readFileSync("public/manifest.json"));
  assert.equal(m.manifest_version, 1);
  assert.ok(m.name.length <= 45 && m.description.length <= 128);
  assert.ok(existsSync("." + m.background_url) && existsSync("." + m.action.popover));
  for (const path of [m.action.icon,m.icon]) assert.ok(existsSync("public" + path));
});

test("players can add, deduplicate, edit both public fields, remove and re-add", () => {
  let s = run(empty(), "add", ["a","b","a","hidden","missing"], "PLAYER");
  assert.deepEqual(ids(s), ["a","b"]);
  s = set(set(s, "b","init", 17, "PLAYER"), "b", "ac", 14,"PLAYER");
  assert.deepEqual(ids(s), ["b","a"]);
  assert.equal(s.rows[1].ac, 14);
  s = set(s, "b", "hp", 73);
  s = run(s, "remove", ["b"], "PLAYER");
  assert.deepEqual(ids(s), ["a"]);
  assert.equal(run(s,"add",["b"],"PLAYER").rows[1].hp, 73);
});

test("ties retain insertion order, unrolled below negative, 0 distinct from blank", () => {
  let s = set(set(base,"b","init",-2),"c","init",-2);
  assert.deepEqual(ids(s), ["b","c","a"]);
  s = set(s,"a","init",0);
  assert.deepEqual(ids(s), ["a","b","c"]);
  assert.deepEqual(ids(set(s,"a","init",null)), ["b","c","a"]);
});

test("health labels at boundaries including odd maximum", () => {
  const cases = [[100,"Healthy"], [76,"Healthy"], [75,"Injured"], [51,"Injured"], [50,"Bloodied"], [1,"Bloodied"], [0,"Dead"]];
  for (const [hp, label] of cases) assert.equal(health(hp,100),label);
  assert.equal(health(3,5),"Injured");
  assert.equal(health(4,5),"Healthy");
});

test("GM may initialize either HP field and change max without silently healing", () => {
  let s = set(base, "a", "max", 14);
  assert.equal(s.rows[0].hp, 14);
  s = set(set(s, "a", "hp", 9), "a", "max", 20);
  assert.equal(s.rows[0].hp, 9);
  assert.equal(s.rows[0].health, "Bloodied");
  assert.equal(set(s,"a","max",5).rows[0].hp, 5);
  assert.equal(set(base,"a","hp",0).rows[0].health, "Dead");
  assert.throws(() => set(s,"a","hp",21));
  for (const [field, value] of [["max",0],["max",null],["hp",-1],["ac",1.3],["init",Infinity],["ac","13"]])
    assert.equal(valid(field,value),false);
});

test("forged requests cannot edit HP, stage, advance, or change arbitrary properties", () => {
  for (const cmd of [
    {action:"set",field:"hp",id:"a",value:0,role:"GM"},
    {action:"set",field:"max",id:"b",value:10},
    {action:"set",field:"health",id:"a",value:"Dead"},
    {action:"set",field:"__proto__",id:"a",value:11},
    {action:"stage",ids:["b"]},{action:"unstage",ids:["b"]},
    {action:"next"}, {action:"reset"}, {action:"back"}, {action:"add",ids:[]}, null, {}
  ]) {
    assert.throws(() => apply(base,tokens,cmd,"PLAYER"));
    assert.equal(checkRequest({ nonce:"n",scene:"1",change:cmd },"1"),false);
  }
  assert.equal(checkRequest({ nonce:"n",scene:"old",change:{action:"add",ids:["a"]} },"new"),false);
});

test("staged tokens cannot leak, be edited, re-added or removed through player commands", () => {
  let s = run(base, "stage", ["b","extra"]);
  s = set(set(s,"b","max",81),"b","init",23);
  s = run(s,"add",["hidden"]);
  const before = structuredClone(s);
  s = set(s,"b","ac",4,"PLAYER");
  s = set(s,"hidden","init",13,"PLAYER");
  s = run(s,"add",["b","extra"],"PLAYER");
  s = run(s,"remove",["b","hidden","extra"],"PLAYER");
  assert.deepEqual(s,before);
  assert.deepEqual(ids(playerView(s,tokens)),["a","c"]);
  s = run(s, "unstage", ["b"]);
  assert.deepEqual(ids(playerView(s,tokens)), ["b","a","c"]);
  assert.equal(s.rows[1].max,81);
  assert.deepEqual(Object.keys(playerView(s,tokens).rows[1]).sort(), ["ac","health","id","init"]);
});

test("unstaging respects live map visibility and changing it preserves GM stats", () => {
  let s = run(empty(),"stage",["hidden"]);
  s = run(set(s,"hidden","hp",32),"unstage",["hidden"]);
  s = run(s,"next");
  assert.deepEqual(playerView(s,tokens),{rows:[],round:0,turn:null});
  const visible = tokens.map(t => ({...t,visible:true}));
  assert.deepEqual(ids(playerView(s,visible)),["hidden"]);
  assert.equal(playerView(s,visible).turn,"hidden");
  assert.equal(reconcile(s,tokens).rows[0].hp,32);
});

test("turn identity survives resorting, staging/removal advances, rounds wrap both ways", () => {
  let s = run(base,"next");
  assert.equal(s.turn,"a");
  s = set(s,"c","init",20);
  assert.equal(s.turn,"a");
  s = run(s,"stage",["a"]);
  assert.equal(s.turn,"b");
  s = run(s,"next");
  assert.equal(s.turn,"c");
  assert.equal(s.round,2);
  s = run(s,"back");
  assert.equal(s.turn,"b");
  assert.equal(s.round,1);
  s = run(s,"remove",["b"],"PLAYER");
  assert.equal(s.turn,"c");
  assert.equal(s.round,2);
  assert.equal(run(s,"reset").round,0);
  assert.equal(reconcile(s,[]).turn,null);
  assert.equal(reconcile(s,[]).removed.length,0);
});

test("scene character images only, plain labels preferred, player filtering fails closed", () => {
  const a = { type:"IMAGE",layer:"CHARACTER",id:"a",text:{plainText:"  Scout "},name:"File",visible:true };
  const result = extractTokens([a, {...a,layer:"MAP"}, {...a,type:"TEXT"}, {...a,id:"b",visible:undefined}]);
  assert.equal(result.length,2);
  assert.equal(result[0].name,"Scout");
  assert.equal(result[1].visible,false);
});

test("only a minimal projection is written, private-only edits cause no network update", async () => {
  const store = new Map();
  const storage = { getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v) };
  const gm = new Session(undefined,"one","conn","user",storage);
  const snapshots = [];
  const send = async x => snapshots.push(structuredClone(x));
  gm.update(tokens,{action:"add",ids:["a","hidden"]});
  gm.update(tokens,{action:"set",field:"max",value:151,id:"a"});
  await gm.publish(tokens,send);
  gm.update(tokens,{action:"stage",ids:["extra"]});
  gm.update(tokens,{action:"set",field:"hp",value:150,id:"a"});
  await gm.publish(tokens,send);
  assert.deepEqual(snapshots,[{scene:"one",host:"conn",turn:null,round:0,
    rows:[{id:"a",ac:null,init:null,health:"Healthy"}]}]);
  const restored = new Session(snapshots[0],"one","again","user",storage);
  assert.equal(restored.state.rows[0].hp,150);
  assert.equal(restored.state.rows[2].staged,true);
  assert.deepEqual(new Session(undefined,"two","again","user",storage).state,empty());
  assert.equal(new Session(snapshots[0],"one","again","other",storage).state.rows[0].hp,undefined);
});

test("storage failure stays private and publication retries after network failure", async () => {
  const gm = new Session(undefined,"one","conn","user");
  gm.update(tokens,{action:"add",ids:["a"]});
  assert.ok(gm.warning);
  await assert.rejects(gm.publish(tokens,async()=>{throw new Error("offline");}));
  let received;
  await gm.publish(tokens,async data=>{received=data;});
  assert.ok(received);
  received.rows[0].hp = 133;
  assert.equal(readPublic(received).rows[0].hp,undefined);
});
