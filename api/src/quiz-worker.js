import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const agentDirectory = new URL('../../agent/', import.meta.url);
const script = fileURLToPath(new URL('quiz_cli.py', agentDirectory));
const venvPython = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
const maxOutputBytes = 256 * 1024;

export function generateQuiz(settings, { signal }) {
  const python = process.env.QUIZ_PYTHON ?? fileURLToPath(new URL(venvPython, agentDirectory));

  return new Promise((resolve, reject) => {
    const worker = spawn(python, ['-X', 'utf8', script], {
      shell: false,
      windowsHide: true,
      cwd: fileURLToPath(agentDirectory),
      stdio: ['pipe', 'pipe', 'pipe'],
      signal,
      killSignal: 'SIGKILL',
    });
    const output = [];
    let outputBytes = 0;
    let failure;

    function fail(error) {
      failure ??= error;
      worker.kill('SIGKILL');
    }
    function read(chunk, save) {
      if (failure) return;
      outputBytes += chunk.length;
      if (outputBytes > maxOutputBytes) return fail(new Error('Python output exceeded the limit.'));
      if (save) output.push(chunk);
    }
    worker.stdout.on('data', (chunk) => read(chunk, true));
    worker.stderr.on('data', (chunk) => read(chunk, false));
    worker.stdin.on('error', fail);
    worker.on('error', (error) => { failure ??= error; });
    worker.on('close', (code) => {
      if (failure || code !== 0) return reject(failure ?? new Error('Python worker failed.'));
      try {
        resolve(JSON.parse(Buffer.concat(output).toString('utf8')));
      } catch (error) {
        reject(error);
      }
    });
    worker.stdin.end(JSON.stringify(settings));
  });
}
