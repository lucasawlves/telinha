// Telinha (programa de PC): abre a mesma página da Telinha e adiciona
// 1) lista de janelas para compartilhar  2) som só do programa escolhido (captura-audio.exe)
const { app, BrowserWindow, desktopCapturer, ipcMain, session, shell, dialog, net } = require('electron');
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

let win = null, captura = null;

// não deixa o Windows/Chromium "economizar" quando a Telinha fica minimizada ou atrás do jogo:
// sem isso a transmissão perde quadros e trava enquanto você joga em tela cheia
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('force_high_performance_gpu');  // notebook: usa a placa de vídeo dedicada

// jogo pesado (ex.: Spider-Man) usa 100% da placa de vídeo e a captura fica sem vez: a live chega com 2-10 fps.
// Pede prioridade ALTA na placa (e um pouco acima do normal no processador) para os processos da Telinha.
let ultimaPrioridade = '';
function prioridadeGpu() {
  if (process.platform !== 'win32') return;
  try {
    const pids = app.getAppMetrics().map(m => m.pid).filter(Boolean).sort((a, b) => a - b), chave = pids.join(',');
    if (!pids.length || chave === ultimaPrioridade) return;
    ultimaPrioridade = chave;
    const p = spawn(path.join(__dirname, 'captura-audio.exe'), ['--prioridade-gpu', ...pids.map(String)], { windowsHide: true });
    p.stderr.on('data', d => { if (process.env.TELINHA_TESTE) console.log('prioridade', String(d).trim()); });
    p.on('error', () => {});
  } catch (e) {}
}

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

async function conferirAtualizacao() {
  if (!online) return;
  try {
    const r = await net.fetch(SITE + 'versao.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const info = await r.json();
    if (!info.programa || !maior(info.programa, app.getVersion()) || !win) return;
    if (process.env.TELINHA_TESTE) console.log('TESTE nova versao', info.programa);
    const { response } = await dialog.showMessageBox(win, {
      type: 'info', title: 'NOVA VERSÃO', buttons: ['Atualizar agora', 'Depois'], defaultId: 0, cancelId: 1,
      message: 'Tem uma versão nova da Telinha (' + info.programa + ').',
      detail: (info.novidades ? info.novidades + '\n\n' : '') + 'Clique em "Atualizar agora": ela baixa e instala por cima, sem perder nada.'
    });
    if (response !== 0) return;
    win.setTitle('Telinha - baixando atualização...'); win.setProgressBar(2);
    const d = await net.fetch(info.download || INSTALADOR);
    if (!d.ok) throw new Error('download ' + d.status);
    const total = +d.headers.get('content-length') || 0, partes = []; let baixado = 0;
    const leitor = d.body.getReader();
    for (;;) { const { done, value } = await leitor.read(); if (done) break; partes.push(Buffer.from(value)); baixado += value.length;
      if (total && win) { win.setProgressBar(baixado / total); win.setTitle('Telinha - baixando atualização ' + Math.round(baixado * 100 / total) + '%'); } }
    const arq = path.join(os.tmpdir(), 'Telinha-Instalador-' + info.programa + '.exe');
    fs.writeFileSync(arq, Buffer.concat(partes));
    const erro = await shell.openPath(arq);
    if (erro) throw new Error(erro);
    setTimeout(() => app.quit(), 1500);
  } catch (e) {
    if (win) { win.setProgressBar(-1); win.setTitle('Telinha'); }
    dialog.showErrorBox('Telinha', 'Não deu para atualizar agora (' + e.message + '). Tente de novo mais tarde.');
  }
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(['media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen'].includes(perm)));
  ipcMain.handle('janelas', async () => {
    prioridadeGpu(); setTimeout(prioridadeGpu, 8000);  // a captura abre processos novos: confere de novo depois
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
  criarJanela();
  setTimeout(conferirAtualizacao, 4000);
  setTimeout(prioridadeGpu, 3000); setInterval(prioridadeGpu, 30000);
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) criarJanela(); });
});
app.on('window-all-closed', () => { pararCaptura(); app.quit(); });
