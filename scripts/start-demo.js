// Starts the presentation demo in one command (`npm run demo`), on macOS or Windows. It runs the same three commands as
// README 2's "Running the demo" section:
//   1. the voice server (port 8787)
//   2. the web app in production mode (port 8081)
//   3. Chrome in kiosk mode on demo.html, once the app answers
// Ctrl+C stops the server and the app. Leave kiosk mode with Cmd+Q (macOS) or Alt+F4 (Windows).

const { spawn } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const APP_URL = 'http://localhost:8081';
const DEMO_URL = `${APP_URL}/demo.html`;
const isWindows = process.platform === 'win32';

const children = [];

function run(label, command) {
  const child = spawn(command, { cwd: ROOT, shell: true, stdio: 'inherit' });
  child.on('exit', (code) => console.log(`[demo] ${label} stopped${code ? ` (exit code ${code})` : ''}.`));
  children.push(child);
  return child;
}

async function waitForApp(timeoutMs = 180_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(DEMO_URL);
      if (response.ok) return true;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}

function openKiosk() {
  // A separate Chrome profile, so the demo's sign-in and hidden switches stay apart from your everyday browser.
  const profile = path.join(os.tmpdir(), 'echo-demo');
  const command = isWindows
    ? `start "" chrome --kiosk "--user-data-dir=${profile}" ${DEMO_URL}`
    : `open -na "Google Chrome" --args --kiosk --user-data-dir=/tmp/echo-demo ${DEMO_URL}`;
  spawn(command, { shell: true, stdio: 'ignore', detached: true }).unref();
}

function stopAll() {
  for (const child of children) {
    if (child.exitCode !== null) continue;
    if (isWindows) spawn(`taskkill /pid ${child.pid} /t /f`, { shell: true, stdio: 'ignore' });
    else child.kill('SIGINT');
  }
}

process.on('SIGINT', () => {
  console.log('\n[demo] Stopping the voice server and the app...');
  stopAll();
  setTimeout(() => process.exit(0), 1500);
});

(async () => {
  console.log('[demo] Starting the voice server (port 8787)...');
  run('Voice server', 'npm --prefix server start');
  console.log('[demo] Starting the web app (port 8081)...');
  run('Web app', 'npx expo start --web --no-dev --minify');
  console.log(`[demo] Waiting for ${DEMO_URL} ...`);
  if (await waitForApp()) {
    console.log('[demo] App is up. Opening Chrome in kiosk mode. Ctrl+C here stops everything.');
    openKiosk();
  } else {
    console.log(`[demo] The app didn't answer within 3 minutes. Check the output above, then open ${DEMO_URL} yourself.`);
  }
})();
