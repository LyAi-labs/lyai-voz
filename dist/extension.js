"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  activate: () => activate,
  deactivate: () => deactivate
});
module.exports = __toCommonJS(extension_exports);
var vscode = __toESM(require("vscode"));
var import_child_process = require("child_process");
var fs = __toESM(require("fs"));
var grabando = false;
var ocupado = false;
var item;
var niveles = [];
var sondeo;
function estadoPath() {
  const uid = typeof process.getuid === "function" ? process.getuid() : -1;
  let base = require("os").homedir() + "/.cache";
  try {
    const r = `/run/user/${uid}`;
    if (uid >= 0 && fs.statSync(r).uid === uid) base = r;
  } catch {
  }
  const d = base + "/lyai-voz";
  fs.mkdirSync(d, { recursive: true, mode: 448 });
  return d + "/estado.json";
}
var BARRAS = "\u2581\u2582\u2583\u2584\u2585\u2586\u2587\u2588";
var onda = (v) => (v.length ? v : Array(16).fill(-90)).slice(-16).map((db) => BARRAS[Math.min(7, Math.floor(Math.max(0, Math.min(1, (db + 70) / 60)) * 8))]).join("");
function publicar(fase) {
  try {
    fs.writeFileSync(estadoPath(), JSON.stringify({ fase, niveles, t: Date.now() }), { mode: 384 });
  } catch {
  }
}
function run(cmd, args, opts = {}) {
  return new Promise((res) => {
    const p = (0, import_child_process.execFile)(
      cmd,
      args,
      { cwd: opts.cwd, timeout: opts.timeout ?? 2e4, maxBuffer: 10 << 20 },
      (e, out, err) => res({ code: e ? e.code ?? 1 : 0, out: String(out), err: String(err) })
    );
    if (opts.input !== void 0) {
      p.stdin?.write(opts.input);
      p.stdin?.end();
    }
  });
}
function cfg() {
  const c = vscode.workspace.getConfiguration("lyaiVoz");
  const g = (k) => (c.get(k) ?? "").trim();
  const faltan = ["sshHost", "sshUser", "sshKey", "windowsHome", "transcriber"].filter((k) => !g(k));
  const win = g("windowsHome").replace(/[\\/]+$/, "");
  return {
    faltan,
    task: g("task") || "LyAiVoz",
    transcriber: g("transcriber"),
    dir: g("localDir") || require("path").dirname(estadoPath()),
    dest: `${g("sshUser")}@${g("sshHost")}`,
    win,
    winSftp: "/" + win.replace(/\\/g, "/"),
    ssh: ["-i", g("sshKey"), "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes", "-o", "ConnectTimeout=5"]
  };
}
function pintar() {
  item.text = ocupado ? "$(sync~spin) Transcribiendo\u2026" : grabando ? `$(record) ${onda(niveles)}` : "$(mic) Voz";
  item.tooltip = grabando ? "Grabando: clic o Ctrl+Alt+R para terminar" : "LyAi Voz: grabar nota de voz (Ctrl+Alt+R)";
  item.backgroundColor = grabando ? new vscode.ThemeColor("statusBarItem.errorBackground") : void 0;
  item.color = ocupado ? "#F5A524" : void 0;
  publicar(ocupado ? "transcribiendo" : grabando ? "grabando" : "");
}
async function entregar(texto) {
  await vscode.env.clipboard.writeText(texto);
  const term = vscode.window.activeTerminal;
  const ed = vscode.window.activeTextEditor;
  if (vscode.window.state.focused && term && !ed) {
    term.sendText(texto, false);
    return "en el terminal y en el portapapeles";
  }
  if (ed) {
    await ed.edit((b) => ed.selections.forEach((s) => b.replace(s, texto)));
    return "en el editor y en el portapapeles";
  }
  return "en el portapapeles (p\xE9galo con Ctrl+V)";
}
async function toggle() {
  if (ocupado) return;
  const c = cfg();
  if (c.faltan.length) {
    vscode.window.showErrorMessage(`LyAi Voz: falta configurar ${c.faltan.join(", ")}`, "Abrir ajustes").then((b) => b && vscode.commands.executeCommand("workbench.action.openSettings", "lyaiVoz"));
    return;
  }
  if (!/^[A-Za-z0-9_\- ]+$/.test(c.task) || !/^[A-Za-z0-9._][A-Za-z0-9._-]*@[A-Za-z0-9._][A-Za-z0-9._-]*$/.test(c.dest) || !/^[A-Za-z]:[A-Za-z0-9_\-\\ .]*$/.test(c.win)) {
    vscode.window.showErrorMessage("LyAi Voz: el nombre de tarea o la carpeta de Windows tienen caracteres no permitidos");
    return;
  }
  if (!grabando) {
    const r = await run("ssh", [...c.ssh, c.dest, `schtasks /run /tn ${c.task}`]);
    if (r.code !== 0) {
      vscode.window.showErrorMessage(`LyAi Voz: no pude lanzar ${c.task}: ${r.err.trim()}`);
      return;
    }
    grabando = true;
    niveles = [];
    pintar();
    sondeo = setInterval(async () => {
      const l = await run("ssh", [...c.ssh, c.dest, `type ${c.win}\\lyai-voz.lvl`], { timeout: 3e3 });
      const v = l.out.trim().split(/\s+/).map(Number).filter(Number.isFinite);
      if (grabando && v.length) {
        niveles = v.slice(-24);
        pintar();
      }
    }, 700);
    return;
  }
  clearInterval(sondeo);
  grabando = false;
  ocupado = true;
  pintar();
  try {
    await run("ssh", [...c.ssh, c.dest, `type nul > ${c.win}\\lyai-voz.stop`]);
    fs.mkdirSync(c.dir, { recursive: true, mode: 448 });
    {
      const st = fs.lstatSync(c.dir);
      const uid = process.getuid?.() ?? -1;
      if (!st.isDirectory() || uid >= 0 && st.uid !== uid) throw new Error(`${c.dir} no es una carpeta tuya`);
    }
    const local = `voz-${Date.now()}.m4a`;
    let estado = "";
    for (let i = 0; i < 15 && !estado; i++) {
      await new Promise((r) => setTimeout(r, 1e3));
      const ok = await run("ssh", [...c.ssh, c.dest, `type ${c.win}\\lyai-voz.ok`]);
      if (ok.code === 0) estado = ok.out.trim();
    }
    if (!estado) throw new Error("el PC no termin\xF3 la grabaci\xF3n");
    if (!estado.includes("OK")) throw new Error(estado.slice(0, 150));
    const g = await run("sftp", ["-b", "-", ...c.ssh, c.dest], { cwd: c.dir, input: `get "${c.winSftp}/lyai-voz.m4a" ${local}
`, timeout: 12e4 });
    if (g.code !== 0) throw new Error("no pude traer la grabaci\xF3n");
    const t = await run(c.transcriber, [`${c.dir}/${local}`], { timeout: 3e5 });
    const texto = t.out.trim();
    if (t.code !== 0 || !texto) throw new Error("no pude transcribir: " + t.err.trim().slice(-150));
    vscode.window.setStatusBarMessage(`\u{1F399}\uFE0F Nota de voz ${await entregar(texto)}`, 6e3);
  } catch (e) {
    vscode.window.showErrorMessage(`LyAi Voz: ${e.message ?? e}`);
  } finally {
    ocupado = false;
    pintar();
  }
}
function activate(ctx) {
  item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 1e3);
  item.command = "lyaiVoz.toggle";
  item.tooltip = "LyAi Voz: grabar nota de voz (Ctrl+Alt+R)";
  pintar();
  item.show();
  const t = vscode.workspace.getConfiguration("terminal.integrated");
  const skip = t.get("commandsToSkipShell") ?? [];
  if (!skip.includes("lyaiVoz.toggle")) t.update("commandsToSkipShell", [...skip, "lyaiVoz.toggle"], vscode.ConfigurationTarget.Global);
  ctx.subscriptions.push(item, vscode.commands.registerCommand("lyaiVoz.toggle", toggle));
}
function deactivate() {
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  activate,
  deactivate
});
