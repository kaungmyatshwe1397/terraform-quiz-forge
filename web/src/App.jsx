import { useState } from 'react';
import notes from '../../agent/topics.json';
import { scoreQuiz } from './quiz.js';

const topics = Object.keys(notes);
const apiUrl = import.meta.env.VITE_API_URL?.replace(/\/+$/, '');
const selectStyle =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base font-normal text-slate-900';
const buttonStyle =
  'rounded-lg bg-violet-700 px-5 py-3 font-semibold text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600';

function SettingsSelect({ label, name, options }) {
  return (
    <label className="grid gap-2 text-sm font-semibold text-slate-700">
      {label}
      <select name={name} className={selectStyle}>
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
    </label>
  );
}

function Question({ question, index, answer, graded, onAnswer }) {
  return (
    <fieldset className="min-w-0" disabled={graded}>
      <legend className="mb-3 font-semibold">{index + 1}. {question.prompt}</legend>
      <div className="grid gap-2">
        {question.choices.map((choice, choiceIndex) => (
          <label
            key={choice}
            className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 has-checked:border-violet-400 has-checked:bg-violet-50"
          >
            <input
              aria-required="true"
              checked={answer === choiceIndex}
              className="mt-1.5 shrink-0 accent-violet-700"
              name={`question-${index}`}
              onChange={() => onAnswer(index, choiceIndex)}
              type="radio"
            />
            <span>{choice}</span>
          </label>
        ))}
      </div>
      {graded && (
        <div className="mt-3 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <p className={answer === question.correct_index ? 'font-semibold text-emerald-800' : 'font-semibold text-rose-800'}>
            {answer === question.correct_index ? 'Correct' : 'Incorrect'}
          </p>
          <p><strong>Correct answer</strong> · {question.choices[question.correct_index]}</p>
          <p className="mt-1">{question.explanation}</p>
        </div>
      )}
    </fieldset>
  );
}

export default function App() {
  const [attempt, setAttempt] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [score, setScore] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [answerError, setAnswerError] = useState('');

  async function generate(event) {
    event.preventDefault();
    if (pending) return;
    setError('');
    if (!apiUrl) {
      setError('Quiz generation is unavailable because the API URL is missing.');
      return;
    }

    const settings = new FormData(event.currentTarget);
    const topic = settings.get('topic');
    const difficulty = settings.get('difficulty');
    const count = Number(settings.get('count'));
    setPending(true);
    try {
      const response = await fetch(`${apiUrl}/api/quizzes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, difficulty, count }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(data?.questions)) {
        throw new Error(data?.error || 'Could not generate a quiz. Try again.');
      }
      setAttempt({ topic, difficulty, questions: data.questions });
      setAnswers(Array(data.questions.length).fill(null));
      setScore(null);
      setAnswerError('');
    } catch (failure) {
      setError(failure instanceof TypeError ? 'Could not reach the quiz API. Try again.' : failure.message);
    } finally {
      setPending(false);
    }
  }

  function selectAnswer(index, choice) {
    setAnswers((previous) => previous.map((answer, i) => i === index ? choice : answer));
    setAnswerError('');
  }

  function grade(event) {
    event.preventDefault();
    try {
      setScore(scoreQuiz(attempt.questions, answers));
      setAnswerError('');
    } catch (failure) {
      setAnswerError(failure.message);
    }
  }

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-8 sm:py-16">
      <header className="border-l-4 border-violet-600 pl-4 sm:pl-6">
        <h1 className="text-4xl font-bold tracking-tight text-slate-950 sm:text-5xl">Terraform Quiz Forge</h1>
        <p className="mt-3 text-base text-slate-600">
          Practice Terraform with topic-based quizzes and get an explanation for every answer.
        </p>
      </header>

      <section aria-labelledby="settings-title" className="card mt-8">
        <h2 id="settings-title" className="text-xl font-semibold">Quiz settings</h2>
        <form className="mt-4" onSubmit={generate}>
          <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
            <legend className="sr-only">Choose quiz settings</legend>
            <SettingsSelect label="Topic" name="topic" options={topics} />
            <SettingsSelect label="Difficulty" name="difficulty" options={['Beginner', 'Intermediate']} />
            <SettingsSelect label="Questions" name="count" options={[3, 5]} />
          </fieldset>
          <button className={`mt-6 ${buttonStyle}`} type="submit" disabled={pending}>
            {pending ? 'Generating…' : 'Generate Quiz'}
          </button>
          <p role="status" className="mt-2 text-sm text-slate-600">
            {pending ? 'Writing your questions. This can take up to a minute.' : ''}
          </p>
          {error && <p role="alert" className="mt-2 text-sm font-medium text-rose-800">{error}</p>}
        </form>
      </section>

      {attempt && (
        <section aria-labelledby="quiz-title" className="card mt-6">
          <h2 id="quiz-title" className="text-xl font-semibold">{attempt.topic}</h2>
          <p className="mt-1 text-sm text-slate-600">{attempt.difficulty} · {attempt.questions.length} questions</p>
          <div role="status">
            {score !== null && (
              <p className="mt-4 rounded-lg bg-violet-100 px-4 py-3 font-semibold text-violet-950">
                Score · {score} / {attempt.questions.length}
              </p>
            )}
          </div>
          <form onSubmit={grade} className="mt-6 grid gap-6">
            {attempt.questions.map((question, index) => (
              <Question
                key={index}
                question={question}
                index={index}
                answer={answers[index]}
                graded={score !== null}
                onAnswer={selectAnswer}
              />
            ))}
            {score === null && (
              <div>
                <button type="submit" className={buttonStyle}>Check Answers</button>
                {answerError && <p role="alert" className="mt-2 text-sm font-medium text-rose-800">{answerError}</p>}
              </div>
            )}
          </form>
        </section>
      )}
    </main>
  );
}
