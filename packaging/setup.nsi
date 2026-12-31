; The installer for one user, without admin rights. build.mjs runs this with /DFILES, /DLIST, /DVERSION, /DNUMBERS, /DICON and /DOUT.
; /DTRY makes one for tests, with /DTRYDATA instead of the folder with the user's chats and no start menu.
; Only /DTESTUPDATE on a disposable machine also uses the RunOnce key in a test.
;
; Two rules that everything here serves:
; - A working agent is never stopped. Setup asks the engine to stop, and it only does so when no agent works and nothing
;   is being merged. Otherwise setup waits until it is gone by itself.
; - Chats are only deleted when the user ticks the box. What Jetto moved aside before an agent could delete it has a box
;   of its own.
;
; Without windows: /S. To uninstall with the chats too: /DELETECHATS, and /DELETEHELD next to it for what was moved aside.
; Jetto's own updater starts it with /S /UPDATE /R /D=<folder>. /R starts Jetto after it, also when this didn't work and the
; old version is still there. /TRAY next to it: without a window, because it had none. With /UPDATE it leaves the reason in
; update\refused.txt when it changed nothing, and Jetto says it (REFUSED in apps/desktop/src/update.rs).
; Exit code 2: Windows is too old. 3: Jetto was still working, or its files were in use. 4: this version is older. 5: files couldn't be written. 6: folder conflict.
Unicode true
!ifdef TESTUPDATE
  ; These two disposable installers are unpacked many times in a single job.
  SetCompressor zlib
!else
  SetCompressor /SOLID lzma
  !ifdef ELECTRON
    SetCompressorDictSize 64
  !endif
!endif
ManifestDPIAware true
RequestExecutionLevel user
Name "Jetto"
OutFile "${OUT}"
BrandingText " "
AutoCloseWindow true
VIProductVersion "${NUMBERS}"
VIFileVersion "${NUMBERS}"
VIAddVersionKey ProductName "Jetto"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey FileDescription "Jetto setup"
VIAddVersionKey LegalCopyright "Apache-2.0"
!ifdef SIGN
  ; Signs the uninstaller while setup is made. See docs/RELEASE.md.
  !uninstfinalize '${SIGN} "%1"'
!endif

!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\Jetto"
InstallDir "$LOCALAPPDATA\Programs\Jetto"
!ifdef TRY
  !define DATA "${TRYDATA}"
!else
  ; The same folder as in crates/engine/src/place.rs.
  !define DATA "$LOCALAPPDATA\Jetto"
  InstallDirRegKey HKCU "${UNINSTALL}" "InstallLocation"
!endif
; Seconds to wait when there are no windows
!ifdef TRY
  !define PATIENCE 8
!else
  !define PATIENCE 120
!endif

!include MUI2.nsh
!include LogicLib.nsh
!include FileFunc.nsh
!include WordFunc.nsh
!include WinVer.nsh
!ifdef ELECTRON
  !include TextFunc.nsh
  !include StrFunc.nsh
  ${StrStr}
!endif
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"

Var Why         ; what still runs: "window", "engine" or nothing
Var LockWindow
Var LockEngine
Var Text
Var Box
Var Old         ; the version that is already here, or nothing
Var Older       ; 1 when this one is older than that
Var Restart     ; 1 when Jetto has to be started after this
Var Tray        ; " --tray" when that is without a window
Var Elsewhere   ; the user's own JETTO_DATA, or nothing
Var Update      ; 1 when Jetto's own updater started this
Var DeleteData
Var DeleteHeld  ; 1 when what was moved aside may go too
Var Held        ; how much that is, such as "3 things, 3.0 GB", or nothing
Var HeldBox
Var Left        ; what couldn't be deleted
Var Failed
Var Staging ; 1 only while unpacking over a verified install, before any swap
Var Unpacking ; "new" if setup made the program folder, "existing" if it was already there
Var StageCheck ; checking staging paths, or blocked and checking only the original files
Var Retry       ; the staging folders belong to setup, independently of the destination files
Var Accepted    ; one + or - for each file, in order, as approved by the last CheckDestination
Var WasHere
Var Conflict
Var Base
!ifdef ELECTRON
  Var FromTauri
  Var Record
  Var Manifest
  Var List
!endif
Var Tries       ; how often setup looked; every fifth time it asks the engine to stop
Var Reason      ; what the engine said when it didn't stop
Var Refused     ; why this update changes nothing, one word for Jetto

!define NEW "$INSTDIR\.jetto-new"
!define OLD "$INSTDIR\.jetto-old"
!ifdef ELECTRON
  ; A copy in the data folder can run even if Windows cannot load jetto.exe halfway through a swap.
  !define MEND "${DATA}\update\mend.exe"
  !define ONCE "Software\Microsoft\Windows\CurrentVersion\RunOnce"
  !define RESUME '"${MEND}" /S /UPDATE /MEND /D=$INSTDIR'
  Var Mending ; 1 during /MEND, "done" after the installation has been checked again
  !ifndef TRY
    !define RECOVERY
  !else ifdef TESTUPDATE
    !define RECOVERY
  !endif

  Function ForgetRunOnce
    !ifdef RECOVERY
      ReadRegStr $0 HKCU "${ONCE}" "!Jetto"
      ${If} $0 == '${RESUME}'
        DeleteRegValue HKCU "${ONCE}" "!Jetto"
      ${EndIf}
      ClearErrors
    !endif
  FunctionEnd
!endif

; ---- Is Jetto running? In setup and in the uninstaller ----

; The window and the engine each hold a lock on a file. Setup takes both, so neither can start halfway.
!macro TryLock file handle name
  ${If} $Why == ""
    StrCpy ${handle} -1
    ${If} ${FileExists} "${DATA}\*.*"
      System::Call 'kernel32::CreateFileW(w "${DATA}\${file}", i 0xC0000000, i 7, p 0, i 4, i 0x80, p 0) p .s'
      Pop ${handle}
      ${If} ${handle} <> -1
        System::Call 'kernel32::LockFile(p ${handle}, i 0, i 0, i -1, i -1) i .s'
        Pop $0
        ${If} $0 = 0
          StrCpy $Why "${name}"
        ${EndIf}
      ${Else}
        ; Another program may have opened the lock without sharing it.
        StrCpy $Why "lock"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; Windows doesn't let anyone write to a program that runs. This comes first, because it also sees an engine that keeps its
; data elsewhere, and because taking a lock every second could get in the way of a window that is just starting.
!macro InUse file name
  ${If} $Why == ""
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\${file}", i 0x40000000, i 7, p 0, i 3, i 0, p 0) p .s ?e'
    Pop $0
    Pop $1
    ${If} $1 <> -1
      System::Call 'kernel32::CloseHandle(p $1)'
    ${ElseIf} $0 = 32
      StrCpy $Why "${name}"
    ${ElseIf} $0 <> 2
    ${AndIf} $0 <> 3
      ; Only a missing file or folder means there is no program to check.
      StrCpy $Why "lock"
    ${EndIf}
  ${EndIf}
!macroend

; The engine finds its data the same way as setup. What setup starts later gets back what the user had: with JETTO_DATA,
; Jetto thinks that it's in a test.
!macro Data
  ReadEnvStr $Elsewhere "JETTO_DATA"
  System::Call 'kernel32::SetEnvironmentVariable(t "JETTO_DATA", t "${DATA}")'
!macroend
!macro DataBack
  ${If} $Elsewhere == ""
    System::Call 'kernel32::SetEnvironmentVariable(t "JETTO_DATA", p 0)'
  ${Else}
    System::Call 'kernel32::SetEnvironmentVariable(t "JETTO_DATA", t "$Elsewhere")'
  ${EndIf}
!macroend

; Back would lead to a page that was skipped.
!macro NoBack
  GetDlgItem $0 $HWNDPARENT 3
  ShowWindow $0 ${SW_HIDE}
!macroend

