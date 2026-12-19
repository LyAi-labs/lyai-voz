import * as vscode from 'vscode'
import { execFile } from 'child_process'
import * as fs from 'fs'

let grabando = false
let ocupado = false
let item: vscode.StatusBarItem
let niveles: number[] = []
let sondeo: NodeJS.Timeout | undefined
// Estado compartido con la barra de estado de agy (statusline.py lo lee): fase + últimos niveles RMS en dBFS.
// Carpeta privada (misma regla que ~/.local/bin/lyai-voz-dir): /run/user/<uid> si es nuestra, si no ~/.cache.
function estadoPath(): string {
  const uid = typeof process.getuid === 'function' ? process.getuid() : -1
  let base = require('os').homedir() + '/.cache'
  try { const r = `/run/user/${uid}`; if (uid >= 0 && fs.statSync(r).uid === uid) base = r } catch {}
  const d = base + '/lyai-voz'
  fs.mkdirSync(d, { recursive: true, mode: 0o700 })
  return d + '/estado.json'
}
const BARRAS = '▁▂▃▄▅▆▇█'
const onda = (v: number[]) => (v.length ? v : Array(16).fill(-90)).slice(-16)
  .map(db => BARRAS[Math.min(7, Math.floor(Math.max(0, Math.min(1, (db + 70) / 60)) * 8))]).join('')
function publicar(fase: string) {
  try { fs.writeFileSync(estadoPath(), JSON.stringify({ fase, niveles, t: Date.now() }), { mode: 0o600 }) } catch {}
}

function run(cmd: string, args: string[], opts: { input?: string; cwd?: string; timeout?: number } = {}): Promise<{ code: number; out: string; err: string }> {
  return new Promise(res => {
    const p = execFile(cmd, args, { cwd: opts.cwd, timeout: opts.timeout ?? 20000, maxBuffer: 10 << 20 },
      (e, out, err) => res({ code: e ? ((e as any).code ?? 1) : 0, out: String(out), err: String(err) }))
    if (opts.input !== undefined) { p.stdin?.write(opts.input); p.stdin?.end() }
  })
}

