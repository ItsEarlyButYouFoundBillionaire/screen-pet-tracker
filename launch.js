// Cross-platform launcher.
// macOS: MUST launch via LaunchServices (`open`) so the app owns its
// Accessibility / Screen Recording permissions — Terminal-spawned Electron
// inherits Terminal's permissions and window titles come back empty.
// Linux/Windows: plain Electron, no permission dance needed.
const { spawn } = require('child_process');
const path = require('path');

if (process.platform === 'darwin') {
  const appPath = path.join(__dirname, 'node_modules', 'electron', 'dist', 'Electron.app');
  spawn('open', [appPath, '--args', __dirname], { stdio: 'inherit' });
  console.log('🦁 LEO launched. Look at the bottom-right of your screen.');
} else {
  const electron = require('electron'); // resolves to the binary path under plain node
  const child = spawn(electron, ['.'], { cwd: __dirname, stdio: 'ignore', detached: true });
  child.unref();
  console.log('🦁 LEO launched. Look at the bottom-right of your screen.');
}
