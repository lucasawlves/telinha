; Instalador da Telinha (gera Telinha-Instalador.exe). Compilar com: makensis telinha.nsi
Unicode true
!include "MUI2.nsh"
!define NOME "Telinha"
!ifndef VERSAO
  !define VERSAO "1.2.0"
!endif
!ifndef ORIGEM
  !define ORIGEM "Telinha"
!endif
Name "${NOME}"
OutFile "Telinha-Instalador.exe"
InstallDir "$LOCALAPPDATA\Programs\Telinha"
InstallDirRegKey HKCU "Software\Telinha" "Pasta"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Telinha ${VERSAO}"
!define MUI_ICON "${ORIGEM}\resources\app\icone.ico"
!define MUI_UNICON "${ORIGEM}\resources\app\icone.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\Telinha.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir a Telinha agora"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"

Section "Telinha"
  SetOutPath "$INSTDIR"
  nsExec::Exec 'taskkill /IM Telinha.exe /F'
  File /r "${ORIGEM}\*.*"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateShortcut "$DESKTOP\Telinha.lnk" "$INSTDIR\Telinha.exe" "" "$INSTDIR\Telinha.exe" 0
  CreateDirectory "$SMPROGRAMS\Telinha"
  CreateShortcut "$SMPROGRAMS\Telinha\Telinha.lnk" "$INSTDIR\Telinha.exe" "" "$INSTDIR\Telinha.exe" 0
  CreateShortcut "$SMPROGRAMS\Telinha\Desinstalar Telinha.lnk" "$INSTDIR\Desinstalar.exe"
  WriteRegStr HKCU "Software\Telinha" "Pasta" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Telinha" "DisplayName" "Telinha"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Telinha" "DisplayIcon" "$INSTDIR\Telinha.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Telinha" "DisplayVersion" "${VERSAO}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Telinha" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Telinha" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Telinha" "NoRepair" 1
  ; atualização automática (instalador rodado com /S pelo programa): reabre a Telinha sozinha
  IfSilent 0 +2
  Exec '"$INSTDIR\Telinha.exe" --atualizado'
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM Telinha.exe /F'
  Delete "$DESKTOP\Telinha.lnk"
  RMDir /r "$SMPROGRAMS\Telinha"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Telinha"
  DeleteRegKey HKCU "Software\Telinha"
SectionEnd