function cfg() {
  const c = vscode.workspace.getConfiguration('lyaiVoz')
  const g = (k: string) => (c.get<string>(k) ?? '').trim()
  const faltan = ['sshHost', 'sshUser', 'sshKey', 'windowsHome', 'transcriber'].filter(k => !g(k))
  const win = g('windowsHome').replace(/[\\/]+$/, '')
  return {
    faltan, task: g('task') || 'LyAiVoz', transcriber: g('transcriber'), dir: g('localDir') || require('path').dirname(estadoPath()),
    dest: `${g('sshUser')}@${g('sshHost')}`, win, winSftp: '/' + win.replace(/\\/g, '/'),
    ssh: ['-i', g('sshKey'), '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'ConnectTimeout=5'],
  }
}

function pintar() {
  item.text = ocupado ? '$(sync~spin) Transcribiendo…' : grabando ? `$(record) ${onda(niveles)}` : '$(mic) Voz'
  item.tooltip = grabando ? 'Grabando: clic o Ctrl+Alt+R para terminar' : 'LyAi Voz: grabar nota de voz (Ctrl+Alt+R)'
  item.backgroundColor = grabando ? new vscode.ThemeColor('statusBarItem.errorBackground') : undefined
  item.color = ocupado ? '#F5A524' : undefined
  publicar(ocupado ? 'transcribiendo' : grabando ? 'grabando' : '')
}

async function entregar(texto: string) {
  await vscode.env.clipboard.writeText(texto)
  const term = vscode.window.activeTerminal
  const ed = vscode.window.activeTextEditor
  if (vscode.window.state.focused && term && !ed) { term.sendText(texto, false); return 'en el terminal y en el portapapeles' }
  if (ed) { await ed.edit(b => ed.selections.forEach(s => b.replace(s, texto))); return 'en el editor y en el portapapeles' }
  return 'en el portapapeles (pégalo con Ctrl+V)'
}

async function toggle() {
  if (ocupado) return
  const c = cfg()
  if (c.faltan.length) {
    vscode.window.showErrorMessage(`LyAi Voz: falta configurar ${c.faltan.join(', ')}`, 'Abrir ajustes')
      .then(b => b && vscode.commands.executeCommand('workbench.action.openSettings', 'lyaiVoz'))
    return
  }
  // Seguridad: task y win van dentro de un comando remoto; solo caracteres inocuos.
  if (!/^[A-Za-z0-9_\- ]+$/.test(c.task) || !/^[A-Za-z0-9._][A-Za-z0-9._-]*@[A-Za-z0-9._][A-Za-z0-9._-]*$/.test(c.dest) || !/^[A-Za-z]:[A-Za-z0-9_\-\\ .]*$/.test(c.win)) {
    vscode.window.showErrorMessage('LyAi Voz: el nombre de tarea o la carpeta de Windows tienen caracteres no permitidos')
    return
  }
  if (!grabando) {
    const r = await run('ssh', [...c.ssh, c.dest, `schtasks /run /tn ${c.task}`])
    if (r.code !== 0) { vscode.window.showErrorMessage(`LyAi Voz: no pude lanzar ${c.task}: ${r.err.trim()}`); return }
    grabando = true; niveles = []; pintar()
    sondeo = setInterval(async () => {
      const l = await run('ssh', [...c.ssh, c.dest, `type ${c.win}\\lyai-voz.lvl`], { timeout: 3000 })
      const v = l.out.trim().split(/\s+/).map(Number).filter(Number.isFinite)
      if (grabando && v.length) { niveles = v.slice(-24); pintar() }
    }, 700)
    return
  }
  clearInterval(sondeo); grabando = false; ocupado = true; pintar()
  try {
    await run('ssh', [...c.ssh, c.dest, `type nul > ${c.win}\\lyai-voz.stop`])
    fs.mkdirSync(c.dir, { recursive: true, mode: 0o700 })
    { const st = fs.lstatSync(c.dir); const uid = process.getuid?.() ?? -1
      if (!st.isDirectory() || (uid >= 0 && st.uid !== uid)) throw new Error(`${c.dir} no es una carpeta tuya`) }
    const local = `voz-${Date.now()}.m4a`
    let estado = ''
    for (let i = 0; i < 15 && !estado; i++) {
      await new Promise(r => setTimeout(r, 1000))
      const ok = await run('ssh', [...c.ssh, c.dest, `type ${c.win}\\lyai-voz.ok`])
      if (ok.code === 0) estado = ok.out.trim()
    }
    if (!estado) throw new Error('el PC no terminó la grabación')
    if (!estado.includes('OK')) throw new Error(estado.slice(0, 150))
    const g = await run('sftp', ['-b', '-', ...c.ssh, c.dest], { cwd: c.dir, input: `get "${c.winSftp}/lyai-voz.m4a" ${local}\n`, timeout: 120000 })
    if (g.code !== 0) throw new Error('no pude traer la grabación')
    const t = await run(c.transcriber, [`${c.dir}/${local}`], { timeout: 300000 })
    const texto = t.out.trim()
    if (t.code !== 0 || !texto) throw new Error('no pude transcribir: ' + t.err.trim().slice(-150))
    vscode.window.setStatusBarMessage(`🎙️ Nota de voz ${await entregar(texto)}`, 6000)
  } catch (e: any) {
    vscode.window.showErrorMessage(`LyAi Voz: ${e.message ?? e}`)
  } finally { ocupado = false; pintar() }
}

export function activate(ctx: vscode.ExtensionContext) {
  item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 1000)
  item.command = 'lyaiVoz.toggle'; item.tooltip = 'LyAi Voz: grabar nota de voz (Ctrl+Alt+R)'
  pintar(); item.show()
  // Sin esto, con el foco en el terminal (agy, claude…) la tecla se la queda el programa del terminal.
  const t = vscode.workspace.getConfiguration('terminal.integrated')
  const skip = t.get<string[]>('commandsToSkipShell') ?? []
  if (!skip.includes('lyaiVoz.toggle')) t.update('commandsToSkipShell', [...skip, 'lyaiVoz.toggle'], vscode.ConfigurationTarget.Global)
  ctx.subscriptions.push(item, vscode.commands.registerCommand('lyaiVoz.toggle', toggle))
}
export function deactivate() {}
