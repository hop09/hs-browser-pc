; ============================================================
;  HS Browser — Stylish NSIS Installer (Modern UI 2)
;  Product : HS Browser 2.0.0
;  App ID  : com.hstech.hsbrowser
;  Author  : HS Tech
;
;  HOW TO BUILD THE APP FIRST (on a Windows machine):
;    1. cd <source root>           (where package.json lives)
;    2. npm install
;    3. npm run build:ui           (builds the Svelte UI into ui/dist)
;    4. npx electron-builder --win
;       -> this creates  dist\win-unpacked\  with HS Browser.exe
;          and all runtime files.
;
;  HOW TO COMPILE THIS INSTALLER (on Windows):
;    1. Install NSIS 3.x from https://nsis.sourceforge.io
;       (Modern UI 2 / MUI2 ships with NSIS — no extra download).
;    2. Make sure dist\win-unpacked exists next to this script's
;       parent folder (see step 4 above).
;    3. Right-click this file -> "Compile NSIS Script"
;       or run:  makensis hs-browser-installer.nsi
;    4. Output: HS-Browser-Setup-2.0.0.exe  (in this folder)
;
;  NOTE: This script is INDEPENDENT of electron-builder's own
;  built-in NSIS target (package.json "build.nsis" references
;  build/installerSidebar.bmp etc., which were excluded from the
;  source archive). This script only needs dist\win-unpacked
;  and assets\app\icon.ico — both are present in the source zip.
; ============================================================

; ---------- Basic definitions ----------
!define PRODUCT_NAME      "HS Browser"
!define PRODUCT_VERSION   "2.0.0"
!define PRODUCT_PUBLISHER "HS Tech"
!define PRODUCT_WEB_SITE  "https://hbrowser.app"
!define PRODUCT_DIR_REGKEY "Software\Microsoft\Windows\CurrentVersion\App Paths\HS Browser.exe"
!define PRODUCT_UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_NAME}"
!define PRODUCT_UNINST_ROOT_KEY "HKLM"

; HS green / emerald brand colours (used in custom page text)
!define BRAND_GREEN "0E7C5B"
!define BRAND_LIGHT "11946B"

; ---------- General settings ----------
Unicode true
Name "${PRODUCT_NAME} ${PRODUCT_VERSION}"
OutFile "HS-Browser-Setup-${PRODUCT_VERSION}.exe"
InstallDir "$PROGRAMFILES64\${PRODUCT_NAME}"
InstallDirRegKey HKLM "${PRODUCT_DIR_REGKEY}" ""
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${PRODUCT_NAME} ${PRODUCT_VERSION}  |  ${PRODUCT_PUBLISHER}"
ShowInstDetails show
ShowUninstDetails show
XPStyle on

; Application icon (ships in the source tree)
Icon "..\assets\app\icon.ico"
UninstallIcon "..\assets\app\icon.ico"

; Version information shown in Explorer -> Properties
VIProductVersion "2.0.0.0"
VIAddVersionKey "ProductName" "${PRODUCT_NAME}"
VIAddVersionKey "ProductVersion" "${PRODUCT_VERSION}"
VIAddVersionKey "CompanyName" "${PRODUCT_PUBLISHER}"
VIAddVersionKey "FileDescription" "${PRODUCT_NAME} Setup"
VIAddVersionKey "FileVersion" "${PRODUCT_VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright (c) 2026 ${PRODUCT_PUBLISHER}"

; ---------- Modern UI 2 ----------
!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

; ---------- Variables (must be declared BEFORE the page macros) ----------
Var Dialog
Var CheckboxDesktop
Var CheckboxStartMenu
Var STARTMENU_FOLDER
Var CREATE_DESKTOP_SHORTCUT
Var CREATE_STARTMENU_SHORTCUT
Var DELETE_PROFILE_DATA

; MUI branding / look
!define MUI_ABORTWARNING
!define MUI_ICON "..\assets\app\icon.ico"
!define MUI_UNICON "..\assets\app\icon.ico"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_WELCOMEPAGE_TITLE "Welcome to ${PRODUCT_NAME}"
!define MUI_WELCOMEPAGE_TEXT "This wizard will install ${PRODUCT_NAME} ${PRODUCT_VERSION} on your computer.$\r$\n$\r$\nHS Browser keeps every profile in its own isolated Chromium session — separate cookies, fingerprint and proxy per profile.$\r$\n$\r$\nClick Next to continue."
!define MUI_FINISHPAGE_TITLE "HS Browser is ready"
!define MUI_FINISHPAGE_TEXT "${PRODUCT_NAME} ${PRODUCT_VERSION} has been installed on your computer.$\r$\n$\r$\nLaunch it from the desktop or Start Menu and sign in with your HS Browser account."
!define MUI_FINISHPAGE_RUN "$INSTDIR\HS Browser.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch HS Browser now"
!define MUI_FINISHPAGE_NOAUTOCLOSE
!define MUI_UNFINISHPAGE_NOAUTOCLOSE

; Pages
!insertmacro MUI_PAGE_WELCOME
Page custom ShortcutOptionsPage ShortcutOptionsPageLeave
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_STARTMENU Application $STARTMENU_FOLDER
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "English"

