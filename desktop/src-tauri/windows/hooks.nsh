; Extra steps for the GPay Analyser Windows setup.
;
; Tauri's NSIS template always writes the Start Menu shortcut itself. The
; desktop shortcut is otherwise only a checkbox on the finish page (and skipped
; entirely by silent installs), so it is created here for every install mode and
; removed again on uninstall.

!macro NSIS_HOOK_POSTINSTALL
  CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  Delete "$DESKTOP\${PRODUCTNAME}.lnk"
!macroend
