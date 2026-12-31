; Bis 0.2.9 hiess das Programm "Antrag 3000 – Admin". Windows haelt den neuen
; Namen fuer ein anderes Programm und liesse das alte daneben stehen. Darum
; raeumt das Setup nach dem Installieren die alte Fassung weg, mit deren eigenem
; Deinstallierer. /S = ohne Fenster, dabei bleiben die Einstellungen erhalten
; (Ordner com.antrag3000.admin mit Foerderer-CA und gemerktem Paket).
; "_?=" laesst den Deinstallierer an Ort und Stelle laufen, sonst wuerde das
; Setup nicht auf ihn warten.
!define ALTER_NAME "Antrag 3000 – Admin"
!define ALTER_EINTRAG "Software\Microsoft\Windows\CurrentVersion\Uninstall\${ALTER_NAME}"

!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R5 HKCU "${ALTER_EINTRAG}" "InstallLocation"
  ${If} $R5 != ""
    ; Der Pfad steht in Anfuehrungszeichen.
    StrCpy $R6 $R5 1
    ${If} $R6 == '"'
      StrCpy $R5 $R5 -1 1
    ${EndIf}
    ; Beim Selbst-Update legt das Setup keine Verknuepfungen an, der alte
    ; Deinstallierer nimmt seine aber mit. Darum hier fuer Ersatz sorgen.
    ${If} ${FileExists} "$SMPROGRAMS\${ALTER_NAME}.lnk"
    ${AndIfNot} ${FileExists} "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    ${EndIf}
    ${If} ${FileExists} "$DESKTOP\${ALTER_NAME}.lnk"
    ${AndIfNot} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
      CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      !insertmacro SetLnkAppUserModelId "$DESKTOP\${PRODUCTNAME}.lnk"
    ${EndIf}
    ${If} $R5 == $INSTDIR
      ; In denselben Ordner installiert: Dateien sind schon ersetzt.
      Delete "$SMPROGRAMS\${ALTER_NAME}.lnk"
      Delete "$DESKTOP\${ALTER_NAME}.lnk"
      DeleteRegKey HKCU "${ALTER_EINTRAG}"
    ${ElseIf} ${FileExists} "$R5\uninstall.exe"
      DetailPrint "Alte Fassung wird entfernt: ${ALTER_NAME}"
      ExecWait '"$R5\uninstall.exe" /S _?=$R5'
      Delete "$R5\uninstall.exe"
      RMDir "$R5"
    ${EndIf}
  ${EndIf}
!macroend
