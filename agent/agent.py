from google.adk.agents import LlmAgent
from google.adk.apps import App
from google.adk.runners import InMemoryRunner
from pydantic import BaseModel, Field


class Question(BaseModel):
    prompt: str
    choices: list[str]
    correct_index: int = Field(ge=0, le=3)
    explanation: str


class Quiz(BaseModel):
    questions: list[Question]


quiz_agent = LlmAgent(
    name="terraform_quiz_writer",
    model="gemini-3.5-flash",
    instruction=(
        "Write the requested number of Terraform multiple-choice questions in English. "
        "Beginner questions test basic concepts. Intermediate questions use short scenarios. "
        "Ground every correct answer in the supplied reference notes. "
        "Give four distinct choices with exactly one correct answer per question. "
        "Use a zero-based correct_index. Explain each correct answer briefly."
    ),
    output_schema=Quiz,
)


async def generate_quiz(
    topic: str, notes: list[str], difficulty: str, count: int
) -> Quiz:
    app = App(name="terraform_quiz_forge", root_agent=quiz_agent)
    runner = InMemoryRunner(app=app)
    reference = "\n".join(f"- {note}" for note in notes)

    try:
        events = await runner.run_debug(
            f"Topic: {topic}\nDifficulty: {difficulty}\n"
            f"Question count: {count}\nReference notes:\n{reference}",
            quiet=True,
        )
    finally:
        await runner.close()

    for event in reversed(events):
        if event.is_final_response() and event.content:
            text = "".join(
                part.text for part in event.content.parts or []
                if part.text and not part.thought
            )
            if text:
                quiz = Quiz.model_validate_json(text)
                if len(quiz.questions) != count or any(
                    len(q.choices) != 4
                    or len({choice.strip().casefold() for choice in q.choices}) != 4
                    or any(not choice.strip() for choice in q.choices)
                    for q in quiz.questions
                ):
                    raise ValueError("The agent returned an invalid quiz.")
                return quiz

    raise RuntimeError("The agent did not return a quiz.")
