# Echo: setup and running guide

Echo turns a book file (PDF, EPUB, TXT or Markdown) into a character-voiced audiobook. It reads the book, finds the
characters, gives each one a voice, and narrates it chapter by chapter. Readers can redesign a voice by describing it,
clone one from a recording, keep their place across devices, and listen together in book rooms.

This guide covers setting up a new computer (macOS or Windows), downloading the narration model weights, running the
voice server and the app, and running the demo. README.md has the project overview and the team.

---

## How the pieces fit

```text
Phone / simulator / web browser (Expo app, src/app/Test)
  ├── Supabase ............ sign-in, books, chapters, cast, progress, community, book rooms
  ├── AWS S3 .............. book files, finished audio, voices (through signed links)
  └── Voice server (server/, port 8787, runs on your computer)
        ├── Claude ........ finds the characters and splits the book into lines
        ├── Gemini ........ designs narrator and character voices
        ├── IndexTTS 2.5 .. narrates every line (a Python worker, workers/reader + workers/indextts)
        └── ffmpeg ........ levels and stitches the lines into chapter audio
```

The app and the voice server are two separate processes. The app works without the voice server for signing in,
browsing and playing finished books; uploading, narrating and making voices need it.

---

## 1. One-time setup

### 1.1 Install the tools

You need:

| Tool | Version | Why |
| --- | --- | --- |
| Node.js | 22.13 or newer (LTS) | The app and the voice server |
| Python | 3.10 or 3.11 (**not** 3.12+) | IndexTTS |
| uv | latest | Builds the IndexTTS Python environment |
| ffmpeg | any recent | Stitches narration audio |
| Git | any recent | |
| AWS CLI | v2 | Signing in to S3 |