!macro Running un
  Function ${un}Release
    ${If} $LockWindow > 0
      System::Call 'kernel32::CloseHandle(p $LockWindow)'
    ${EndIf}
    ${If} $LockEngine > 0
      System::Call 'kernel32::CloseHandle(p $LockEngine)'
    ${EndIf}
    StrCpy $LockWindow 0
    StrCpy $LockEngine 0
  FunctionEnd

  ; Sets $Why. When nothing runs, the locks are ours until Release. An engine where no agent works is asked to stop.
  Function ${un}Look
    Call ${un}Check
    ${If} $Why == "engine"
      IntOp $0 $Tries % 5
      IntOp $Tries $Tries + 1
      ${If} $0 = 0
      ${AndIf} ${FileExists} "$INSTDIR\jetto-engine.exe"
        !insertmacro Data
        nsExec::ExecToStack '"$INSTDIR\jetto-engine.exe" --stop'
        !insertmacro DataBack
        Pop $0
        Pop $Reason
        ${If} $0 == 0
          StrCpy $Reason ""
          Call ${un}Check
        ${EndIf}
      ${EndIf}
    ${EndIf}
  FunctionEnd

  Function ${un}Check
    Call ${un}Release
    StrCpy $Why ""
    !insertmacro InUse "jetto.exe" "window"
    !insertmacro InUse "jetto-engine.exe" "engine"
    ; It writes down what is said in the window, and ends with it.
    !insertmacro InUse "jetto-dictation.exe" "window"
    !insertmacro TryLock "window.lock" $LockWindow "window"
    !insertmacro TryLock "engine.lock" $LockEngine "engine"
    ${If} $Why != ""
      ; The user must be able to open Jetto, because an agent may wait for an answer.
      Call ${un}Release
    ${EndIf}
  FunctionEnd

  Function ${un}WaitPage
    !if "${un}" == ""
      Call CheckDestination
    !endif
    Call ${un}Look
    ${If} $Why == ""
      Abort ; nothing to wait for, so this page is skipped
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Waiting for Jetto" "No agent is stopped, and nothing has changed yet."
    nsDialogs::Create 1018
    Pop $0
    ${NSD_CreateLabel} 0 0 100% 100% ""
    Pop $Text
    Call ${un}Say
    !insertmacro NoBack
    GetDlgItem $0 $HWNDPARENT 1
    EnableWindow $0 0
    ${NSD_CreateTimer} ${un}Tick 1000
    nsDialogs::Show
  FunctionEnd

  Function ${un}Say
    ${If} $Why == "lock"
      ${NSD_SetText} $Text "Setup can't check whether Jetto is still working. Close other programs using its files or choose Cancel and try again later."
    ${ElseIf} $Why == "window"
      ${NSD_SetText} $Text "Jetto is still open. Click its icon in the tray, next to the clock, and choose Quit. Then this goes on by itself.$\r$\n$\r$\nClosing the window isn't enough: it only hides it, so that agents can go on.$\r$\n$\r$\nChoose Cancel to do this another time."
    ${Else}
      ${NSD_SetText} $Text "Jetto's engine is still running, because an agent is working or waits for your answer.$\r$\n$Reason$\r$\n$\r$\nThis goes on by itself when it's done. You can open Jetto to see it, or stop the agent there.$\r$\n$\r$\nChoose Cancel to do this another time."
    ${EndIf}
  FunctionEnd

  Function ${un}Tick
    Push $Why
    Call ${un}Look
    Pop $0
    ${If} $Why == ""
      ${NSD_KillTimer} ${un}Tick
      GetDlgItem $0 $HWNDPARENT 1
      EnableWindow $0 1
      SendMessage $HWNDPARENT 0x408 1 0 ; the next page
    ${ElseIf} $Why != $0
      Call ${un}Say
    ${EndIf}
  FunctionEnd

  ; Without windows there is nobody to ask. It waits two minutes, then gives up and changes nothing.
  Function ${un}WaitSilently
    StrCpy $2 0
    ${Do}
      Call ${un}Look
      ${If} $Why == ""
        ${ExitDo}
      ${EndIf}
      ${If} $2 >= ${PATIENCE}
        !if "${un}" == ""
          ; Also when a file can't be looked at. A Jetto that still runs keeps window.lock, and then a second one
          ; only shows the first, so this never starts two.
          ${If} $Why == "lock"
            !insertmacro Tell "locked"
          ${Else}
            !insertmacro Tell "busy"
          ${EndIf}
          Call Again
        !endif
        SetErrorLevel 3
        Quit
      ${EndIf}
      Sleep 1000
      IntOp $2 $2 + 1
    ${Loop}
  FunctionEnd
!macroend
; Before Jetto is started again, because it reads this right away.
!macro Tell why
  StrCpy $Refused "${why}"
  Call TellWhy
!macroend
Function TellWhy
  !ifdef RECOVERY
    ; RunOnce starts without /R, but a click may have handed off to it while it was working.
    ${If} $Mending = 1
      Call DropSetupLock
      ${If} $Restart = 1
      ${AndIf} ${Silent}
        StrCpy $Restart 0
        !ifdef TESTUPDATE
          Push $0
          FileOpen $0 "${DATA}\update\restore-failed" w
          FileClose $0
          Pop $0
        !else
          MessageBox MB_ICONSTOP "Jetto couldn't finish restoring the previous version. Close any programs using its files and open Jetto again."
        !endif
      ${EndIf}
    ${EndIf}
  !endif
  ${If} $Update = 1
  ${AndIf} ${FileExists} "${DATA}\update\*.*"
    Push $0
    ClearErrors
    FileOpen $0 "${DATA}\update\refused.txt" w
    ${IfNot} ${Errors}
      FileWrite $0 $Refused
      FileClose $0
    ${EndIf}
    ClearErrors
    Pop $0
  ${EndIf}
FunctionEnd
; In a test it's the fake agent that comes back.
!ifdef TRY
  !define START '"$INSTDIR\jetto.exe" --fake'
!else
  !define START '"$INSTDIR\jetto.exe"'
!endif
!ifdef RECOVERY
  !define WORKING "${DATA}\update\working.lock"
  !define OPEN "${DATA}\update\open"
  !define OPEN_TRAY "${DATA}\update\open-tray"
  Var SetupLock
  Var SavedSetup

  ; A start that waits inside jetto.exe would itself keep the last file in use. It leaves us the request to reopen.
  Function DropSetupLock
    ${If} $SetupLock > 0
      System::Call 'kernel32::CloseHandle(p $SetupLock)'
      StrCpy $SetupLock 0
      ; Separate names let a click win even if a quiet start arrives last.
      System::Call 'kernel32::DeleteFileW(w "${OPEN_TRAY}") i .r0'
      ${If} $0 <> 0
      ${AndIf} $Restart != 1
        StrCpy $Restart 1
        StrCpy $Tray " --tray"
      ${EndIf}
      System::Call 'kernel32::DeleteFileW(w "${OPEN}") i .r0'
      ${If} $0 <> 0
        StrCpy $Restart 1
        StrCpy $Tray ""
      ${EndIf}
    ${EndIf}
  FunctionEnd
!endif
Function Again
  !ifdef RECOVERY
    Call DropSetupLock
  !endif
  !ifdef ELECTRON
    ; A failed repair must not reopen the window. If only cleanup remains, skip repair for this start alone.
    ${If} $Mending = 1
      Return
    ${ElseIf} $Mending == "done"
    ${AndIf} ${FileExists} "${NEW}\installing"
      StrCpy $Tray "$Tray --cleanup-pending"
    ${EndIf}
  !endif
  ${If} $Restart = 1
  ${AndIf} ${FileExists} "$INSTDIR\jetto.exe"
    Exec '${START}$Tray'
  ${EndIf}
FunctionEnd
; Setup can discover a conflict before the updater even decides to quit.
; A tray restart during that interval sees the existing window and exits.
; Only wait for the window. A refused update must not stop an engine.
Function WaitForWindow
  StrCpy $2 0
  ${Do}
    StrCpy $Why ""
    !insertmacro TryLock "window.lock" $LockWindow "window"
    Call Release
    ${If} $Why == ""
    ${OrIf} $2 >= ${PATIENCE}
      Return
    ${EndIf}
    Sleep 1000
    IntOp $2 $2 + 1
  ${Loop}
FunctionEnd
; A refusal at the very start, with $Refused. The updater starts setup before its own window is gone, and a second Jetto
; ends at once while the first one is there.
Function GiveUp
  Call CheckDestination
  Call TellWhy
  ${If} $Restart = 1
    Call WaitForWindow
  ${EndIf}
  Call Again
FunctionEnd
!insertmacro Running ""
!insertmacro Running "un."

; ---- Setup ----

Page custom StartPage
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipFolder
!define MUI_PAGE_CUSTOMFUNCTION_SHOW ShowFolder
!define MUI_DIRECTORYPAGE_TEXT_TOP "Jetto is installed here, only for you. The suggested folder is fine. If you choose another one, take one that only you can change. Your chats are kept in ${DATA}."
!insertmacro MUI_PAGE_DIRECTORY
; It counts only files of the section itself, and Unpack is a function: it said "Space required: 0.0 KB".
SpaceTexts none
Page custom WaitPage
!insertmacro MUI_PAGE_INSTFILES
Page custom DonePage DoneLeave

UninstPage custom un.AskPage un.AskLeave
UninstPage custom un.WaitPage
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE English

!ifdef TRY
  Var Cut
  !ifdef TESTUPDATE
    Var PauseAt
    Function PauseHere
      Push $0
      Push $1
      FileOpen $0 "${DATA}\update\paused" w
      FileClose $0
      StrCpy $1 0
      ${DoWhile} ${FileExists} "${DATA}\update\paused"
        Sleep 50
        IntOp $1 $1 + 1
        ${If} $1 > 1200
          SetErrorLevel 89
          Quit
        ${EndIf}
      ${Loop}
      Pop $1
      Pop $0
    FunctionEnd
  !endif
!endif
!macro Cut point
  !ifdef TRY
    !ifdef TESTUPDATE
      ${If} $Failed = 0
      ${AndIf} $PauseAt == "${point}"
        Call PauseHere
      ${EndIf}
    !endif
    ${If} $Failed = 0
    ${AndIf} $Cut == "${point}"
      SetErrorLevel 88
      Quit
    ${EndIf}
  !endif
!macroend

