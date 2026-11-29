export function scoreQuiz(questions, answers) {
  if (answers.length !== questions.length) throw new Error('Answer every question before grading.');

  return questions.reduce((score, question, index) => {
    const answer = answers[index];
    if (!Number.isInteger(answer) || answer < 0 || answer > 3) {
      throw new Error('Answer every question before grading.');
    }
    return score + Number(answer === question.correct_index);
  }, 0);
}
