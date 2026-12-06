// captura-audio.exe — pega SÓ o som de um programa (e dos processos filhos dele) no Windows 11+
// Uso: captura-audio.exe --hwnd <numero da janela>   ou   captura-audio.exe --pid <pid>
//      captura-audio.exe --prioridade-gpu <pid>...  (só dá prioridade na placa de vídeo e sai)
// Saída (stdout): PCM 16 bits, 48000 Hz, estéreo, intercalado. Mensagens de erro vão para stderr.
// Usa a API "process loopback" do Windows (ActivateAudioInterfaceAsync + VAD\Process_Loopback).
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <initguid.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <stdio.h>
#include <fcntl.h>
#include <io.h>
#include <string.h>
#include <stdlib.h>

// --- definições que o MinGW ainda não traz (audioclientactivationparams.h) ---
typedef enum { AUDIOCLIENT_ACTIVATION_TYPE_DEFAULT = 0, AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK = 1 } AUDIOCLIENT_ACTIVATION_TYPE_;
typedef enum { PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE = 0, PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE = 1 } PROCESS_LOOPBACK_MODE_;
typedef struct { DWORD TargetProcessId; PROCESS_LOOPBACK_MODE_ ProcessLoopbackMode; } AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS_;
typedef struct { AUDIOCLIENT_ACTIVATION_TYPE_ ActivationType; AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS_ ProcessLoopbackParams; } AUDIOCLIENT_ACTIVATION_PARAMS_;
static const wchar_t *VAD_PROCESS_LOOPBACK = L"VAD\\Process_Loopback";
DEFINE_GUID(IID_IAgileObject_, 0x94ea2b94, 0xe9cc, 0x49e0, 0xc0, 0xff, 0xee, 0x64, 0xca, 0x8f, 0x5b, 0x90);
DEFINE_GUID(IID_IActivateAudioInterfaceCompletionHandler_, 0x41D949AB, 0x9862, 0x444A, 0x80, 0xF6, 0xC2, 0x61, 0x33, 0x4D, 0xA5, 0xEB);
DEFINE_GUID(IID_IAudioClient_, 0x1CB9AD4C, 0xDBFA, 0x4c32, 0xB1, 0x78, 0xC2, 0xF5, 0x68, 0xA7, 0x03, 0xB2);
DEFINE_GUID(IID_IAudioCaptureClient_, 0xC8ADBD64, 0xE71E, 0x48a0, 0xA4, 0xDE, 0x18, 0x5C, 0x39, 0x5C, 0xD3, 0x17);

typedef HRESULT (WINAPI *ActivateFn)(LPCWSTR, REFIID, PROPVARIANT *, IActivateAudioInterfaceCompletionHandler *, IActivateAudioInterfaceAsyncOperation **);

static void erro(const char *msg, HRESULT hr) { fprintf(stderr, "ERRO %s (0x%08lx)\n", msg, (unsigned long)hr); fflush(stderr); }

// handler COM mínimo: avisa quando a ativação termina
class Handler : public IActivateAudioInterfaceCompletionHandler {
  LONG ref = 1;
public:
  HANDLE pronto = CreateEventW(NULL, TRUE, FALSE, NULL);
  STDMETHODIMP QueryInterface(REFIID riid, void **ppv) override {
    if (riid == IID_IUnknown || riid == IID_IActivateAudioInterfaceCompletionHandler_ || riid == IID_IAgileObject_) { *ppv = this; AddRef(); return S_OK; }
    *ppv = NULL; return E_NOINTERFACE;
  }
  STDMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&ref); }
  STDMETHODIMP_(ULONG) Release() override { LONG r = InterlockedDecrement(&ref); if (!r) delete this; return r; }
  STDMETHODIMP ActivateCompleted(IActivateAudioInterfaceAsyncOperation *) override { SetEvent(pronto); return S_OK; }
};

// --prioridade-gpu <pid> [<pid>...]: pede ao Windows prioridade ALTA na placa de vídeo para esses processos
// (o mesmo truque do OBS). Sem isso, um jogo usando 100% da placa deixa a captura com 2-10 quadros por segundo.
// Usa HIGH (não REALTIME): não precisa de administrador e não trava o jogo.
typedef LONG (APIENTRY *PrioridadeGpuFn)(HANDLE, INT);
static int prioridadeGpu(int argc, char **argv, int ini) {
  HMODULE g = LoadLibraryW(L"gdi32.dll");
  PrioridadeGpuFn fn = g ? (PrioridadeGpuFn)GetProcAddress(g, "D3DKMTSetProcessSchedulingPriorityClass") : NULL;
  int ok = 0;
  for (int i = ini; i < argc; i++) {
    DWORD pid = (DWORD)strtoul(argv[i], NULL, 10); if (!pid) continue;
    HANDLE h = OpenProcess(PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!h) { fprintf(stderr, "pid %lu: sem acesso\n", (unsigned long)pid); continue; }
    LONG st = fn ? fn(h, 4 /* D3DKMT_SCHEDULINGPRIORITYCLASS_HIGH */) : -1;
    SetPriorityClass(h, ABOVE_NORMAL_PRIORITY_CLASS);  // processador: um pouco acima do normal
    fprintf(stderr, "pid %lu: gpu %s (0x%08lx)\n", (unsigned long)pid, st == 0 ? "ALTA" : "falhou", (unsigned long)st);
    if (st == 0) ok++;
    CloseHandle(h);
  }
  return ok ? 0 : 1;
}