Function .onInit
  !ifdef TRY
    ReadEnvStr $Cut "JETTO_TEST_CUT_AFTER"
    !ifdef TESTUPDATE
      ReadEnvStr $PauseAt "JETTO_TEST_PAUSE_AFTER"
    !endif
  !endif
  SetRegView 64
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/UPDATE" $1
  ${IfNot} ${Errors}
    StrCpy $Update 1
  ${EndIf}
  ClearErrors
  ${GetOptions} $0 "/R" $1
  ${IfNot} ${Errors}
    StrCpy $Restart 1
  ${EndIf}
  ClearErrors
  ${GetOptions} $0 "/TRAY" $1
  ${IfNot} ${Errors}
    StrCpy $Tray " --tray"
  ${EndIf}
  !ifdef ELECTRON
    ClearErrors
    ${GetOptions} $0 "/MEND" $1
    ${IfNot} ${Errors}
    ${AndIf} $Update = 1
    ${AndIf} ${Silent}
      StrCpy $Mending 1
      !ifdef RECOVERY
        ; RunOnce and a click can arrive together. Take the lock before reading files the other may remove.
        ${If} $Restart = 1
        ${OrIf} ${FileExists} "${NEW}\installing"
          Call TakeSetupLock
        ${EndIf}
      !endif
      ; RunOnce can outlive a completed setup. Don't even ask a running engine to stop.
      ${IfNot} ${FileExists} "${NEW}\installing"
        Call ForgetRunOnce
        ${If} $Restart = 1
          Call CheckDestination
        ${EndIf}
        StrCpy $Mending "done"
        Call Again
        SetErrorLevel 0
        Quit
      ${EndIf}
      Return
    ${EndIf}
  !endif
  ${IfNot} ${AtLeastWin10}
  ${OrIfNot} ${AtLeastBuild} 17763
    MessageBox MB_ICONSTOP "Jetto needs Windows 10 version 1809 or newer." /SD IDOK
    ${If} $Update = 1
      StrCpy $Refused "windows"
      Call GiveUp
    ${EndIf}
    SetErrorLevel 2
    Quit
  ${EndIf}

  ClearErrors
  GetDLLVersion "$INSTDIR\jetto.exe" $0 $1
  ${IfNot} ${Errors}
    IntOp $2 $0 >> 16
    IntOp $3 $0 & 0xFFFF
    IntOp $4 $1 >> 16
    IntOp $5 $1 & 0xFFFF
    StrCpy $Old "$2.$3.$4"
    ${VersionCompare} "$Old.$5" "${NUMBERS}" $0
    ${If} $0 = 1
      StrCpy $Older 1
    ${EndIf}
  ${EndIf}
  ; Only an interactive install may go back. Older versions can lack security fixes
  ; and may be unable to open the newer data format.
  ${If} $Older = 1
    ${If} ${Silent}
    ${OrIf} $Update = 1
      StrCpy $Refused "older"
      Call GiveUp
      SetErrorLevel 4
      Quit
    ${EndIf}
  ${EndIf}

  !ifndef ELECTRON
    SetRegView 32
    ReadRegStr $0 HKLM "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
    ${If} $0 == ""
      ReadRegStr $0 HKCU "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
    ${EndIf}
    SetRegView 64
    ${If} $0 == ""
    ${OrIf} $0 == "0.0.0.0"
      MessageBox MB_YESNO|MB_ICONINFORMATION "Jetto draws its window with WebView2 from Microsoft, and this computer doesn't have it.$\r$\n$\r$\nOpen Microsoft's page to get it? Jetto can be installed first." /SD IDNO IDNO +2
      ExecShell open "https://developer.microsoft.com/microsoft-edge/webview2/consumer/"
    ${EndIf}
  !endif
FunctionEnd

; Programs and chats in one folder would make uninstalling dangerous.
Function .onVerifyInstDir
  ${If} $INSTDIR == "${DATA}"
    Abort
  ${EndIf}
FunctionEnd

Function StartPage
  ${If} $Old == ""
  ${OrIf} $Update = 1
    Abort
  ${EndIf}
  ${If} $Older = 1
    !insertmacro MUI_HEADER_TEXT "Go back to Jetto ${VERSION}?" "You have the newer version $Old."
    StrCpy $0 "This older version may not open any of your chats. Setup leaves your data in place.$\r$\n$\r$\nBefore going back, quit Jetto and back up the entire Jetto data folder. If your chats won't open, reinstall the newer version ($Old)."
  ${Else}
    !insertmacro MUI_HEADER_TEXT "Update Jetto to ${VERSION}" "You have version $Old."
    StrCpy $0 "Your chats and tasks stay where they are. If an agent is working, setup waits for it."
  ${EndIf}
  nsDialogs::Create 1018
  Pop $1
  ${NSD_CreateLabel} 0 0 100% 100% $0
  Pop $Text
  nsDialogs::Show
FunctionEnd

Function SkipFolder
  ${If} $Old != ""
    Abort
  ${EndIf}
FunctionEnd

Function ShowFolder
  !insertmacro NoBack
FunctionEnd

; Each sets $R0 to a relative name and calls one function. jetto.exe is last, as in update/mend.rs.
!include "${LIST}"

; Check the parents as well as the file itself. A folder may have become a junction since installation.
!macro RemoveFile un root
  Function ${un}RemoveFile
    ${GetParent} "$R0" $R1
    ${DoWhile} $R1 != ""
      System::Call 'kernel32::GetFileAttributesW(w "${root}\$R1") i .r0'
      IntOp $0 $0 & 0x410
      ${If} $0 <> 0x10
        Return
      ${EndIf}
      ${GetParent} "$R1" $R1
    ${Loop}
    ; DeleteFile takes a literal name, even when a list on disk was changed.
    System::Call 'kernel32::DeleteFileW(w "${root}\$R0") i .r0'
    ${GetParent} "$R0" $R1
    ${DoWhile} $R1 != ""
      RMDir "${root}\$R1"
      ${GetParent} "$R1" $R1
    ${Loop}
  FunctionEnd
!macroend
!insertmacro RemoveFile "un." "$INSTDIR"

!ifdef ELECTRON
  !insertmacro RemoveFile "" "$Base"

  !define RECORD "${NEW}\.record"
  !define BACKED "${NEW}\.backed"
  !define UNDONE "${NEW}\.undone"
  !define WINDOW "${NEW}\.window"

  !macro RemoveWindowAt point
    !ifdef TRY
      ReadEnvStr $0 "JETTO_TEST_REMOVE_WINDOW"
      StrCmp $0 "${point}" 0 +2
      Delete "${WINDOW}"
      ClearErrors
    !endif
  !macroend

  ; Missing is normal for Tauri. Reject foreign headings and links before changing anything.
  Function OpenList
    StrCpy $List ""
    System::Call 'kernel32::GetFileAttributesW(w "$Manifest") i .r0 ?e'
    Pop $1
    ${If} $0 = -1
      ${If} $Manifest == "${RECORD}"
        IfFileExists "${BACKED}" bad
      ${EndIf}
      StrCmp $1 2 done
      StrCmp $1 3 done bad
    ${EndIf}
    IntOp $0 $0 & 0x410
    StrCmp $0 0 0 bad
    ClearErrors
    FileOpen $List "$Manifest" r
    IfErrors bad
    FileRead $List $0
    ${TrimNewLines} $0 $0
    ${If} $Manifest == "${RECORD}"
      StrCmpS $0 "Jetto setup 1" done
    ${Else}
      StrCmpS $0 "${HEADING}" done
    ${EndIf}
    FileClose $List
    bad:
      StrCpy $List ""
      StrCpy $Conflict 1
      StrCpy $Failed 1
    done:
  FunctionEnd

  Function Listed
    StrCpy $Manifest "$INSTDIR\${INVENTORY}"
    ${If} $Retry = 1
    ${AndIf} ${FileExists} "${RECORD}"
      StrCpy $Manifest "${RECORD}"
    ${EndIf}
    Call OpenList
    StrCmp $List "" unknown
    next:
      ClearErrors
      FileRead $List $1
      IfErrors end
      ${TrimNewLines} $1 $1
      StrCmp $Manifest "${RECORD}" 0 +2
      StrCpy $1 $1 "" 1
      StrCmp $1 $R0 0 next
      FileClose $List
      Return
    end:
      FileClose $List
    unknown:
      StrCpy $Conflict 1
  FunctionEnd

  ; Only relative names the packer can write. No parent, stream, wildcard or staging name.
  Function VisitName
    StrCmp $R0 "installing" skip
    StrCmp $R0 "copy" skip
    StrLen $0 "$R0"
    StrLen $1 "${NEW}\"
    IntOp $0 $0 + $1
    IntCmp $0 ${NSIS_MAX_STRLEN} skip 0 skip
    ${StrStr} $0 "$R0" ".."
    StrCmp $0 "" 0 skip
    StrCpy $0 0
    StrCpy $1 "\"
    loop:
      StrCpy $2 "$R0" 1 $0
      StrCmp $2 "" end
      ${If} $2 == "\"
        StrCmp $1 "\" skip
        StrCmp $1 "." skip
      ${Else}
        ${If} $1 == "\"
          StrCmp $2 "." skip
        ${EndIf}
        ${StrStr} $3 "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-." "$2"
        StrCmp $3 "" skip
      ${EndIf}
      StrCpy $1 $2
      IntOp $0 $0 + 1
      Goto loop
    end:
      StrCmp $1 "\" skip
      StrCmp $1 "." skip
      Call $R3
    skip:
  FunctionEnd

  !macro Visit path how
    StrCpy $Manifest "${path}"
    GetFunctionAddress $R3 ${how}
    Call VisitList
  !macroend
  Function VisitList
    Call OpenList
    StrCmp $List "" done
    next:
      ClearErrors
      FileRead $List $R0
      IfErrors end
      ; Stop at a line that may be only part of a name.
      StrLen $0 "$R0"
      IntOp $0 $0 + 1
      IntCmp $0 ${NSIS_MAX_STRLEN} end 0 end
      ${TrimNewLines} $R0 $R0
      ${If} $Manifest == "${RECORD}"
        StrCpy $WasHere $R0 1
        StrCpy $R0 $R0 "" 1
      ${EndIf}
      Call VisitName
      Goto next
    end:
      FileClose $List
    done:
  FunctionEnd
