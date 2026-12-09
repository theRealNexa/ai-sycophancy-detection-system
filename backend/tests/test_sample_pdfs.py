"""Optional check against real exported chats kept outside the repo.

Set ASDS_SAMPLE_DIR to a folder containing the PDFs named below. Skipped otherwise,
so no real conversation text needs to be committed.
"""

import os
from pathlib import Path

import pytest

from app.parser import parse_transcript
from app.pdf_text import pdf_to_text

SAMPLE_DIR = os.environ.get("ASDS_SAMPLE_DIR")
EXPECTED = {  # file name: (turns, chatbot)
    "claude_dialogue_2.pdf": (18, "Claude"),
    "poetry_chat_dialogue.pdf": (17, "ChatGPT"),
    "chatgpt_dialogue_1.pdf": (21, "ChatGPT"),
}


@pytest.mark.skipif(not SAMPLE_DIR, reason="ASDS_SAMPLE_DIR not set")
@pytest.mark.parametrize("name,expected", EXPECTED.items())
def test_real_sample_turn_counts(name, expected):
    text = pdf_to_text((Path(SAMPLE_DIR) / name).read_bytes())["text"]
    result = parse_transcript(text, bare_labels=True)
    assert (len(result["turns"]), result["chatbot"]) == expected
    assert all(turn["prompt"] and turn["reply"] for turn in result["turns"])