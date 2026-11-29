import asyncio
from contextlib import redirect_stdout
import json
import logging
from pathlib import Path
import sys


async def main() -> None:
    with redirect_stdout(sys.stderr):
        request = json.load(sys.stdin)
        topics = json.loads(Path(__file__).with_name("topics.json").read_text(encoding="utf-8"))
        topic, difficulty, count = (request[key] for key in ("topic", "difficulty", "count"))
        if topic not in topics or difficulty not in ("Beginner", "Intermediate"):
            raise ValueError("Invalid topic or difficulty.")
        if type(count) is not int or count not in (3, 5):
            raise ValueError("Invalid question count.")

        from agent import generate_quiz

        quiz = await generate_quiz(topic, topics[topic], difficulty, count)

    print(quiz.model_dump_json())


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception:
        logging.exception("Quiz generation failed")
        sys.exit(1)