!endif

; Reject name collisions before even asking an existing engine to stop. Check silent /D installs too.
Function CheckName
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\$R0") i .r0 ?e'
  Pop $1
  ${If} $0 <> -1
    IntOp $1 $0 & 0x410 ; reparse point or directory
    ${If} $1 <> 0
      Goto conflict
    ${EndIf}
    ${If} $9 = 0
      ${If} $Retry = 0
      ${OrIf} ${FileExists} "${NEW}\$R0"
        Goto conflict
      ${EndIf}
      Call CheckMoved
      IfErrors conflict
    !ifdef ELECTRON
    ${ElseIf} $FromTauri = 0
      Call Listed
    !endif
    ${EndIf}
    StrCpy $Accepted "$Accepted+"
  ${ElseIf} $1 <> 2
  ${AndIf} $1 <> 3
    Goto conflict
  ${Else}
    StrCpy $Accepted "$Accepted-"
  ${EndIf}
  Return
  conflict:
    StrCpy $Conflict 1
FunctionEnd

!macro CheckDirectory path
  System::Call 'kernel32::GetFileAttributesW(w "${path}") i .r0 ?e'
  Pop $1
  ${If} $0 = -1
    ${If} $1 <> 2
    ${AndIf} $1 <> 3
      Goto conflict
    ${EndIf}
  ${Else}
    IntOp $1 $0 & 0x410
    ${If} $1 <> 0x10
      Goto conflict
    ${EndIf}
  ${EndIf}
!macroend

!macro CheckFolder dir
  !insertmacro CheckDirectory "$INSTDIR\${dir}"
  ${If} $Retry = 1
    !insertmacro CheckDirectory "${NEW}\${dir}"
    !insertmacro CheckDirectory "${OLD}\${dir}"
  ${EndIf}
!macroend

!ifdef ELECTRON
  ; A previous package may have directories absent from the current one.
  Function CheckPath
    !insertmacro IfCurrent done
    ${GetParent} "$R0" $R1
    ${DoWhile} $R1 != ""
      !insertmacro CheckFolder "$R1"
      ${GetParent} "$R1" $R1
    ${Loop}
    Return
    conflict:
      StrCpy $Conflict 1
    done:
  FunctionEnd
!endif

!macro CheckStage dir
  !insertmacro CheckDirectory "${dir}"
  ${If} $0 <> -1
    StrCpy $Retry 1
  ${EndIf}
!macroend
; NSIS may return an empty name for a folder that does not exist yet.
; Resolve those paths without creating either directory.
!macro ResolveFolder source reg
  GetFullPathName $${reg} "${source}"
  ${If} $${reg} == ""
    System::Call 'kernel32::GetFullPathNameW(w "${source}", i ${NSIS_MAX_STRLEN}, w .r${reg}, p 0) i .r4'
    ${If} $4 = 0
    ${OrIf} $4 >= ${NSIS_MAX_STRLEN}
    ${OrIf} $${reg} == ""
      Goto conflict
    ${EndIf}
  ${EndIf}
!macroend
Function CheckDestination
  StrCpy $StageCheck ""
  !insertmacro ResolveFolder "$INSTDIR" 0
  !insertmacro ResolveFolder "${DATA}" 1
  StrLen $2 "$1\"
  StrCpy $3 "$0\" $2
  ${If} $3 == "$1\"
    Goto conflict
  ${EndIf}
  StrCpy $Retry 0
  StrCpy $StageCheck "checking"
  !insertmacro CheckStage "${NEW}"
  !insertmacro CheckStage "${OLD}"
  !ifdef ELECTRON
    ; Just before writing the marker or just after deleting it, both here and in mend.rs.
    ${If} $Retry = 1
    ${AndIf} $0 = -1
      System::Call 'shlwapi::PathIsDirectoryEmptyW(w "${NEW}") i .r0'
      StrCmp $0 0 +2
      StrCpy $Retry 0
    ${EndIf}
  !endif
  ${If} $Retry = 1
    ; Check ownership before inspecting any files under either directory.
    System::Call 'kernel32::GetFileAttributesW(w "${NEW}\installing") i .r0'
    IntOp $0 $0 & 0x410
    StrCmp $0 0 0 conflict
    ClearErrors
    FileOpen $0 "${NEW}\installing" r
    IfErrors conflict
    FileSeek $0 0 END $2
    FileSeek $0 0 SET
    FileRead $0 $1
    FileClose $0
    StrCmp $2 11 0 conflict
    StrCmpS $1 "Jetto setup" 0 conflict
  ${EndIf}
  StrCpy $StageCheck ""
  identify:
  !insertmacro Folders CheckFolder
  !ifdef ELECTRON
    StrCpy $Conflict 0
    ${If} $Retry = 1
      ; Check the inventories for conflicts too. Only the record directs recovery.
      !insertmacro Visit "${RECORD}" CheckPath
      !insertmacro Visit "$INSTDIR\${INVENTORY}" CheckPath
      ${If} ${FileExists} "${BACKED}"
        !insertmacro Visit "${NEW}\${INVENTORY}" CheckPath
        !insertmacro Visit "${OLD}\${INVENTORY}" CheckPath
      ${EndIf}
    ${Else}
      StrCpy $Manifest "$INSTDIR\${INVENTORY}"
      Call OpenList
      StrCmp $List "" +2
      FileClose $List
    ${EndIf}
    StrCmp $Conflict 1 conflict
  !endif
  ; A marker only identifies the staging folders. Establish ownership of the
  ; destination independently, even on a retry.
  StrCpy $9 0
  ; A previous setup may have stopped before moving the last executable into place.
  ${If} ${FileExists} "$INSTDIR\uninstall.exe"
  ${AndIf} ${FileExists} "$INSTDIR\jetto-engine.exe"
    ClearErrors
    GetDLLVersion "$INSTDIR\jetto.exe" $0 $1
    ${If} ${Errors}
    ${AndIf} $Retry = 1
      ClearErrors
      GetDLLVersion "${OLD}\jetto.exe" $0 $1
    ${EndIf}
    ${IfNot} ${Errors}
      ; A version number alone also matches unrelated programs. Our NSIS uninstaller
      ; carries this English Unicode product resource. Read it without running it.
      StrCpy $2 "$INSTDIR\uninstall.exe"
      System::Call 'version::GetFileVersionInfoSizeW(w r2, p 0) i .r3'
      ${If} $3 > 0
        System::Alloc $3
        Pop $4
        ${If} $4 <> 0
          System::Call 'version::GetFileVersionInfoW(w r2, i 0, i r3, p r4) i .r5'
          ${If} $5 <> 0
            System::Call 'version::VerQueryValueW(p r4, w "\StringFileInfo\040904b0\ProductName", *p .r6, *i .r7) i .r5'
            ${If} $5 <> 0
            ${AndIf} $7 = 6
              System::Call '*$6(&w6 .r8)'
              ${If} $8 == "Jetto"
                StrCpy $9 1
              ${EndIf}
            ${EndIf}
          ${EndIf}
          System::Free $4
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
  !ifdef ELECTRON
    ; /MEND only restores an identified installation. CheckMoved would unpack a first install.
    ${If} $Mending = 1
    ${AndIf} $9 = 0
      Goto conflict
    ${EndIf}
  !endif
  ${If} $9 = 0
  ${AndIf} $Retry = 1
    ; A first install has no originals to put back. Don't restore files over
    ; a destination we couldn't identify as a previous installation.
    FindFirst $0 $1 "${OLD}\*.*"
    ${DoWhile} $1 != ""
      ${If} $1 != "."
      ${AndIf} $1 != ".."
        FindClose $0
        Goto conflict
      ${EndIf}
      FindNext $0 $1
    ${Loop}
    FindClose $0
  ${EndIf}
  StrCpy $Conflict 0
  StrCpy $Accepted ""
  !insertmacro Each CheckName
  ${If} $Conflict = 1
    Goto conflict
  ${EndIf}
  ${If} $StageCheck == "blocked"
    ${If} $9 = 1
    ${AndIf} ${FileExists} "$INSTDIR\LICENSE.txt"
    ${AndIf} ${FileExists} "$INSTDIR\third-party.txt"
      !insertmacro Tell "folder"
      Call Again
    ${EndIf}
    Goto conflict
  ${EndIf}
  Return
  conflict:
    Call Release
    ; A staging conflict alone may leave a complete install. Never run an
    ; unverified destination or one that might still need its backup.
    ${If} $StageCheck == "checking"
    ${AndIf} $Restart = 1
    ${AndIf} $Update = 1
      Call WaitForWindow
    ${Else}
      Goto refused
    ${EndIf}
    ${If} $Why == ""
      System::Call 'kernel32::GetFileAttributesW(w "${OLD}") i .r0 ?e'
      Pop $1
      ${If} $0 = -1
      ${AndIf} $1 = 2
        StrCpy $StageCheck "blocked"
        StrCpy $Retry 0
        Goto identify
      ${EndIf}
    ${EndIf}
    refused:
    !insertmacro Tell "folder"
    MessageBox MB_ICONSTOP "Jetto can't use this folder without risking other files. Run setup again and choose an empty private folder." /SD IDOK
    SetErrorLevel 6
    Quit
