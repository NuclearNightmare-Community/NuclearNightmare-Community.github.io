# Screenshots the project's tools do not take

Windows' own dialogs are never clicked or captured by a story (AGENTS.md: never interact with Windows prompts), so
the install page (`install/index.html`, the "Windows shows a warning?" section) has a marked placeholder for each.
Take them on a PC (or the VM, by hand) with the installer downloaded from the release page, save as PNG in this
folder, then replace the matching `shot-placeholder` div with an `<img>` (src `img/<name>.png`, width, height, alt).
No personal data: use a throwaway Windows account, crop to the dialog, check the title bar and paths.

| File | Show | Crop |
|------|------|------|
| `windows-protected.png` | Double-click `Install-NNMods.exe`; the blue "Windows protected your PC" window with **More info** clicked, so the **Run anyway** button is visible | the dialog only, about 500 px wide |
| `browser-warning.png` | Edge's (or Chrome's) download bar/pop-up that asks whether to keep `Install-NNMods.exe` (**Keep**) | the pop-up and the file name, not the whole window or the profile picture |

Retake after the installer's wording changes (distribution story 19 changes what the installer finds and may change
what it prints): `step2-ask.png` and `step2-done.png` come from the VM run of 2026-12-13 against installer 0.11.0
(`dumps/site-install-shots/`, `tools/vm`); `step1-download.png` is the release page with the author line painted
over; `step3-title.png` crops the title menu list, no game art.
