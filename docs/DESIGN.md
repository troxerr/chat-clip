# ClipSpike design

The apps use the look of clipspike.com. `site/home.css` is the source for colour and type; the web app (`web/src/index.css`) follows it. The Windows and Mac apps still use their earlier styles until they are restyled.

## Colour

| Role | Dark | Light |
| --- | --- | --- |
| Background | `#0e0e10` | `#f5f0fc` |
| Surface | `#18181b` | `#ffffff` |
| Raised | `#211b2d` | `#ebe0fa` |
| Line | `#352b45` | `#daceec` |
| Text | `#efeff1` | `#21182e` |
| Muted text | `#adadb8` | `#5f536e` |
| Accent (links, selection, focus) | `#bf94ff` | `#5f24b5` |
| Accent fill, with `#10091c` text | `#9d5cff` | `#9d5cff` |
| Data and thresholds | `#5cc8d8` | `#0b6b7a` |

Follow the system appearance. Badges drawn on video stay dark in both.

## Type

- **Archivo**, expanded, 700–800: page titles and large numbers only.
- **IBM Plex Sans**: all other interface text.
- **IBM Plex Mono**: timecodes, scores, counts and small data labels.

## Parts

- 8px corners on controls, 12px on panels, hairline borders, no drop shadows or decorative gradients.
- One primary button in a page's content. Other actions are outlined or plain text.
- Every list and grid has loading, empty and error states. Keyboard focus is always visible, and motion stops when the system asks for reduced motion.
- The signature is the chat-spike meter: bars with a cyan threshold line. It appears only where real data exists.

## Mac app

### Command map

| Action | Menu | Shortcut |
| --- | --- | --- |
| Capture | View | Command-1 |
| Clips | View | Command-2 |
| Storage | View | Command-3 |
| Save Highlight Now | ClipSpike | Command-S |
| Settings | ClipSpike | Command-comma |
| Capture Monitor | ClipSpike | Command-Shift-M |
| Cut / Copy / Paste / Select All | Edit | Standard Mac shortcuts |
| Undo / Redo | Edit | Command-Z / Command-Shift-Z |

Command-S saves a clip during capture; this app does not edit documents. Text-editing commands use the standard responder chain. Undo availability is supplied by the focused native control.

### Build and review

Build with `BUILD_DIR="$PWD/mac/build-presentation" zsh mac/build.sh`. The `CLIPSPIKE_UI_REVIEW` mode captures app-owned windows and exits. Always provide temporary `CLIPSPIKE_CONFIG` and `CLIPSPIKE_STATE` paths and disable keychain and notifications for review runs.

## VOD export

Paste a Twitch VOD link and set the range, choose Off, Automatic, or Select
Words from Transcript, then export. Windows exposes the controls under
Export a Twitch VOD Clip in Capture. The Mac keeps them in Past Broadcast
options and supports both exact ranges and highlight batches. Manual mode opens
a scrollable, keyboard-accessible selection sheet for each spoken transcript.
Cancel stops the job. Successful exports appear in Clips with the generated
description, and each export reports its progress and errors in the app.