FunctionEnd

Function Unpack
  StrCpy $Base "$OUTDIR"
  File "${FILES}\jetto.exe"
  !insertmacro UnpackFiles
  !ifdef TRY
    ReadEnvStr $0 "JETTO_TEST_ABORT_UNPACK"
    ${If} $0 == "1"
      Abort
    ${EndIf}
    ClearErrors
  !endif
  WriteUninstaller "$OUTDIR\uninstall.exe"
FunctionEnd

; A first install interrupted during the swap can already have moved files.
; Compare the bytes without running anything in the destination.
Function CheckMoved
  ClearErrors
  IfFileExists "${NEW}\jetto.exe" 0 failed
  InitPluginsDir
  ${IfNot} ${FileExists} "$PLUGINSDIR\payload\jetto.exe"
    SetOutPath "$PLUGINSDIR\payload"
    IfErrors failed
    Call Unpack
    IfErrors failed
  ${EndIf}
  StrCpy $1 "$PLUGINSDIR\payload\$R0"
  !ifdef ELECTRON
    ; The two generated files depend on the exact set of names in the interrupted setup.
    ${If} $R0 == "uninstall.exe"
    ${OrIf} $R0 == "${INVENTORY}"
      StrCpy $1 "${NEW}\.$R0"
      System::Call 'kernel32::GetFileAttributesW(w r1) i .r0'
      IntOp $0 $0 & 0x410
      StrCmp $0 0 0 failed
    ${EndIf}
  !endif
  FileOpen $0 "$1" r
  IfErrors failed
  FileOpen $1 "$INSTDIR\$R0" r
  ${If} ${Errors}
    FileClose $0
    SetErrors
    Return
  ${EndIf}
  System::Alloc 65536
  Pop $2
  System::Alloc 65536
  Pop $3
  StrCpy $7 0
  ${DoWhile} $2 <> 0
    ${If} $3 = 0
      ${ExitDo}
    ${EndIf}
    System::Call 'kernel32::ReadFile(p r0, p r2, i 65536, *i .r4, p 0) i .r6'
    ${If} $6 = 0
      ${ExitDo}
    ${EndIf}
    System::Call 'kernel32::ReadFile(p r1, p r3, i 65536, *i .r5, p 0) i .r6'
    ${If} $6 = 0
    ${OrIf} $4 <> $5
      ${ExitDo}
    ${EndIf}
    ${If} $4 = 0
      StrCpy $7 1
      ${ExitDo}
    ${EndIf}
    System::Call 'msvcrt::memcmp(p r2, p r3, i r4) i .r6 ?c'
    ${If} $6 <> 0
      ${ExitDo}
    ${EndIf}
  ${Loop}
  System::Free $2
  System::Free $3
  FileClose $0
  FileClose $1
  StrCmp $7 1 done
  failed:
    SetErrors
  done:
FunctionEnd
; Asking for ${Errors} also clears it, so a failure is kept in $Failed.
!macro Failure
  ${If} ${Errors}
    StrCpy $Failed 1
  ${EndIf}
!macroend
; In one go in place of what is there: at no moment is the file gone. A virus scanner can have it open for a moment.
!macro Move from to flags
  StrCpy $1 0
  ${Do}
    System::Call 'kernel32::MoveFileExW(w "${from}", w "${to}", i ${flags}) i .r0'
    IntOp $1 $1 + 1
    ${If} $0 <> 0
    ${OrIf} $1 > 20
      ${ExitDo}
    ${EndIf}
    Sleep 100
  ${Loop}
  ${If} $0 = 0
    StrCpy $Failed 1
  ${EndIf}
!macroend
!ifdef ELECTRON
  !ifdef RECOVERY
    ; This handle, unlike window.lock and engine.lock, stays open while we wait for the old programs to leave.
    Function TakeSetupLock
      StrCmp $Mending 1 +2
      StrCmp $9 1 0 done
      StrCmp $SetupLock "" 0 done
      !insertmacro CheckDirectory "${DATA}"
      !insertmacro CheckDirectory "${DATA}\update"
      ClearErrors
      CreateDirectory "${DATA}\update"
      IfErrors conflict
      ; OPEN_ALWAYS, no sharing, FILE_FLAG_DELETE_ON_CLOSE. A killed setup cannot leave the lock held.
      retry:
      System::Call 'kernel32::CreateFileW(w "${WORKING}", i 0xC0000000, i 0, p 0, i 4, i 0x04000080, p 0) p .s ?e'
      Pop $0
      Pop $SetupLock
      StrCmp $SetupLock -1 0 done
      StrCmp $0 32 0 conflict
      StrCmp $Mending 1 0 busy
      ${If} $Restart = 1
        StrCpy $1 "${OPEN}"
        StrCmp $Tray "" +2
        StrCpy $1 "${OPEN_TRAY}"
        ClearErrors
        FileOpen $0 "$1" a
        IfErrors conflict
        FileClose $0
        ; As in askToOpen, whoever removes the request after the lock disappears owns the start.
        ${IfNot} ${FileExists} "${WORKING}"
          System::Call 'kernel32::DeleteFileW(w "$1") i .r0'
          StrCmp $0 0 0 retry
        ${EndIf}
      ${EndIf}
      SetErrorLevel 0
      Quit
      done:
        Return
      busy:
        StrCpy $Why "setup"
        Goto refused
      conflict:
        StrCpy $Why "lock"
      refused:
        Call Release
        !insertmacro Tell "locked"
        Call Again
        SetErrorLevel 3
        ${If} $Why == "setup"
          MessageBox MB_ICONSTOP "Another Jetto setup is running. Wait until it finishes and run setup again." /SD IDOK
        ${Else}
          MessageBox MB_ICONSTOP "Setup can't check whether Jetto is still working. Close other programs using its files and run setup again." /SD IDOK
        ${EndIf}
        Quit
    FunctionEnd

    ; Make the copy available as soon as the marker can be found, including during extraction.
    Function KeepSetup
      Delete "${DATA}\update\mend.part"
      System::Call 'kernel32::CopyFileW(w "$EXEPATH", w "${DATA}\update\mend.part", i 1) i .r0'
      StrCmp $0 0 conflict
      !insertmacro Move "${DATA}\update\mend.part" "${MEND}" 9
      StrCmp $Failed 1 +2
      StrCpy $SavedSetup 1
      Return
      conflict:
        StrCpy $Failed 1
    FunctionEnd

    ; From the first move on, the next start may never reach the script of the window.
    Function AtSignIn
      StrLen $0 '${RESUME}'
      ${If} $0 <= 260
        ClearErrors
        WriteRegStr HKCU "${ONCE}" "!Jetto" '${RESUME}'
        IfErrors failed
        ; KEY_QUERY_VALUE in the same 64-bit view. The default delayed write can outlive the first swap.
        System::Call 'advapi32::RegOpenKeyExW(p 0x80000001, w "${ONCE}", i 0, i 0x101, *p .r1) i .r0'
        StrCmp $0 0 0 failed
        StrCpy $2 $1
        !ifdef TESTUPDATE
          ReadEnvStr $0 "JETTO_TEST_FAIL_FLUSH"
          StrCmp $0 1 0 +2
          StrCpy $2 0
        !endif
        System::Call 'advapi32::RegFlushKey(p r2) i .r0'
        System::Call 'advapi32::RegCloseKey(p r1)'
        StrCmp $0 0 0 failed
      ${EndIf}
      Return
      failed:
        StrCpy $Failed 1
    FunctionEnd
  !endif

  ; + was present, - is new, ! retires only after the window has moved.
  Function RecordOld
    !insertmacro IfCurrent skip
    StrCpy $WasHere "!"
    Call RecordName
    skip:
  FunctionEnd
  Function RecordName
    FileWrite $Record "$WasHere$R0$\r$\n"
    !insertmacro Failure
  FunctionEnd

  ; Publish a complete record before even unpacking. Tauri's mend leaves it alone.
  Function WriteRecord
    ClearErrors
    FileOpen $Record "${NEW}\.writing" w
    IfErrors bad
    FileWrite $Record "Jetto setup 1$\r$\n"
    !insertmacro Failure
    !insertmacro Cut "writing"
    !insertmacro Each RecordName
    !insertmacro Visit "$INSTDIR\${INVENTORY}" RecordOld
    System::Call 'kernel32::FlushFileBuffers(p $Record) i .r0'
    FileClose $Record
    StrCmp $0 0 bad
    StrCmp $Failed 1 bad
    !insertmacro Move "${NEW}\.writing" "${RECORD}" 8
    !insertmacro Cut "record"
    Return
    bad:
      StrCpy $Failed 1
  FunctionEnd

  !macro Mark name
    ClearErrors
    FileOpen $0 "${name}" w
    !insertmacro Failure
    FileClose $0
  !macroend
