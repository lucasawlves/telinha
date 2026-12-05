const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('telinhaApp', {
  janelas: () => ipcRenderer.invoke('janelas'),
  audioIniciar: hwnd => ipcRenderer.invoke('audio-iniciar', hwnd),
  audioParar: () => ipcRenderer.invoke('audio-parar'),
  aoAudio: cb => { ipcRenderer.removeAllListeners('audio-dados'); ipcRenderer.on('audio-dados', (_, d) => cb(d)); },
  aoAtt: cb => { ipcRenderer.removeAllListeners('att'); ipcRenderer.on('att', (_, d) => cb(d)); },  // janelinha 8 bits de atualização
  attDepois: () => ipcRenderer.send('att-depois'),
  aoStatus: cb => { ipcRenderer.removeAllListeners('audio-status'); ipcRenderer.on('audio-status', (_, s) => cb(s)); }
});
