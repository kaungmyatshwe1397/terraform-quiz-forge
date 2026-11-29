import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { generateQuiz } from './quiz-worker.js';

const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const port = Number(process.env.PORT ?? 8080);
const server = createApp({ generateQuiz }).listen(port, '0.0.0.0', () => {
  console.log(`Quiz API listening on port ${server.address().port}`);
});

process.once('SIGTERM', () => server.close());