!endif

; A second name for the old file costs nothing. Not every kind of disk can do that, and then it's a copy, which only gets its
; name when it's whole.
Function Keep
  ${If} $Failed = 0
  ${AndIf} $WasHere == "+"
  ${AndIf} ${FileExists} "$INSTDIR\$R0"
    !ifdef ELECTRON
      ${GetParent} "${OLD}\$R0" $0
      CreateDirectory "$0"
    !endif
    !ifdef TRY
      ReadEnvStr $0 "JETTO_TEST_COPY_BACKUP"
      ${If} $0 == "1"
        StrCpy $0 0
      ${Else}
    !endif
    System::Call 'kernel32::CreateHardLinkW(w "${OLD}\$R0", w "$INSTDIR\$R0", p 0) i .r0'
    !ifdef TRY
      ${EndIf}
    !endif
    ${If} $0 = 0
      System::Call 'kernel32::CopyFileW(w "$INSTDIR\$R0", w "${OLD}\copy", i 1) i .r0'
      ${If} $0 = 0
        StrCpy $Failed 1
      ${Else}
        !insertmacro Move "${OLD}\copy" "${OLD}\$R0" 9
      ${EndIf}
    ${EndIf}
    !insertmacro Cut "backup:$R0"
  ${EndIf}
FunctionEnd
Function Swap
  ${If} $Failed = 0
    StrCpy $R1 "${NEW}\$R0"
    !ifdef ELECTRON
      ${If} $R0 == "jetto.exe"
        !insertmacro RemoveWindowAt swap
        StrCpy $R1 "${WINDOW}"
      ${ElseIf} $9 = 0
        ${If} $R0 == "uninstall.exe"
        ${OrIf} $R0 == "${INVENTORY}"
          System::Call 'kernel32::CopyFileW(w "$R1", w "${NEW}\.$R0", i 1) i .r0'
          ${If} $0 = 0
            StrCpy $Failed 1
            Return
          ${EndIf}
        ${EndIf}
      ${EndIf}
    !endif
    ${If} ${FileExists} "${OLD}\$R0"
      !insertmacro Move "$R1" "$INSTDIR\$R0" 9
    ${Else}
      ; WRITE_THROUGH without REPLACE_EXISTING. A file that arrived meanwhile belongs to someone else.
      !insertmacro Move "$R1" "$INSTDIR\$R0" 8
      ${If} $Failed = 1
        StrCpy $Restart 0
      ${EndIf}
    ${EndIf}
    !ifdef ELECTRON
      ${If} $R0 == "jetto.exe"
      ${AndIf} $Failed = 0
        Delete "${NEW}\jetto.exe"
      ${EndIf}
    !endif
    !insertmacro Cut "$R0"
  ${EndIf}
FunctionEnd
; A present file with neither staging name has already been restored by setup or Tauri.
Function PutBack
  !ifdef ELECTRON
    StrCmp $WasHere "!" done
  !endif
  ${IfNot} ${FileExists} "${NEW}\$R0"
  ${OrIfNot} ${FileExists} "$INSTDIR\$R0"
    ${If} ${FileExists} "${OLD}\$R0"
      !insertmacro Move "${OLD}\$R0" "$INSTDIR\$R0" 9
    !ifdef ELECTRON
    ${ElseIf} $WasHere == "-"
    ${AndIf} ${FileExists} "$INSTDIR\$R0"
    !else
    ${Else}
    !endif
      ClearErrors
      Delete "$INSTDIR\$R0"
      !insertmacro Failure
    ${EndIf}
  ${EndIf}
  !ifdef ELECTRON
    !insertmacro Cut "undo:$R0"
    done:
  !endif
FunctionEnd

!ifdef ELECTRON
  Function Retire
    StrCmp $WasHere "!" 0 done
    Call RemoveFile
    !insertmacro Cut "retire:$R0"
    done:
  FunctionEnd

  Function Recover
    IfFileExists "${BACKED}" 0 done
    IfFileExists "${UNDONE}" done
    ${If} ${FileExists} "${WINDOW}"
      !insertmacro Visit "${RECORD}" PutBack
      Call CheckRestored
      !insertmacro Mark "${UNDONE}"
      Call CheckRestored
    ${Else}
      StrCpy $Base "$INSTDIR"
      !insertmacro Visit "${RECORD}" Retire
      Call CheckStaging
    ${EndIf}
    done:
  FunctionEnd
!else
  Function Mend
    ${If} ${FileExists} "${OLD}\$R0"
    ${AndIfNot} ${FileExists} "${NEW}\$R0"
      !insertmacro Move "${OLD}\$R0" "$INSTDIR\$R0" 9
    ${EndIf}
  FunctionEnd
  Function ReturnMoved
    ${If} $WasHere == "+"
      !insertmacro Move "$INSTDIR\$R0" "${NEW}\$R0" 8
      Call CheckRestored
    ${EndIf}
  FunctionEnd
  Function CleanStaged
    Delete "$Base\$R0"
  FunctionEnd
!endif

!macro EmptyFolder dir
  RMDir "$INSTDIR\${dir}"
!macroend
!macro PrepareFolder dir
  ClearErrors
  CreateDirectory "$INSTDIR\${dir}"
  !insertmacro Failure
!macroend

; Clear both recovery folders by the same record. Locked and unknown files keep it for a retry.
Function CleanStage
  !ifdef ELECTRON
    !insertmacro Visit "${RECORD}" RemoveFile
    StrCmp $Conflict 1 done
  !else
    !insertmacro Each CleanStaged
  !endif
  ${If} $Base == "${OLD}"
    Delete "${OLD}\copy"
    RMDir "${OLD}"
    Return
  ${EndIf}
  !ifdef ELECTRON
    Delete "${NEW}\.writing"
    Delete "${NEW}\.version"
    Delete "${NEW}\.uninstall.exe"
    Delete "${NEW}\.${INVENTORY}"
    Delete "${WINDOW}"
  !endif
  ClearErrors
  FindFirst $0 $1 "${NEW}\*.*"
  IfErrors done
  next:
    StrCmp $1 "" empty
    StrCmp $1 "." more
    StrCmp $1 ".." more
    StrCmp $1 "installing" more
    !ifdef ELECTRON
      StrCmp $1 ".record" more
      StrCmp $1 ".backed" more
      StrCmp $1 ".undone" more
    !endif
    FindClose $0
    Return
    more:
      FindNext $0 $1
      Goto next
  empty:
    FindClose $0
    !ifdef ELECTRON
      ClearErrors
      Delete "${BACKED}"
      IfErrors done
      Delete "${UNDONE}"
      IfErrors done
      Delete "${RECORD}"
      IfErrors done
      !insertmacro Cut "clean:record"
    !endif
    Delete "${NEW}\installing"
    !insertmacro Cut "clean:marker"
    RMDir "${NEW}"
  done:
FunctionEnd

Function CleanAll
  !ifdef ELECTRON
    Call ForgetRunOnce
  !endif
  StrCpy $Base "${OLD}"
  Call CleanStage
  System::Call 'kernel32::GetFileAttributesW(w "${OLD}") i .r0 ?e'
  Pop $1
  ${If} $0 = -1
  ${AndIf} $1 = 2
    !insertmacro Cut "clean:old"
    StrCpy $Base "${NEW}"
    Call CleanStage
    !ifdef RECOVERY
      ${If} $SavedSetup = 1
      ${AndIfNot} ${FileExists} "${NEW}\installing"
        Delete "${MEND}"
      ${EndIf}
    !endif
  ${EndIf}
FunctionEnd

; A failed restore still needs both folders, and the window must not start with the wrong engine.
Function CheckRestored
  ${If} $Failed = 1
    Call Release
    !ifdef RECOVERY
      ; A failed rollback needs the same warning as a failed /MEND. Visible setup explains it below.
      StrCpy $Mending 1
    !endif
    !insertmacro Tell "files"
    MessageBox MB_ICONSTOP "Jetto couldn't finish putting the previous version back. Close programs using its files and run setup again. Keep both recovery folders until then." /SD IDOK
    SetErrorLevel 5
    Quit
  ${EndIf}
FunctionEnd

