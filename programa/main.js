// Telinha (programa de PC): abre a mesma página da Telinha e adiciona
// 1) lista de janelas para compartilhar  2) som só do programa escolhido (captura-audio.exe)
const { app, BrowserWindow, desktopCapturer, ipcMain, session, shell, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

// ===== ATUALIZAÇÃO PELO GITHUB =====
// A tela da Telinha vem do GitHub Pages (mudou o site = todo mundo já vê na próxima vez que abrir).
// O programa em si confere o versao.json e, se tiver versão nova, oferece baixar o instalador do Releases.
const GITHUB_USUARIO = 'lucasawlves';  // conta do GitHub do luke
const SITE = process.env.TELINHA_SITE || `https://${GITHUB_USUARIO}.github.io/telinha/`;  // TELINHA_SITE só para teste
const INSTALADOR = `https://github.com/${GITHUB_USUARIO}/telinha/releases/latest/download/Telinha-Instalador.exe`;
const online = GITHUB_USUARIO !== 'USUARIO' || !!process.env.TELINHA_SITE;
const { spawn } = require('child_process');

let win = null, captura = null, trocando = false;  // trocando = janelinha de atualização aberta

// não deixa o Windows/Chromium "economizar" quando a Telinha fica minimizada ou atrás do jogo:
// sem isso a transmissão perde quadros e trava enquanto você joga em tela cheia
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('force_high_performance_gpu');  // notebook: usa a placa de vídeo dedicada

function criarJanela() {
  win = new BrowserWindow({
    icon: path.join(__dirname, 'icone.ico'),
    width: 1280, height: 760, minWidth: 800, minHeight: 500, backgroundColor: '#c80000', title: 'Telinha',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  });
  // tenta a versão do site (sempre a mais nova); sem internet, usa a cópia que veio junto com o programa
  const local = () => win && win.loadFile(path.join(__dirname, 'index.html'));
  if (online) {
    let caiu = false;
    win.webContents.on('did-fail-load', (e, code, desc, url, principal) => { if (principal && !caiu && url.startsWith(SITE)) { caiu = true; local(); } });
    win.loadURL(SITE + '?app=' + app.getVersion()).catch(() => { if (!caiu) { caiu = true; local(); } });
  } else local();
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.on('closed', () => { pararCaptura(); win = null; });
}

function pararCaptura() { if (captura) { try { captura.kill(); } catch (e) {} captura = null; } }

const maior = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

// Confere o versao.json ANTES de abrir a Telinha. Se tiver versão nova, abre a janelinha 8 bits
// (atualizar.html): baixa o instalador mostrando a barra, roda ele em modo silencioso (/S) e fecha;
// o instalador reabre a Telinha sozinho com --atualizado, que mostra "ATUALIZADO!" por um instante.
async function buscarVersao() {
  if (!online) return null;
  try {
    const r = await Promise.race([net.fetch(SITE + 'versao.json?t=' + Date.now(), { cache: 'no-store' }),
      new Promise((_, n) => setTimeout(() => n(new Error('demorou')), 4000))]);
    if (!r.ok) return null;
    const info = await r.json();
    return info.programa && maior(info.programa, app.getVersion()) ? info : null;
  } catch (e) { return null; }
}

function janelaAtt() {
  trocando = true;
  const j = new BrowserWindow({
    icon: path.join(__dirname, 'icone.ico'), width: 560, height: 380, resizable: false, maximizable: false,
    frame: false, backgroundColor: '#e60000', title: 'Telinha - atualizando', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  j.once('ready-to-show', () => j.show());
  j.loadFile(path.join(__dirname, 'atualizar.html'));
  return new Promise(ok => j.webContents.once('did-finish-load', () => ok(j)));
}

async function atualizar(info) {
  const j = await janelaAtt();
  let desistiu = false, leitor = null;
  const mandar = d => { if (!j.isDestroyed()) j.webContents.send('att', d); };
  const seguir = () => { desistiu = true; try { leitor && leitor.cancel(); } catch (e) {} criarJanela(); if (!j.isDestroyed()) j.close(); trocando = false; };
  ipcMain.once('att-depois', seguir);
  j.on('closed', () => { if (!desistiu && !win) { desistiu = true; criarJanela(); } trocando = false; });
  mandar({ fase: 'baixando', versao: info.programa, novidades: info.novidades || '', baixado: 0, total: 0 });
  try {
    const d = await net.fetch(info.download || INSTALADOR);
    if (!d.ok) throw new Error('download ' + d.status);
    const total = +d.headers.get('content-length') || 0, partes = []; let baixado = 0, ultimo = 0;
    leitor = d.body.getReader();
    for (;;) {
      const { done, value } = await leitor.read(); if (done || desistiu) break;
      partes.push(Buffer.from(value)); baixado += value.length;
      const agora = Date.now();
      if (agora - ultimo > 80) { ultimo = agora; mandar({ fase: 'baixando', baixado, total });
        if (!j.isDestroyed()) j.setProgressBar(total ? baixado / total : 2); }
    }
    if (desistiu) return;
    if (total && baixado < total) throw new Error('download incompleto');
    mandar({ fase: 'baixando', baixado, total: total || baixado });
    const arq = path.join(os.tmpdir(), 'Telinha-Instalador-' + info.programa + '.exe');
    fs.writeFileSync(arq, Buffer.concat(partes), { mode: 0o755 });
    mandar({ fase: 'instalando' }); if (!j.isDestroyed()) j.setProgressBar(2);
    await new Promise(ok => setTimeout(ok, 1800));   // deixa ver o "INSTALANDO"
    if (desistiu) return;
    const p = spawn(arq, ['/S'], { detached: true, stdio: 'ignore' });
    p.on('error', e => { if (!desistiu) { if (!j.isDestroyed()) j.setProgressBar(-1); mandar({ fase: 'erro', erro: String(e.message).slice(0, 60) }); } });
    p.once('spawn', () => { p.unref(); setTimeout(() => { if (!desistiu) { desistiu = true; app.quit(); } }, 1200); });
  } catch (e) {
    if (desistiu) return;
    if (!j.isDestroyed()) j.setProgressBar(-1);
    mandar({ fase: 'erro', erro: String(e.message || e).slice(0, 60) });
  }
}

async function iniciar() {
  if (process.argv.includes('--atualizado')) {   // acabou de atualizar: mostra "ATUALIZADO!" rapidinho
    const j = await janelaAtt();
    j.webContents.send('att', { fase: 'pronto', versao: app.getVersion() });
    await new Promise(ok => setTimeout(ok, 1800));
    if (!win) criarJanela();
    if (!j.isDestroyed()) j.close();
    trocando = false;
    return;
  }
  const info = await buscarVersao();
  if (info) atualizar(info); else criarJanela();
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(['media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen'].includes(perm)));
  ipcMain.handle('janelas', async () => {
    const fontes = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true });
    return fontes.filter(f => !/^Telinha$/.test(f.name)).map(f => ({
      id: f.id, nome: f.name, tela: f.id.startsWith('screen:'),
      miniatura: f.thumbnail.isEmpty() ? '' : f.thumbnail.toDataURL(), icone: f.appIcon && !f.appIcon.isEmpty() ? f.appIcon.toDataURL() : ''
    }));
  });
  ipcMain.handle('audio-iniciar', (ev, hwnd) => {
    pararCaptura();
    const exe = path.join(__dirname, 'captura-audio.exe');
    captura = spawn(exe, ['--hwnd', String(hwnd)], { windowsHide: true });
    let resto = Buffer.alloc(0);
    const dono = ev.sender, p = captura;
    p.stdout.on('data', d => {   // manda sempre em quadros completos (4 bytes = 1 quadro estéreo 16 bits)
      const b = resto.length ? Buffer.concat([resto, d]) : d, n = b.length - (b.length % 4);
      resto = b.subarray(n);
      if (n && !dono.isDestroyed()) dono.send('audio-dados', b.subarray(0, n));
    });
    p.stderr.on('data', d => { if (!dono.isDestroyed()) dono.send('audio-status', String(d).trim()); });
    p.on('error', e => { if (!dono.isDestroyed()) dono.send('audio-status', 'ERRO ' + e.message); });
    p.on('exit', c => { if (captura === p) captura = null; if (!dono.isDestroyed()) dono.send('audio-status', 'FIM ' + c); });
    return true;
  });
  ipcMain.handle('audio-parar', () => { pararCaptura(); return true; });
  iniciar();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) criarJanela(); });
});
app.on('window-all-closed', () => { if (trocando) return; pararCaptura(); app.quit(); });