int main(int argc, char **argv) {
  if (argc > 1 && !strcmp(argv[1], "--prioridade-gpu")) return prioridadeGpu(argc, argv, 2);
  DWORD pid = 0;
  for (int i = 1; i + 1 < argc; i++) {
    if (!strcmp(argv[i], "--pid")) pid = (DWORD)strtoul(argv[i + 1], NULL, 10);
    else if (!strcmp(argv[i], "--hwnd")) { HWND h = (HWND)(UINT_PTR)_strtoui64(argv[i + 1], NULL, 10); GetWindowThreadProcessId(h, &pid); }
  }
  if (!pid) { erro("sem processo (use --hwnd ou --pid)", E_INVALIDARG); return 2; }
  _setmode(_fileno(stdout), _O_BINARY);

  HRESULT hr = CoInitializeEx(NULL, COINIT_MULTITHREADED);
  if (FAILED(hr)) { erro("CoInitializeEx", hr); return 3; }
  HMODULE mm = LoadLibraryW(L"Mmdevapi.dll");
  ActivateFn activate = mm ? (ActivateFn)GetProcAddress(mm, "ActivateAudioInterfaceAsync") : NULL;
  if (!activate) { erro("ActivateAudioInterfaceAsync indisponível", E_NOTIMPL); return 4; }

  AUDIOCLIENT_ACTIVATION_PARAMS_ params = {};
  params.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
  params.ProcessLoopbackParams.TargetProcessId = pid;
  params.ProcessLoopbackParams.ProcessLoopbackMode = PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE;
  PROPVARIANT pv; PropVariantInit(&pv);
  pv.vt = VT_BLOB; pv.blob.cbSize = sizeof(params); pv.blob.pBlobData = (BYTE *)&params;

  Handler *handler = new Handler();
  IActivateAudioInterfaceAsyncOperation *op = NULL;
  hr = activate(VAD_PROCESS_LOOPBACK, IID_IAudioClient_, &pv, handler, &op);
  if (FAILED(hr)) { erro("ativar process loopback (precisa Windows 11 ou Windows 10 build 20348+)", hr); return 5; }
  WaitForSingleObject(handler->pronto, 10000);
  HRESULT hrAtiv = E_FAIL; IUnknown *unk = NULL;
  hr = op->GetActivateResult(&hrAtiv, &unk);
  if (FAILED(hr) || FAILED(hrAtiv) || !unk) { erro("resultado da ativação", FAILED(hr) ? hr : hrAtiv); return 6; }
  IAudioClient *client = NULL;
  unk->QueryInterface(IID_IAudioClient_, (void **)&client); unk->Release();
  if (!client) { erro("IAudioClient", E_NOINTERFACE); return 7; }

  WAVEFORMATEX fmt = {};
  fmt.wFormatTag = WAVE_FORMAT_PCM; fmt.nChannels = 2; fmt.nSamplesPerSec = 48000; fmt.wBitsPerSample = 16;
  fmt.nBlockAlign = fmt.nChannels * fmt.wBitsPerSample / 8; fmt.nAvgBytesPerSec = fmt.nSamplesPerSec * fmt.nBlockAlign;
  hr = client->Initialize(AUDCLNT_SHAREMODE_SHARED,
    AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
    200000 /* 20 ms */, 0, &fmt, NULL);
  if (FAILED(hr)) { erro("Initialize", hr); return 8; }
  HANDLE evento = CreateEventW(NULL, FALSE, FALSE, NULL);
  client->SetEventHandle(evento);
  IAudioCaptureClient *cap = NULL;
  hr = client->GetService(IID_IAudioCaptureClient_, (void **)&cap);
  if (FAILED(hr)) { erro("GetService", hr); return 9; }
  hr = client->Start();
  if (FAILED(hr)) { erro("Start", hr); return 10; }
  fprintf(stderr, "OK capturando pid %lu\n", (unsigned long)pid); fflush(stderr);

  static BYTE zeros[48000 * 4];
  for (;;) {
    WaitForSingleObject(evento, 100);
    UINT32 n = 0;
    while (SUCCEEDED(cap->GetNextPacketSize(&n)) && n) {
      BYTE *dados; UINT32 quadros; DWORD flags;
      if (FAILED(cap->GetBuffer(&dados, &quadros, &flags, NULL, NULL))) break;
      size_t bytes = (size_t)quadros * fmt.nBlockAlign;
      const BYTE *src = (flags & AUDCLNT_BUFFERFLAGS_SILENT) ? zeros : dados;
      if (bytes > sizeof(zeros) && src == zeros) bytes = sizeof(zeros);
      size_t w = fwrite(src, 1, bytes, stdout);
      cap->ReleaseBuffer(quadros);
      if (w != bytes) return 0;  // o programa que lê fechou: encerra
    }
    fflush(stdout);
  }
}