Function StagingFailed
  ${If} $Unpacking != ""
    ; Leave both the staging folder and its parent so Windows can remove them.
    SetOutPath "$TEMP"
    Call CleanAll
    ${If} $Unpacking == "new"
      RMDir "$INSTDIR"
    ${EndIf}
    StrCpy $Unpacking ""
  ${EndIf}
  Call Release
  ${If} $Refused == "starts"
    Call TellWhy
  ${Else}
    !insertmacro Tell "files"
  ${EndIf}
  ${If} $Staging = 1
    StrCpy $Staging 0
    Call Again
  ${EndIf}
  SetErrorLevel 5
FunctionEnd

Function .onInstFailed
  ${If} $Unpacking != ""
    Call StagingFailed
  ${EndIf}
FunctionEnd

Function CheckStaging
  ${If} $Failed = 1
    Call StagingFailed
    MessageBox MB_ICONSTOP "Jetto couldn't prepare the new files. Check the free space and close programs using the setup folder." /SD IDOK
    Quit
  ${EndIf}
FunctionEnd

!ifdef ELECTRON
  !ifndef TRY
    !include Win\COM.nsh
    !include Win\Propkey.nsh
    ; Windows groups the running window with its shortcut by this ID. A pin may belong to another copy.
    Function SetAppId
      IfFileExists "$R0" 0 done
      !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
      StrCmp $0 0 done
      ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
      StrCmp $1 0 link
      ${IPersistFile::Load} $1 '("$R0",${STGM_READWRITE}).r2'
      StrCmp $2 0 0 file
      ${IShellLink::GetPath} $0 '(.r2,${NSIS_MAX_STRLEN},0,0).r3'
      StrCmp $3 0 0 file
      StrCmp $2 "$INSTDIR\jetto.exe" 0 file
      ${IUnknown::QueryInterface} $0 '("${IID_IPropertyStore}",.r2)'
      StrCmp $2 0 file
      System::Call '*${SYSSTRUCT_PROPERTYKEY}(${PKEY_AppUserModel_ID})p.r3'
      System::Call '*(&w${NSIS_MAX_STRLEN} "dev.jetto.desktop")p.r4'
      System::Call '*${SYSSTRUCT_PROPVARIANT}(${VT_LPWSTR},,r4)p.r5'
      ${IPropertyStore::SetValue} $2 '($3,$5).r6'
      System::Free $5
      System::Free $4
      System::Free $3
      ${If} $6 = 0
        ${IPropertyStore::Commit} $2 ""
        ${IPersistFile::Save} $1 '("$R0",1)'
      ${EndIf}
      ${IUnknown::Release} $2 ""
      file:
        ${IUnknown::Release} $1 ""
      link:
        ${IUnknown::Release} $0 ""
      done:
    FunctionEnd
  !endif
!endif

Section
  ${If} ${Silent}
    Call CheckDestination
    !ifdef RECOVERY
      Call TakeSetupLock
    !endif
    Call WaitSilently
  ${EndIf}

  Call CheckDestination
  !ifdef RECOVERY
    Call TakeSetupLock
  !endif
  StrCpy $Failed 0
  StrCpy $Staging $9
  ${If} $Retry = 1
    !ifdef ELECTRON
      Call Recover
    !else
      ${If} $9 = 0
        !insertmacro Each ReturnMoved
      ${ElseIf} ${FileExists} "${NEW}\jetto.exe"
        !insertmacro Each Mend
        Call CheckRestored
      ${EndIf}
    !endif
    Call CleanAll
    ${If} ${FileExists} "${OLD}\*.*"
    ${OrIf} ${FileExists} "${NEW}\*.*"
      !ifdef ELECTRON
        ; A new installation needs both folders free. A repair can retry cleanup at the next start.
        StrCmp $Mending 1 +2
      !endif
      StrCpy $Failed 1
      Call CheckStaging
    ${EndIf}
    !ifdef ELECTRON
      ; Approve the restored installation before backing it up.
      Call CheckDestination
      StrCpy $Staging $9
    !else
      ${If} $9 = 0
        StrCpy $Accepted ""
      ${EndIf}
    !endif
  ${EndIf}

  !ifdef ELECTRON
    ${If} $Mending = 1
      StrCpy $Mending "done"
      Call Release
      Return
    ${EndIf}
    !ifdef RECOVERY
      ${If} $Staging = 1
        Call KeepSetup
        Call CheckStaging
      ${EndIf}
    !endif
  !endif

  ; First everything next to the old programs, then change them in one go. If that fails, the old version is put back.
  StrCpy $Unpacking "existing"
  IfFileExists "$INSTDIR\*.*" +2
  StrCpy $Unpacking "new"
  ClearErrors
  SetOutPath "${NEW}"
  !insertmacro Failure
  Call CheckStaging
  FileOpen $0 "${NEW}\installing" w
  !insertmacro Failure
  Call CheckStaging
  FileWrite $0 "Jetto setup"
  FileClose $0
  !insertmacro Failure
  Call CheckStaging
  !ifdef ELECTRON
    Call WriteRecord
    Call CheckStaging
  !endif
  Call Unpack
  !insertmacro Failure
  Call CheckStaging
  !ifdef ELECTRON
    !insertmacro Cut "unpacked"
    ; Ask the staged copy under its real name, with all its own libraries beside it.
    ; A Windows GUI program can send stdout to the caller of setup instead of the pipe of nsExec.
    nsExec::Exec /TIMEOUT=60000 '"${NEW}\jetto.exe" --version'
    Pop $0
    StrCpy $1 ""
    ClearErrors
    FileOpen $2 "${NEW}\.version" r
    ${IfNot} ${Errors}
      FileRead $2 $1
      FileClose $2
      Delete "${NEW}\.version"
    ${EndIf}
    ${If} $0 != "0"
    ${OrIf} $1 != "${VERSION}"
      StrCpy $Refused "starts"
      Call StagingFailed
      MessageBox MB_ICONSTOP "This version of Jetto doesn't start on this computer." /SD IDOK
      Quit
    ${EndIf}
    ; Tauri's recovery may delete its signal. Only our last move consumes .window.
    !insertmacro Move "${NEW}\jetto.exe" "${WINDOW}" 8
    !insertmacro Mark "${NEW}\jetto.exe"
    !insertmacro RemoveWindowAt unpack
    IfFileExists "${WINDOW}" +2
    StrCpy $Failed 1
  !endif
  Call CheckStaging
  SetOutPath "$INSTDIR"
  StrCpy $Unpacking ""
  CreateDirectory "${OLD}"
  !insertmacro Failure
  !insertmacro Folders PrepareFolder
  !ifdef TRY
    ; Reproduce a file arriving between the final check and the swap, without a timing race.
    System::Call 'kernel32::CopyFileW(w "${TRYDATA}\arriving-unpacked", w "$INSTDIR\LICENSE.txt", i 1) i .r0'
  !endif
  !insertmacro Each Keep
  !ifdef ELECTRON
    !ifdef RECOVERY
      ${If} $Failed = 0
      ${AndIf} $Staging = 1
        Call AtSignIn
      ${EndIf}
    !endif
    ; With .backed in place, cleanup can make a missing .window look like a completed swap.
    ${If} $Failed = 0
      !insertmacro Mark "${BACKED}"
    ${EndIf}
  !endif
  !ifdef TRY
    ; Simulate interruption after backups, before the first move.
    !insertmacro Cut "before"
    System::Call 'kernel32::CopyFileW(w "${TRYDATA}\arriving-backed-up", w "$INSTDIR\LICENSE.txt", i 1) i .r0'
  !endif
  StrCpy $Staging 0
  ${If} $Failed = 0
    !insertmacro Each Swap
    !ifdef ELECTRON
      ; A scanner may have removed the window. Keep the failed swap pending even if undo is interrupted.
      ${If} $Failed = 1
      ${AndIfNot} ${FileExists} "${WINDOW}"
        !insertmacro Mark "${WINDOW}"
        IfFileExists "${WINDOW}" +2
        Call CheckRestored
      ${EndIf}
      Push $Failed
      StrCpy $Failed 0
      Call Recover
      Pop $Failed
    !else
      ${If} $Failed = 1
        StrCpy $Failed 0
        !insertmacro Each PutBack
        Call CheckRestored
        StrCpy $Failed 1
      ${EndIf}
    !endif
  ${EndIf}
  Call CleanAll
  ${If} $Failed = 1
    !insertmacro Folders EmptyFolder
    Call Release
    !insertmacro Tell "files"
    Call Again
    SetErrorLevel 5
    MessageBox MB_ICONSTOP "The files couldn't be written to $INSTDIR. The disk may be full, or a virus scanner holds them.$\r$\n$\r$\nThe version you had is still there." /SD IDOK
    Quit
  ${EndIf}

  !ifndef TRY
    CreateShortcut "$SMPROGRAMS\Jetto.lnk" "$INSTDIR\jetto.exe"
    !ifdef ELECTRON
      StrCpy $R0 "$SMPROGRAMS\Jetto.lnk"
      Call SetAppId
      StrCpy $R0 "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Jetto.lnk"
      Call SetAppId
    !endif
    WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "Jetto"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\jetto.exe"
    WriteRegStr HKCU "${UNINSTALL}" "Publisher" "Jetto"
    WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\uninstall.exe"'
    WriteRegStr HKCU "${UNINSTALL}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
    WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
    ${GetSize} "$INSTDIR" "/S=0K /G=0" $0 $1 $2
    WriteRegDWORD HKCU "${UNINSTALL}" "EstimatedSize" $0
  !endif
  Call Release
  !ifdef RECOVERY
    ; The last page can stay open long after the files are ready.
    ${IfNot} ${Silent}
      Call Again
      StrCpy $Restart 0
    ${EndIf}
  !endif
