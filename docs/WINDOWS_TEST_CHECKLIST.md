# Windows manual test checklist and release notes

Use for every Windows release candidate, on a clean Windows 10/11 machine or VM with a standard
(non-admin) user, no Node, FFmpeg or Streamlink installed, and no earlier ClipSpike. CI covers the
simulated chat-spike clip for the installer and Portable builds; this list covers what CI cannot.

Build under test: version ____ (`win/package.json`), signed: yes / no.

## 1. Download and hash
- [ ] Download both `ClipSpike-<version>-x64.exe` and `ClipSpike-<version>-x64-portable.exe` from the public URL or draft release (not the build folder).
- [ ] `Get-FileHash .\<file> -Algorithm SHA256` and record it next to the release notes. For auto-update, check the `sha512` in `latest.yml` matches the hosted installer.
- [ ] `Get-AuthenticodeSignature .\<file>`: `Valid` and the expected publisher if signed; `NotSigned` is expected otherwise.
- [ ] Note the SmartScreen result (signed: none or reputation warning; unsigned: "Unknown publisher", More info, Run anyway).

## 2. Clean-machine install (installer)
- [ ] Install as the non-admin user (no UAC prompt; per-user install). App opens, no missing-DLL or runtime errors.
- [ ] Settings shows the bundled FFmpeg/Streamlink working; no external tools needed.
- [ ] Start Menu entry and uninstall entry say "ClipSpike".

## 3. Portable
- [ ] Run the Portable exe from `Downloads` and from a path with a space, as a non-admin user. It opens without installing.
- [ ] Data is written to `%APPDATA%\ClipSpike`; nothing new appears next to the exe.
- [ ] No auto-update attempt (diagnostic log has no `[updater]` activity); upgrading means replacing the file.
- [ ] Windows Defender/SmartScreen behaviour noted.

## 4. Live Twitch
- [ ] Start capture on a real live channel; the buffer fills and a chat spike (or manual hotkey/button) produces a clip.
- [ ] The clip plays, is 1080x1920 with audio, and opens from the Clips page.
- [ ] Stop capture cleanly; relaunch and confirm settings and clips persist.
- [ ] Test with a game or streaming app running; CPU stays acceptable (exports run below normal priority).

## 5. Upgrade over an existing install
- [ ] Install the previous release, make a clip, change a setting, activate or start a trial.
- [ ] Install the new build over it (or let the updater do it: launch the old build, it installs on quit; see `CLIPSPIKE_NO_UPDATE=1`).
- [ ] After relaunch: new version shown, settings, license/trial and existing clips intact.
- [ ] A pre-rename ChatClip/Highlight Desk profile, if available, is migrated to `ClipSpike` and the old data is left in place.

## 6. Uninstall keeps clips
- [ ] Uninstall from Settings, Apps. The app and its shortcuts are removed.
- [ ] Saved clips are still in the clips folder, and `%APPDATA%\ClipSpike` (settings, license) is still present (`deleteAppDataOnUninstall: false`).
- [ ] Reinstall: previous settings and clips are picked up.

## 7. Desktop layout and keyboard regression checks

- [ ] Snap the packaged app into narrow Windows 11 zones at 125%, 150%, and 200%. Move it between displays with different scaling and check that Capture, Clips, Settings, and their dialogs remain reachable.
- [ ] Use a Windows contrast theme and Narrator. Rate a clip while the list refreshes and verify focus stays on the rating. Force a transcript submit or cancel failure, retry with the same checked words, and verify the announced error and focus return.
- [ ] In the installer and portable app, compare a local clip, a queued clip, an uploaded cloud-only clip with a usable link, and a missing local clip. Verify that cloud and file actions match what is available.
- [ ] Choose a new clip folder, export both a live and a VOD clip, and check Open Clip Folder. Reset to default and verify that previous clips still open from history.
- [ ] During a live capture, mark a missed moment and open Capture Monitor. Check channel, timestamp, and stream time. Export Top Moments from a VOD and cancel a second run after one clip saves. Confirm that the saved clips remain openable.

## Release notes template
```
ClipSpike for Windows <version>
- Installer: ClipSpike-<version>-x64.exe  (SHA256: ...)
- Portable:  ClipSpike-<version>-x64-portable.exe  (SHA256: ...)
- Signed: yes/no. Unsigned builds show a SmartScreen "Unknown publisher" warning (More info, Run anyway).
- Portable does not auto-update; replace the exe to upgrade.
- Data lives in %APPDATA%\ClipSpike and is kept on uninstall.
- Known issues / changes: ...
```
# Paid pilot readiness

- [ ] Have two testers independently download the public installer on clean Windows 11 x64, verify the publisher, record any SmartScreen prompt, and open a test clip. Record the version installed and where each tester needed help.
- [ ] Run three permitted Twitch sessions with low, medium, and high chat activity. Allow the detector to learn a baseline before evaluating it. For each session, record the date, build, stream length, observed chatter range and threshold, automatic triggers, clips the creator would keep, and timestamps from **Mark missed moment**. Record zero results explicitly.
- [ ] On a sandbox-configured Windows build, verify capture during the trial and confirm a new capture is blocked after trial expiry. Buy with Polar sandbox credentials, activate the delivered key, reopen the app, and save and open another clip.

Begin outreach after both testers open a clip without coaching, at least one creator would keep an automatic clip, and the sandbox key restores capture after expiry and restart.
