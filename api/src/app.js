import { readFileSync } from 'node:fs';
import cors from 'cors';
import express from 'express';

const topics = JSON.parse(readFileSync(new URL('../../agent/topics.json', import.meta.url), 'utf8'));
const origins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://kaungmyatshwe1397.github.io',
]);
const difficulties = new Set(['Beginner', 'Intermediate']);
const maxWorkers = 2;
const requestsPerMinute = 10;
const minuteMs = 60_000;

function validSettings(body) {
  return body && Object.keys(body).length === 3 &&
    typeof body.topic === 'string' && Object.hasOwn(topics, body.topic) &&
    difficulties.has(body.difficulty) && (body.count === 3 || body.count === 5);
}

function nonBlank(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function validatedQuiz(quiz, count) {
  const questions = quiz?.questions;
  if (!Array.isArray(questions) || questions.length !== count) throw new Error('Invalid quiz.');

  return {
    questions: Array.from(questions, (question) => {
      const { prompt, choices, correct_index, explanation } = question ?? {};
      if (!nonBlank(prompt) || !nonBlank(explanation) ||
          !Array.isArray(choices) || choices.length !== 4 ||
          !Array.from(choices).every(nonBlank) ||
          new Set(choices.map((choice) => choice.trim().toLowerCase())).size !== 4 ||
          !Number.isInteger(correct_index) || correct_index < 0 || correct_index > 3) {
        throw new Error('Invalid question.');
      }
      return { prompt, choices, correct_index, explanation };
    }),
  };
}

export function createApp({ generateQuiz, timeoutMs = 60_000, now = () => performance.now() }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({
    origin: (origin, callback) => callback(null, origins.has(origin)),
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type'],
  }));

  const admissions = [];
  let activeWorkers = 0;

  app.get(['/health', '/healthz'], (_req, res) => res.json({ status: 'ok' }));
  app.post('/api/quizzes', express.json({ limit: '4kb', inflate: false }), async (req, res) => {
    if (!validSettings(req.body)) {
      return res.status(400).json({ error: 'Choose a valid topic, difficulty, and question count.' });
    }

    const startedAt = now();
    while (admissions.length && startedAt - admissions[0] >= minuteMs) admissions.shift();
    if (admissions.length >= requestsPerMinute) {
      const retryAfter = Math.ceil((minuteMs - (startedAt - admissions[0])) / 1000);
      return res.set('Retry-After', String(retryAfter)).status(429)
        .json({ error: 'Quiz generation limit reached. Try again shortly.' });
    }
    if (activeWorkers >= maxWorkers) {
      return res.status(429).json({ error: 'Quiz generation is busy. Try again shortly.' });
    }

    admissions.push(startedAt);
    activeWorkers++;
    const controller = new AbortController();
    const cancelled = Promise.withResolvers();
    const timeout = new Error('Quiz generation timed out.');
    function cancel(error) {
      cancelled.reject(error);
      controller.abort(error);
    }
    function disconnect() {
      cancel(new Error('Client disconnected.'));
    }
    const timer = setTimeout(() => cancel(timeout), timeoutMs);
    res.once('close', disconnect);

    try {
      const generation = Promise.resolve().then(() => generateQuiz(req.body, { signal: controller.signal }));
      const quiz = await Promise.race([generation, cancelled.promise]);
      res.json(validatedQuiz(quiz, req.body.count));
    } catch (error) {
      if (res.destroyed) return;
      if (error === timeout) return res.status(504).json({ error: timeout.message });
      res.status(502).json({ error: 'Could not generate a quiz. Try again.' });
    } finally {
      clearTimeout(timer);
      res.off('close', disconnect);
      activeWorkers--;
    }
  });

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.status === 413) return res.status(413).json({ error: 'Request body is too large.' });
    if (error.status >= 400 && error.status < 500) {
      return res.status(400).json({ error: 'Send a valid JSON request body.' });
    }
    res.status(500).json({ error: 'Unexpected server error.' });
  });
  return app;
}