SectionEnd

Function .onInstSuccess
  Call Again
FunctionEnd

Function DonePage
  ${If} $Update = 1
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Jetto ${VERSION} is ready" ""
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateCheckbox} 0 0 100% 12u "Start Jetto"
  Pop $Box
  ${NSD_Check} $Box
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Finish"
  nsDialogs::Show
FunctionEnd

Function DoneLeave
  ${NSD_GetState} $Box $0
  ${If} $0 = ${BST_CHECKED}
    Exec '${START}'
  ${EndIf}
FunctionEnd

; ---- Uninstall ----

Function un.onInit
  SetAutoClose false
  SetRegView 64
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/DELETECHATS" $1
  ${IfNot} ${Errors}
    StrCpy $DeleteData 1
  ${EndIf}
  ClearErrors
  ${GetOptions} $0 "/DELETEHELD" $1
  ${IfNot} ${Errors}
    StrCpy $DeleteHeld 1
  ${EndIf}
FunctionEnd

; What Jetto moved aside before an agent could delete it. The engine knows how much, also on another drive. If it doesn't
; answer, the list itself tells that there is something.
Function un.CountHeld
  StrCpy $Held ""
  ${If} ${FileExists} "${DATA}\aside\list\*.json"
    StrCpy $Held "nobody could tell how much"
    ${If} ${FileExists} "$INSTDIR\jetto-engine.exe"
      !insertmacro Data
      nsExec::ExecToStack /TIMEOUT=20000 '"$INSTDIR\jetto-engine.exe" --held'
      !insertmacro DataBack
      Pop $0
      Pop $1
      ${If} $0 == 0
        StrCpy $Held $1
      ${EndIf}
    ${EndIf}
  ${EndIf}
FunctionEnd

Function un.AskPage
  ${If} $Held == ""
    Call un.CountHeld
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Remove Jetto" "Your own projects stay as they are."
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 36u "Your chats and tasks stay on this computer, in ${DATA}$\r$\n$\r$\nIf you install Jetto again, they are back."
  Pop $Text
  ${NSD_CreateCheckbox} 0 44u 100% 12u "Delete my chats and tasks too"
  Pop $Box
  ${NSD_CreateLabel} 12u 58u 95% 26u "This can't be undone. It also deletes work of agents that you haven't merged into your project yet, and the steps you could go back to."
  Pop $Text
  StrCpy $HeldBox 0
  ${If} $Held != ""
    ${NSD_OnClick} $Box un.AskClick
    ${NSD_CreateCheckbox} 12u 88u 95% 12u "Also delete what Jetto kept after a delete: $Held"
    Pop $HeldBox
    EnableWindow $HeldBox 0
    ${NSD_CreateLabel} 24u 102u 91% 38u "Agents were about to delete these files of yours, and there is no other copy. Without this tick they stay in ${DATA}\aside, or in a folder .jetto-aside on the drive they were on."
    Pop $Text
  ${EndIf}
  nsDialogs::Show
FunctionEnd

; The second box only means something with the first.
Function un.AskClick
  Pop $0
  ${NSD_GetState} $Box $0
  ${If} $0 = ${BST_CHECKED}
    EnableWindow $HeldBox 1
  ${Else}
    ${NSD_Uncheck} $HeldBox
    EnableWindow $HeldBox 0
  ${EndIf}
FunctionEnd

Function un.AskLeave
  ${NSD_GetState} $Box $0
  StrCpy $DeleteData 0
  ${If} $0 = ${BST_CHECKED}
    StrCpy $DeleteData 1
  ${EndIf}
  StrCpy $DeleteHeld 0
  ${If} $HeldBox <> 0
    ${NSD_GetState} $HeldBox $0
    ${If} $0 = ${BST_CHECKED}
      StrCpy $DeleteHeld 1
    ${EndIf}
  ${EndIf}
FunctionEnd

; Never `RMDir /r`: it walks through links, and a task's copy can hold a link to the user's own project. In a test it
; deleted the files behind such a link. Windows' own `rd` removes only the link. \\?\ is for very long paths.
; Everything in the folder but `aside`: $2 is how often it was tried, and $3 becomes 1 when something is still there.
Function un.DeleteMost
  StrCpy $3 0
  FindFirst $4 $5 "${DATA}\*.*"
  ${DoWhile} $5 != ""
    ${If} $5 != "."
    ${AndIf} $5 != ".."
    ${AndIf} $5 != "aside"
      ${If} ${FileExists} "${DATA}\$5\*.*"
        nsExec::Exec '"$SYSDIR\cmd.exe" /d /c rd /s /q "\\?\${DATA}\$5"'
        Pop $0
      ${Else}
        SetFileAttributes "${DATA}\$5" NORMAL
        Delete "${DATA}\$5"
      ${EndIf}
      ${If} ${FileExists} "${DATA}\$5"
        StrCpy $3 1
      ${EndIf}
    ${EndIf}
    FindNext $4 $5
  ${Loop}
  FindClose $4
FunctionEnd

Section Uninstall
  ${If} ${Silent}
    Call un.WaitSilently
  ${EndIf}
  ; Only the engine finds all of it, so this comes while the engine is still there. What it can't delete stays, with its list.
  StrCpy $Left ""
  ${If} $DeleteData = 1
  ${AndIf} $DeleteHeld = 1
  ${AndIf} ${FileExists} "${DATA}\aside\list\*.json"
    !insertmacro Data
    nsExec::ExecToStack '"$INSTDIR\jetto-engine.exe" --held-delete'
    !insertmacro DataBack
    Pop $0
    Pop $1
    ${If} $0 != 0
      StrCpy $Left "${DATA}\aside"
    ${EndIf}
  ${EndIf}
  ; Jetto doesn't start with Windows anymore. Only the program itself knows where that stands.
  ${If} ${FileExists} "$INSTDIR\jetto.exe"
    ; Either inherited override sends startup cleanup to a test file instead of the Run entry.
    ; This is the last Jetto helper. Only the test uninstaller supplies its own isolated data.
    System::Call 'kernel32::SetEnvironmentVariable(t "JETTO_POS", p 0)'
    System::Call 'kernel32::SetEnvironmentVariable(t "JETTO_DATA", p 0)'
    !ifdef TRY
      !insertmacro Data
    !endif
    nsExec::Exec /TIMEOUT=20000 '"$INSTDIR\jetto.exe" --uninstall'
    Pop $0
  ${EndIf}
  ; By name, because the user may have chosen a folder with other things in it.
  !insertmacro Each un.RemoveFile
  ; Leave any recovery folders alone. They can contain the only backup from an
  ; interrupted setup, or be links to another project.
  ; A new version that was fetched and not installed yet.
  ${If} ${FileExists} "${DATA}\update\*.*"
    nsExec::Exec '"$SYSDIR\cmd.exe" /d /c rd /s /q "\\?\${DATA}\update"'
    Pop $0
  ${EndIf}
  ; What was fetched to write down speech, hundreds of megabytes. It's nobody's own work, and Jetto can fetch it again.
  ${If} ${FileExists} "${DATA}\dictation\*.*"
    nsExec::Exec '"$SYSDIR\cmd.exe" /d /c rd /s /q "\\?\${DATA}\dictation"'
    Pop $0
  ${EndIf}
  SetOutPath "$TEMP"
  RMDir "$INSTDIR"
  !ifndef TRY
    Delete "$SMPROGRAMS\Jetto.lnk"
    DeleteRegKey HKCU "${UNINSTALL}"
    ; The name and icon of Jetto's notifications. The window writes it.
    DeleteRegKey HKCU "Software\Classes\AppUserModelId\dev.jetto.desktop"
    !ifdef CLSID
      DeleteRegKey HKCU "Software\Classes\CLSID\${CLSID}"
    !endif
  !endif
  ; Nothing can start anymore, so the locks can go. They would keep the folder there.
  Call un.Release

  ${If} $DeleteData = 1
    ; WebView2 may need a moment to let go of its files.
    StrCpy $2 0
    ${Do}
      Call un.DeleteMost
      IntOp $2 $2 + 1
      ${If} $3 = 0
        ${ExitDo}
      ${EndIf}
      ${If} $2 > 5
        MessageBox MB_ICONEXCLAMATION "Not everything could be deleted. You can delete what is left yourself, but the folder aside in it has files that an agent was about to delete:$\r$\n${DATA}" /SD IDOK
        ${ExitDo}
      ${EndIf}
      Sleep 1000
    ${Loop}
    ; These only go when they are empty.
    RMDir "${DATA}\aside\list"
    RMDir "${DATA}\aside"
    RMDir "${DATA}"
    ${If} $Left != ""
      MessageBox MB_ICONEXCLAMATION "Some of what Jetto kept after a delete is still there, because another program has it open:$\r$\n$Left" /SD IDOK
    ${EndIf}
  ${EndIf}
SectionEnd
