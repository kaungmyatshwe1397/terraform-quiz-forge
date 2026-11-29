import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { test } from 'node:test';
import { createApp } from '../src/app.js';

const settings = { topic: 'CLI workflow', difficulty: 'Intermediate', count: 5 };
const question = {
  prompt: 'Which command previews changes?',
  choices: ['init', 'plan', 'apply', 'output'],
  correct_index: 1,
  explanation: 'The plan command previews proposed changes.',
};
const quiz = { questions: Array(5).fill(question) };

async function fixture(t, options = {}) {
  const server = createApp({ generateQuiz: async () => quiz, ...options }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body = settings) => fetch(`${base}/api/quizzes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { base, post };
}

function deferred() {
  return Promise.withResolvers();
}

test('health calls no worker and a valid request returns five questions', async (t) => {
  const calls = [];
  const { base, post } = await fixture(t, {
    generateQuiz: async (input) => { calls.push(input); return quiz; },
  });
  for (const path of ['/health', '/healthz']) {
    const health = await fetch(`${base}${path}`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok' });
  }
  assert.deepEqual(calls, []);
  const response = await post();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), quiz);
  assert.deepEqual(calls, [settings]);
});

test('rejects invalid settings, malformed JSON and oversized bodies before invoking a worker', async (t) => {
  let calls = 0;
  const { base, post } = await fixture(t, { generateQuiz: () => { calls++; } });
  for (const patch of [
    { topic: '__proto__' }, { topic: 'Other topic' }, { difficulty: 'Advanced' },
    { count: '5' }, { count: 4 }, { count: 3.5 }, { notes: [] },
  ]) {
    const response = await post({ ...settings, ...patch });
    assert.equal(response.status, 400);
    assert.equal(typeof (await response.json()).error, 'string');
  }
  const malformed = await fetch(`${base}/api/quizzes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
  });
  assert.equal(malformed.status, 400);
  assert.equal(typeof (await malformed.json()).error, 'string');
  const oversized = await post({ ...settings, topic: 'x'.repeat(20_000) });
  assert.equal(oversized.status, 413);
  assert.equal(typeof (await oversized.json()).error, 'string');
  assert.equal(calls, 0);
});

test('applies a rolling limit of ten admitted requests per minute', async (t) => {
  let now = 100_000;
  const { post } = await fixture(t, { now: () => now });
  for (let i = 0; i < 10; i++) assert.equal((await post()).status, 200);
  const limited = await post();
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '60');
  assert.equal((await post({ ...settings, count: 2 })).status, 400);
  now += 60_000;
  assert.equal((await post()).status, 200);
});

test('allows two workers and recovers their slots when generation finishes', async (t) => {
  const bothStarted = deferred();
  const finish = deferred();
  let workers = 0;
  const { post } = await fixture(t, {
    generateQuiz: async () => {
      if (++workers === 2) bothStarted.resolve();
      await finish.promise;
      return quiz;
    },
  });
  const pending = [post(), post()];
  try {
    await bothStarted.promise;
    assert.equal((await post()).status, 429);
  } finally {
    finish.resolve();
  }
  assert.deepEqual((await Promise.all(pending)).map((response) => response.status), [200, 200]);
  assert.equal((await post()).status, 200);
});

test('maps worker errors and invalid output to 502 and releases the slot', async (t) => {
  let calls = 0;
  const { post } = await fixture(t, {
    generateQuiz: () => {
      if (++calls === 1) throw new Error('private worker detail');
      if (calls === 2) return { questions: Array(5).fill({ ...question, choices: ['a', 'b', 'c', 'A'] }) };
      return quiz;
    },
  });
  for (let i = 0; i < 2; i++) {
    const response = await post();
    assert.equal(response.status, 502);
    assert.doesNotMatch((await response.json()).error, /private worker detail/);
  }
  assert.equal((await post()).status, 200);
});

test('aborts generation at the deadline and recovers the slot', async (t) => {
  let calls = 0;
  const signals = [];
  const { post } = await fixture(t, {
    timeoutMs: 30,
    generateQuiz: (_, { signal }) => {
      signals.push(signal);
      return ++calls <= 2 ? new Promise(() => {}) : quiz;
    },
  });
  const responses = await Promise.all([post(), post()]);
  assert.deepEqual(responses.map((response) => response.status), [504, 504]);
  assert.ok(signals.every((signal) => signal.aborted));
  assert.equal((await post()).status, 200);
});

test('aborts and releases a worker when the HTTP client disconnects', async (t) => {
  const started = deferred();
  const stopped = deferred();
  let calls = 0;
  const { base, post } = await fixture(t, {
    generateQuiz: (_, { signal }) => {
      if (++calls === 1) {
        signal.addEventListener('abort', () => stopped.resolve(), { once: true });
        started.resolve();
        return new Promise(() => {});
      }
      return quiz;
    },
  });
  const body = JSON.stringify(settings);
  const client = request(`${base}/api/quizzes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
  });
  client.on('error', () => {});
  client.end(body);
  await started.promise;
  client.destroy();
  await stopped.promise;
  assert.deepEqual((await Promise.all([post(), post()])).map((response) => response.status), [200, 200]);
});

test('responds to the Pages and local Vite origins without allowing other origins', async (t) => {
  const { base } = await fixture(t);
  for (const origin of ['http://localhost:5173', 'https://kaungmyatshwe1397.github.io']) {
    const response = await fetch(`${base}/api/quizzes`, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
  }
  const response = await fetch(`${base}/healthz`, { headers: { Origin: 'https://example.org' } });
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
});
