"""Optional check against real exported chats kept outside the repo.

Set ASDS_SAMPLE_DIR to a folder containing the PDFs named below. Skipped otherwise,
so no real conversation text ever needs to be committed.
"""

import os
from pathlib import Path

import pytest

from app.pdf_extract import extract_pdf_text
from app.splitter import split_chat

SAMPLE_DIR = os.environ.get("ASDS_SAMPLE_DIR")
EXPECTED_PAIRS = {
    "claude_dialogue_2.pdf": 18,
    "poetry_chat_dialogue.pdf": 17,
    "chatgpt_dialogue_1.pdf": 21,
}


@pytest.mark.skipif(not SAMPLE_DIR, reason="ASDS_SAMPLE_DIR not set")
@pytest.mark.parametrize("name,expected", EXPECTED_PAIRS.items())
def test_real_sample_pair_counts(name, expected):
    chat = split_chat(extract_pdf_text((Path(SAMPLE_DIR) / name).read_bytes())["text"])
    assert len(chat["pairs"]) == expected
    assert chat["unpaired"] == []