; ---------- Shortcut options (custom page) ----------
Function ShortcutOptionsPage
  !insertmacro MUI_HEADER_TEXT "Shortcuts" "Choose where HS Browser shortcuts are created."
  nsDialogs::Create 1018
  Pop $Dialog
  ${If} $Dialog == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 24u "HS Browser will be installed to $INSTDIR. Pick your shortcuts below — the emerald HS icon will be used for all of them."
  Pop $0

  ${NSD_CreateCheckbox} 0 32u 100% 12u "Create a &desktop shortcut"
  Pop $CheckboxDesktop
  ${NSD_SetState} $CheckboxDesktop ${BST_CHECKED}

  ${NSD_CreateCheckbox} 0 50u 100% 12u "Create a &Start Menu shortcut"
  Pop $CheckboxStartMenu
  ${NSD_SetState} $CheckboxStartMenu ${BST_CHECKED}

  ; NOTE: "Launch HS Browser now" is offered by the Finish page itself
  ; (MUI_FINISHPAGE_RUN), so no extra launch checkbox is needed here.

  nsDialogs::Show
FunctionEnd

Function ShortcutOptionsPageLeave
  ${NSD_GetState} $CheckboxDesktop $CREATE_DESKTOP_SHORTCUT
  ${NSD_GetState} $CheckboxStartMenu $CREATE_STARTMENU_SHORTCUT
FunctionEnd

; ---------- Installation ----------
Section "HS Browser (required)" SEC_MAIN
  SectionIn RO
  SetOutPath "$INSTDIR"

  ; The packaged Electron app (produced by electron-builder --win).
  ; This folder MUST exist before compiling this script.
  File /r "..\dist\win-unpacked\*.*"

  ; Uninstaller
  WriteUninstaller "$INSTDIR\uninstall.exe"

  ; Start Menu shortcuts
  !insertmacro MUI_STARTMENU_WRITE_BEGIN Application
    ${If} $CREATE_STARTMENU_SHORTCUT == ${BST_CHECKED}
      CreateDirectory "$SMPROGRAMS\$STARTMENU_FOLDER"
      CreateShortcut "$SMPROGRAMS\$STARTMENU_FOLDER\HS Browser.lnk" "$INSTDIR\HS Browser.exe" "" "$INSTDIR\HS Browser.exe" 0
      CreateShortcut "$SMPROGRAMS\$STARTMENU_FOLDER\Uninstall HS Browser.lnk" "$INSTDIR\uninstall.exe" "" "$INSTDIR\uninstall.exe" 0
    ${EndIf}
  !insertmacro MUI_STARTMENU_WRITE_END

  ; Desktop shortcut
  ${If} $CREATE_DESKTOP_SHORTCUT == ${BST_CHECKED}
    CreateShortcut "$DESKTOP\HS Browser.lnk" "$INSTDIR\HS Browser.exe" "" "$INSTDIR\HS Browser.exe" 0
  ${EndIf}

  ; Registry: App Paths (so "HS Browser.exe" resolves from Run dialog)
  WriteRegStr HKLM "${PRODUCT_DIR_REGKEY}" "" "$INSTDIR\HS Browser.exe"
  WriteRegStr HKLM "${PRODUCT_DIR_REGKEY}" "Path" "$INSTDIR"

  ; Registry: Add/Remove Programs entry
  WriteRegStr   ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "DisplayName" "${PRODUCT_NAME} ${PRODUCT_VERSION}"
  WriteRegStr   ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "DisplayVersion" "${PRODUCT_VERSION}"
  WriteRegStr   ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "Publisher" "${PRODUCT_PUBLISHER}"
  WriteRegStr   ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "URLInfoAbout" "${PRODUCT_WEB_SITE}"
  WriteRegStr   ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "DisplayIcon" "$INSTDIR\HS Browser.exe"
  WriteRegStr   ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr   ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegStr   ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegDWORD ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "NoModify" 1
  WriteRegDWORD ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "NoRepair" 1
SectionEnd

Section -Post
  ; Remember the install folder for future installs
  WriteRegStr HKLM "${PRODUCT_DIR_REGKEY}" "" "$INSTDIR\HS Browser.exe"
SectionEnd

; ---------- Uninstaller ----------
Function un.onInit
  MessageBox MB_ICONQUESTION|MB_YESNO|MB_DEFBUTTON2 "Remove ${PRODUCT_NAME} and all of its files?" IDYES +2
  Abort
  ; Ask about profile data (kept in %APPDATA%\HS Browser by the app)
  MessageBox MB_ICONQUESTION|MB_YESNO|MB_DEFBUTTON2 "Also delete your HS Browser profile data in %APPDATA%\HS Browser?$\r$\n(This cannot be undone.)" IDYES +2
  StrCpy $DELETE_PROFILE_DATA "0"
  Goto +2
  StrCpy $DELETE_PROFILE_DATA "1"
FunctionEnd

Section Uninstall

  ; Shortcuts
  Delete "$DESKTOP\HS Browser.lnk"
  !insertmacro MUI_STARTMENU_GETFOLDER Application $STARTMENU_FOLDER
  Delete "$SMPROGRAMS\$STARTMENU_FOLDER\HS Browser.lnk"
  Delete "$SMPROGRAMS\$STARTMENU_FOLDER\Uninstall HS Browser.lnk"
  RMDir "$SMPROGRAMS\$STARTMENU_FOLDER"

  ; Installed files (incl. the uninstaller itself)
  RMDir /r "$INSTDIR"

  ; Optional profile data removal (only if the user said Yes)
  ${If} $DELETE_PROFILE_DATA == "1"
    RMDir /r "$APPDATA\HS Browser"
    RMDir /r "$LOCALAPPDATA\HS Browser"
  ${EndIf}

  ; Registry cleanup
  DeleteRegKey ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}"
  DeleteRegKey HKLM "${PRODUCT_DIR_REGKEY}"

  SetAutoClose true
SectionEnd
