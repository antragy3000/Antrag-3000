; Brainstorm 3000: Ergänzung für den Windows-Installer (NSIS).
; Eingebunden über tauri.conf.json › bundle › windows › nsis › installerHooks.
;
; Gleich wie in Dispo 3000. Warum es das gibt:
; Beim Selbst-Update startet das alte Programm den neuen Installer und beendet sich gleich danach.
; Das Beenden dauert manchmal ein paar Sekunden (z. B. weil Norton mitschaut). Ohne Warten brach
; das Update bei Flimmer mit "Failed to kill" ab (23.11.2026). Darum wartet der Installer bei einem
; Update bis zu 20 Sekunden, bis das alte Programm nicht mehr läuft. Danach kommt die normale
; Prüfung von Tauri wie bisher (die ein noch offenes Programm notfalls selbst beendet). Bei einer
; Installation von Hand wird nicht gewartet.
;
; Anders als bei Flimmer: gefragt wird mit FindProcess (so wie Tauri selbst), nicht mit dem
; Restart Manager – dessen Makros kennt das Tauri-Werkzeug dieses Projekts (2.11) noch nicht.

!macro NSIS_HOOK_PREINSTALL
  ${If} $UpdateMode = 1
    StrCpy $R7 0                        ; Zähler: wie oft schon gewartet (je 0,5 s)
    brainstorm_warten:
      !if "${INSTALLMODE}" == "currentUser"
        nsis_tauri_utils::FindProcessCurrentUser "${MAINBINARYNAME}.exe"
      !else
        nsis_tauri_utils::FindProcess "${MAINBINARYNAME}.exe"
      !endif
      Pop $R6                           ; 0 = läuft noch
      ${If} $R6 = 0
      ${AndIf} $R7 < 40                 ; 40 × 0,5 s = höchstens 20 Sekunden
        Sleep 500
        IntOp $R7 $R7 + 1
        Goto brainstorm_warten
      ${EndIf}
  ${EndIf}
!macroend