**macOS** (with [Homebrew](https://brew.sh)):

```bash
brew install node python@3.11 uv ffmpeg git awscli
```

**Windows** (PowerShell, with winget, which ships with Windows 10/11):

```powershell
winget install OpenJS.NodeJS.LTS
winget install Python.Python.3.11
winget install astral-sh.uv
winget install Gyan.FFmpeg
winget install Git.Git
winget install Amazon.AWSCLI
```

Close and reopen the terminal afterwards so the new commands are on the PATH. Then turn on long paths for Git (some
IndexTTS files are deep in folders):

```powershell
git config --global core.longpaths true
```

Check everything is there (same on both):

```bash
node -v        # v22.13 or newer
uv --version
ffmpeg -version
aws --version
```

On Windows, if `ffmpeg` isn't found even after reopening the terminal, set `FFMPEG_PATH` in `.env` to the full path of
`ffmpeg.exe`.

### 1.2 Get the code and install packages

```bash
git clone https://github.com/acm-projects/Echo.git
cd Echo
npm install                      # the Expo app
npm --prefix server install      # the voice server
```

### 1.3 Download IndexTTS and its weights

The IndexTTS source is in `workers/indextts`. Its Python environment (`.venv`), the weights (`checkpoints`) and its
outputs are ignored by Git, so every computer downloads its own.

The commands are the same on macOS and Windows:

```bash
cd workers/indextts
uv sync --extra webui
uv tool install huggingface-hub
uv run hf download IndexTeam/IndexTTS-2.5 --local-dir checkpoints
uv run python -c "from indextts.utils.examples_downloader import ensure_examples_available; ensure_examples_available()"
cd ../..
```

- The weights are about 6 GB, and the folder grows a little when helper models download on first use. On Windows,
  `uv sync` also downloads the CUDA build of PyTorch (about 2.5 GB), which works with or without an NVIDIA GPU.
- The model needs about 16 GB of RAM. It uses an NVIDIA GPU (CUDA) on Windows when there is one, and Apple's GPU (MPS)
  on Apple Silicon Macs when it can; otherwise it runs on the CPU.
- If a download stops partway, run the same `hf download` line again. It continues from where it stopped.

Check the install:

macOS:

```bash
workers/indextts/.venv/bin/python --version
workers/indextts/.venv/bin/python -c "import sys; sys.path.insert(0, 'workers/indextts'); from indextts.infer_v2_5 import IndexTTS2; print('IndexTTS ready')"
test -f workers/indextts/checkpoints/config.yaml && echo "checkpoints present"
```

Windows (PowerShell):

```powershell
workers\indextts\.venv\Scripts\python.exe --version
workers\indextts\.venv\Scripts\python.exe -c "import sys; sys.path.insert(0, 'workers/indextts'); from indextts.infer_v2_5 import IndexTTS2; print('IndexTTS ready')"
Test-Path workers\indextts\checkpoints\config.yaml   # True
```

### 1.4 Fill in `.env`

Copy the example and fill it in. Ask a teammate for the values; don't send them in a public channel. **Never commit
`.env`.**

```bash
cp .env.example .env                 # macOS
Copy-Item .env.example .env          # Windows PowerShell
```

`.env.example` explains each value. In short:

| Variable | What it is |
| --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Public Supabase keys, bundled into the app |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_JWKS_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Server-side Supabase access |
| `GOOGLE_API_KEY` | Gemini, for designing voices |
| `ECHO_API_KEY` | Anthropic (Claude), for reading the book |
| `ECHO_S3_BUCKET`, `ECHO_S3_REGION`, `AWS_PROFILE` | Where audio and books are stored |
| `VOICE_SERVER_HOST` | `0.0.0.0` so a phone can reach the server (the default); `127.0.0.1` for this computer only |
| `EXPO_PUBLIC_VOICE_SERVER_URL` | Optional. Leave it out and the app uses port 8787 on the computer running Expo |

Values that start with `EXPO_PUBLIC_` end up inside the app, where anyone can read them, so only public keys go there.

### 1.5 Sign in to AWS

Accept the team member invite for the Echo project, then:

```bash
aws login --profile echo
aws sts get-caller-identity --profile echo     # shows the Echo account
```

Set `AWS_PROFILE=echo` in `.env` (the name only has to match what you used here). The sign-in expires; when the server
says `Your session has expired`, run `aws login` again and restart the server.

---

## 2. Every session

Use two terminals, both in the repository folder.

### 2.1 Start the voice server (terminal 1)

```bash
npm --prefix server start          # or: npm --prefix server run dev  (restarts when you edit server code)
```

It worked when it prints `listening`, the storage bucket, `Supabase records: on`, and an `On your network:` address.
Check it from a second terminal:

```bash
curl http://127.0.0.1:8787/health            # macOS
curl.exe http://127.0.0.1:8787/health        # Windows PowerShell (plain "curl" is a different command there)
```

You should see `ok: true`, `googleKeyConfigured: true` and `claudeKeyConfigured: true`.

The narration model isn't loaded at startup. It loads (30–60 s) when the first line of a book needs narrating and then
stays in memory until the server stops. A book that was narrating when the server stopped carries on when it restarts.

**Windows:** the first time the server starts, Windows Firewall asks whether Node.js may use the network. Allow it on
**private networks**, and make sure your Wi-Fi is set to *Private* (Settings → Network & internet → Wi-Fi → your
network). Otherwise the phone can't reach the server.

### 2.2 Start the app (terminal 2)

```bash
npx expo start -c        # -c clears the cache; use it after a pull or a package change
```

Then open it:

- **Phone:** install Expo Go, put the phone on the same Wi-Fi as the computer, and scan the QR code (Android: in Expo
  Go; iPhone: with the Camera app).
- **Web:** press `w`.
- **Android emulator:** press `a` (needs Android Studio). Works on macOS and Windows.
- **iOS simulator:** press `i` (macOS only; needs Xcode).

### 2.3 Stop and restart

`Ctrl+C` stops either process; stopping the server also stops the narration worker. Restart the server after pulling new
server code (unless you used `run dev`) and after `aws login`.

If port 8787 is already taken:

macOS:

```bash
lsof -nP -iTCP:8787 -sTCP:LISTEN
kill <PID>
```

Windows (PowerShell):

```powershell
netstat -ano | findstr :8787
taskkill /PID <PID> /F
```

Only one voice server per computer can run the narration model, since two copies don't fit in memory. A second one
refuses with `Another voice server on this computer ... is already running the narration model`.

### 2.4 Finding your computer's IP address

You need it when the phone can't find the server, or when you set `EXPO_PUBLIC_VOICE_SERVER_URL`.

- macOS: `ipconfig getifaddr en0`
- Windows: `ipconfig`, then the **IPv4 Address** under your Wi-Fi adapter

---

## 3. When something is wrong

| Symptom | Fix |
| --- | --- |
| `Your session has expired. Please reauthenticate.` | `aws login --profile echo`, then restart the server |
| Phone says "fetch failed" or can't reach the server, but `curl` on the computer works | Set `VOICE_SERVER_HOST=0.0.0.0` (or remove it), restart, check both are on the same Wi-Fi. Windows: allow Node in the firewall and set the network to Private |
| `UnexpectedServerError: getaddrinfo ENOTFOUND api.expo.dev`, or Expo Go shows HTTP 500 | The internet dropped; start Expo with `--offline` (see 4.1) |
| `IndexTTS worker exited` straight away | The Python environment is missing or broken; rerun the `uv sync` step in 1.3 and the checks under it |
| `spawn ffmpeg ENOENT` | ffmpeg isn't on the PATH; reopen the terminal or set `FFMPEG_PATH` in `.env` |
| Metro can't find a package or font after a pull | `npm install`, then `npx expo start -c` |
| Narrator creation fails with `Narrator voices must be adults` | Describe the sound instead of the age ("light, bright young adult voice") |
| Narrator creation fails with 429 | That account has hit the day's voice limit; it resets at midnight, server time |
| A book stuck on "processing" | After 15 minutes it's marked failed; retry from the book's page |
| S3 `Access Denied` on things that used to work | The AWS project's spend limit may have paused it; check AWS Settings → Billing |

---

## 4. Running the demo

Start Expo in production mode (faster screens than dev mode):

```bash
npx expo start --no-dev --minify -c
```

**One command (macOS or Windows):** from the repository folder, run

```bash
npm run demo
```

It starts the voice server and the web app, waits until the app is up, then opens Chrome full screen on the demo page.
`Ctrl+C` in that terminal stops the server and the app. The script is `scripts/start-demo.js`; it runs exactly the
commands below.

The same thing by hand, for a laptop screen (voice server, web app, then Chrome full screen):

macOS:

```bash
npm --prefix server start                        # voice server on :8787
npx expo start --web --no-dev --minify           # app on :8081
open -na "Google Chrome" --args --kiosk --user-data-dir=/tmp/echo-demo http://localhost:8081/demo.html
```

Windows (PowerShell):

```powershell
npm --prefix server start                        # voice server on :8787
npx expo start --web --no-dev --minify           # app on :8081
Start-Process chrome -ArgumentList '--kiosk', "--user-data-dir=$env:TEMP\echo-demo", 'http://localhost:8081/demo.html'
```

Press `Alt+F4` (Windows) or `Cmd+Q` (macOS) to leave kiosk mode.

### 4.1 If the internet is unreliable

```bash
npx expo start --no-dev --minify -c --offline
```

`--offline` only stops the Expo CLI from contacting Expo's servers (api.expo.dev). Without it, a network drop shows up as
`getaddrinfo ENOTFOUND api.expo.dev`, and Expo Go reports an HTTP 500. Metro still runs on the computer, so Expo Go
opens the app the same way (scan the QR code, or enter `exp://<computer-ip>:8081`).

- **The voice server is separate.** Start it in its own terminal; `--offline` doesn't affect it.
- **The app still needs internet.** Sign-in and the shelf go through Supabase, and audio comes from S3.
- **If the computer's IP changes** (for example, switching from the hotspot to school Wi-Fi), rescan the new QR code,
  and update `EXPO_PUBLIC_VOICE_SERVER_URL` if `.env` sets it.

### 4.2 Will it work on school Wi-Fi?

It depends on the network. Campus Wi-Fi often blocks devices from talking to each other, and the phone has to reach the
computer for both Expo and the voice server. Supabase and S3 work either way.

To check (about 30 seconds):

1. Put the computer and phone on the same Wi-Fi, then start Expo and the voice server.
2. In the phone's browser, open `http://<computer-ip>:8081`. If a page of text loads, the phone can reach Expo.
3. Open `http://<computer-ip>:8787` (the voice server). Any response, even an error, means it got through.

If both load, the network works. If they spin and time out, the network is blocking it.

**For the presentation:** use the phone's hotspot with the computer connected to it. It doesn't depend on the venue's
network, and the demo uses little data. Do at least one dry run on the hotspot.

If the hotspot isn't an option, `npx expo start --tunnel` gets Expo through a network that blocks devices from talking to
each other. It needs internet, can't be combined with `--offline`, and doesn't cover the voice server, so the hotspot is
simpler.

### 4.3 The demo book: Harry Potter (demo branch only)

Everything in 4.3 and 4.4 is on the `demo` branch, not `main`.

The demo book is copied from a book that has already been narrated (the "template"), so it never waits on a real
narration:

- **Every reader's shelf** gets its own copy, titled "Harry Potter", the first time their shelf loads. It's made once
  per account; an account that has ever had a book with that title (deleted ones included) doesn't get another.
- **Uploading a file titled like it** ("Harry Potter", "harry_potter.pdf", "Harry Potter (1).epub", and so on: case,
  punctuation, a leading "The" and the file extension don't matter) runs through every stage a real book shows, Meet
  the cast included, but copies the template's voices and audio instead of narrating. It takes seconds.
  It's near-instant: about a second from upload to Meet the cast, and about 2–3 seconds from approving the cast to
  playable. Every stage still flashes past on screen; each chapter's narration counter runs for half a second however
  long the chapter is. The cover appears a moment after the book does. To change the pacing, edit `DEMO_STAGE_MS`,
  `DEMO_VOICE_MS` and `DEMO_NARRATION_MS` in `server/src/index.ts` and restart the server.
- **If the template can't be read,** no shelf copies are made and an upload is narrated for real. Check the server log
  for `Demo template unavailable` before presenting.

The template is the Harry Potter book `477d348d-a294-4ed8-9b26-1ae5f7bfbc86`. Its chapter audio and `job.json` must be in
the S3 bucket under `books/<that id>/`. To use a different narrated book, or to go back to The Night Ferry
(`af4a96ca-7202-449d-94bc-56329f395367`), set these in `.env` and restart the server; no code changes are needed:

```env
ECHO_DEMO_BOOK_ID=<the narrated book's id>
ECHO_DEMO_TITLE=<its title>
```

Bring your own Harry Potter file to upload during the demo. The book's text is not in the repository.

### 4.4 Hidden demo switches and the narrator failsafe

Both live in **Profile → Help & support**, and neither shows that it flipped; check the shelf or Voice Studio. Each is
saved per account on that device only. They're separate, and every five quick taps (within 2 s) flip one once, so ten
taps put it back.

| Switch | How | What it does |
| --- | --- | --- |
| **Demo book** | Five quick taps on the line *"Questions from fellow night listeners."* | Hides or shows every Harry Potter copy on your shelf (and any old Night Ferry copies), including the automatic shelf copy whenever it's made. A copy you upload on that device while it's hidden still appears, so the demo's upload shows |
| **Demo narrator** | Five quick taps on the question *"Can I change the narrator's voice?"* (the 4th one; it opens and closes as you tap, which is normal) | Hides or shows the "Narrator" voice (British, male, confident) and turns the failsafe on or off |

On the presenter account, both start out hidden on any device or browser where they haven't been flipped, including
the kiosk browser. Nothing to do before presenting except check Voice Studio and the shelf.

**Narrator failsafe.** While the demo narrator is hidden, tapping **Create** in Voice Studio starts a timer. If the new
voice isn't ready in time, the studio stops waiting, clears the form and shows "Narrator" as if it had just been made.
The slow voice is deleted automatically when it finishes (it still counts toward the day's limit of 10). The demo book
doesn't change. After it fires, the timer is off and voices work as normal until you hide the narrator again.

- **Change the time:** `NARRATOR_FAILSAFE_SECONDS` in `src/data/demoSettings.ts` (currently 32). Save and reload.
- **Before presenting:** make sure "Narrator" isn't your selected narrator.
- **Reset after a dry run:** hide the narrator again. If a Harry Potter copy was uploaded, flip the book switch twice
  (five taps, wait a moment, five taps). The first flip shows every copy and the second hides all of them, including
  the one you uploaded.

---

## 5. Before you push

Check that secrets, weights, Python environments and generated audio aren't being committed:

```bash
git status --short
git check-ignore -v .env workers/indextts/checkpoints/config.yaml workers/indextts/.venv server/node_modules server/tmp dist .expo
```

Every path in the second command should print the `.gitignore` rule that ignores it.

The IndexTTS weights are under Bilibili's model licence. Review it before making the repository public.
