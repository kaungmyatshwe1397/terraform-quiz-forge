import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scoreQuiz } from './quiz.js';

const questions = [{ correct_index: 0 }, { correct_index: 2 }, { correct_index: 3 }];

test('scores zero-based answers, including the first choice', () => {
  assert.equal(scoreQuiz(questions, [0, 2, 3]), 3);
  assert.equal(scoreQuiz(questions, [0, 1, 2]), 1);
  assert.equal(scoreQuiz(questions, [1, 0, 0]), 0);
});

test('requires a valid answer for each question', () => {
  const sparse = Array(3);
  sparse[0] = 0;
  sparse[2] = 3;
  for (const answers of [[0, 2], sparse, [0, null, 3], [0, '2', 3], [0, 4, 3], [0, 2, 3, 1]]) {
    assert.throws(() => scoreQuiz(questions, answers), /every question/i);
  }
});
