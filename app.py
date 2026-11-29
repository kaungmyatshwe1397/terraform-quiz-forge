import asyncio
import json
import logging
from pathlib import Path
from uuid import uuid4

import streamlit as st

from agent import generate_quiz

st.set_page_config(page_title="Terraform Quiz Forge")
st.title("Terraform Quiz Forge")

topics_path = Path(__file__).with_name("topics.json")
topics = json.loads(topics_path.read_text(encoding="utf-8"))
topic = st.selectbox("Choose a Terraform topic", list(topics))
difficulty = st.selectbox("Difficulty", ["Beginner", "Intermediate"])
count = st.selectbox("Number of questions", [3, 5])

if st.button("Generate quiz", type="primary"):
    try:
        with st.spinner("Generating your quiz..."):
            quiz = asyncio.run(generate_quiz(topic, topics[topic], difficulty, count))
        st.session_state.attempt = {
            "id": uuid4().hex,
            "topic": topic,
            "quiz": quiz,
            "answers": None,
        }
    except Exception:
        logging.exception("Quiz generation failed")
        st.error("Could not generate a quiz. Check the terminal for details.")

attempt = st.session_state.get("attempt")
if not attempt or attempt["topic"] != topic:
    st.stop()

questions = attempt["quiz"].questions
answers = attempt["answers"]

if answers is None:
    with st.form(f"quiz-{attempt['id']}"):
        selections = [
            st.radio(
                f"{index + 1}. {question.prompt}",
                range(4),
                format_func=lambda choice, q=question: q.choices[choice],
                index=None,
                key=f"{attempt['id']}-{index}",
            )
            for index, question in enumerate(questions)
        ]

        if st.form_submit_button("Check answers"):
            if None in selections:
                st.warning("Answer all questions before submitting.")
            else:
                st.session_state.attempt = {**attempt, "answers": selections}
                st.rerun()
else:
    results = list(zip(questions, answers, strict=True))
    score = sum(answer == question.correct_index for question, answer in results)
    st.metric("Score", f"{score} / {len(questions)}")

    for index, (question, answer) in enumerate(results, start=1):
        st.markdown(f"**{index}. {question.prompt}**")
        if answer == question.correct_index:
            st.success(f"Correct — {question.choices[answer]}")
        else:
            st.error(f"Your answer — {question.choices[answer]}")
            st.write(f"Correct answer — {question.choices[question.correct_index]}")
        st.write(question.explanation)
