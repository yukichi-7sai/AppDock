// Only the detached launcher is a process-group leader. Keep Applet code out of
// this process so a stalled worker cannot suppress shutdown or host disconnect.
import { spawn } from 'node:child_process';

if (process.platform !== 'darwin' || !process.argv[2]) throw Error('Invalid provider host');
function stop(): never {
  // Never address a group inherited from the caller. The launcher remains alive
  // until this signal, so its PID cannot be recycled as another group's ID.
  process.kill(-process.pid, 'SIGKILL');
  process.exit(1);
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
process.stdin.once('end', stop);
process.stdin.once('error', stop);
const worker = spawn(process.execPath, process.argv.slice(2), {
  stdio: ['pipe', 'inherit', 'inherit'],
});
worker.once('error', stop);
worker.once('exit', stop);
worker.stdin.once('error', stop);
process.stdin.pipe(worker.stdin);
