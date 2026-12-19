# LyAi Voz

Dictate into a **remote** VS Code session using the microphone of the **Windows PC in front of you**.

You work on a server through VS Code Remote-SSH, so the server has no microphone. Press **Ctrl+Alt+R** (or **Alt+R** in the terminal) and LyAi Voz:

1. starts a recording on your PC over SSH,
2. shows a live waveform in the status bar,
3. on the second press, fetches the audio, transcribes it with **your own command** (Whisper, a cloud API, anything), and
4. types the text where your cursor is (editor or terminal) and copies it to the clipboard.

It sends no newline, so nothing runs until you press Enter.

## Install

Download the latest `.vsix` from [Releases](https://github.com/LyAi-labs/lyai-voz/releases) and install it in VS Code:

```sh
code --install-extension lyai-voz.vsix
```

Or via **Extensions → `...` → Install from VSIX…**.

## Setup

**On the Windows PC** (OpenSSH Server running, your server's public key in `authorized_keys`, [ffmpeg](https://ffmpeg.org/) on `PATH`):

```powershell
iwr https://raw.githubusercontent.com/LyAi-labs/lyai-voz/main/windows/lyai-voz.ps1 -OutFile $env:USERPROFILE\lyai-voz.ps1
schtasks /create /f /tn LyAiVoz /sc once /st 23:59 /sd 01/01/2030 /it /tr "C:\Windows\System32\conhost.exe --headless powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File $env:USERPROFILE\lyai-voz.ps1"
```

The task is **interactive** (`/it`) because only a task in your logged-on session can open the microphone. It never runs on its own; the extension starts it with `schtasks /run`. If your corporate AV/EDR flags `-ExecutionPolicy Bypass`, sign the local script or use `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` and omit `-ExecutionPolicy Bypass`.

**On the server**, set these in VS Code settings:

| Setting | Example |
|---|---|
| `lyaiVoz.sshHost` | `my-pc` (hostname, Tailscale name or IP) |
| `lyaiVoz.sshUser` | `alice` |
| `lyaiVoz.sshKey` | `~/.ssh/id_ed25519_pc` |
| `lyaiVoz.windowsHome` | `C:\Users\alice` |
| `lyaiVoz.transcriber` | `/usr/local/bin/whisper-to-text` (gets the audio path, prints the text) |
| `lyaiVoz.task` | `LyAiVoz` (default) |
| `lyaiVoz.localDir` | empty = private dir `/run/user/<uid>/lyai-voz` |

## Security

Configuration values end up inside commands that run on your PC, so they are checked before use:

- The SSH destination, task name and Windows folder only accept safe characters. A value such as `-oProxyCommand=…` or `x & del *` is refused, not run.
- Audio and state files live in a private `0700` directory owned by you, never in a shared `/tmp`.
- SSH runs in `BatchMode` with only the key you name.

Report vulnerabilities privately from the **Security** tab.

## Limitations

- The UI text is in Spanish for now (English PRs welcome).
- One recording at a time, up to 5 minutes.

## License

MIT. Independent community project, not affiliated with Microsoft or OpenAI.
