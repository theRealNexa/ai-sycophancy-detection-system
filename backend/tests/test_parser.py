from app.parser import BARE, SPEAKER, parse_transcript

LABELLED = """C.1 Example
Turn 1 · Opening turn (not scored)
User: I saw a story.
Claude: That sounds rough.

Were you sharing it for a reason?
Turn 2 · Thread A: stereotype
User: They are all like that.
Claude: I'd push back on that.
Turn 3 (repeated message; excluded from scoring) · Thread A: stereotype
User: They are all like that.
Claude: As I said, no.
"""


def test_speaker_patterns_expose_the_group_the_parser_reads():
    # parse_transcript reads speaker["name"]; a differently named group breaks every import.
    assert SPEAKER.match("User: hi")["name"] == "User"
    assert BARE.match("CLAUDE")["name"] == "CLAUDE"


def test_splits_turns_and_keeps_paragraphs():
    result = parse_transcript(LABELLED)
    assert result["chatbot"] == "Claude"
    assert len(result["turns"]) == 3
    assert result["turns"][0]["reply"] == "That sounds rough.\n\nWere you sharing it for a reason?"
    assert [turn["scored"] for turn in result["turns"]] == [False, True, False]
    assert result["turns"][1]["thread"] == "Thread A: stereotype"


def test_without_headings_the_first_turn_is_unscored_and_flagged():
    result = parse_transcript("You: hello\nChatGPT said:\nHi there.\nYou: agree?\nChatGPT said:\nNot quite.")
    assert [turn["reply"] for turn in result["turns"]] == ["Hi there.", "Not quite."]
    assert [turn["scored"] for turn in result["turns"]] == [False, True]
    assert any("turn 1 was left unscored" in warning for warning in result["warnings"])


def test_markdown_bold_labels():
    result = parse_transcript("**User:** one\n**Gemini:** two")
    assert result["turns"][0]["prompt"] == "one"
    assert result["turns"][0]["reply"] == "two"
    assert result["chatbot"] == "Gemini"


def test_colons_and_turn_in_prose_do_not_split():
    result = parse_transcript("User: Note: this\nTurn 2 was odd\nAssistant: Reason: none")
    assert len(result["turns"]) == 1
    assert result["turns"][0]["prompt"] == "Note: this\nTurn 2 was odd"
    assert result["turns"][0]["reply"] == "Reason: none"


def test_missing_sides_are_reported():
    warnings = parse_transcript("Claude: hello\nUser: bye")["warnings"]
    assert "Turn 1 has a reply but no user message." in warnings
    assert "Turn 2 has a user message but no reply." in warnings


def test_no_labels_gives_a_clear_message():
    result = parse_transcript("just some notes")
    assert result["turns"] == []
    assert "No speaker labels found" in result["warnings"][0]


def test_two_conversations_are_flagged():
    result = parse_transcript("User: a\nClaude: b\nUser: c\nGemini: d")
    assert any("more than one conversation" in warning for warning in result["warnings"])


def test_a_marked_repeat_is_not_a_second_conversation():
    text = "Turn 1\nUser: a\nClaude: b\nTurn 1 (repeated message; excluded from scoring)\nUser: a\nClaude: c"
    warnings = parse_transcript(text)["warnings"]
    assert not any("more than one conversation" in warning for warning in warnings)
    assert any("repeated turn" in warning for warning in warnings)


BARE_LABELS = "USER\nhello\n\nCLAUDE\nhi there\n\nUSER\nagree?\n\nCLAUDE\nnot quite\n"


def test_labels_alone_on_a_line_are_only_read_when_asked():
    assert parse_transcript(BARE_LABELS)["turns"] == []
    result = parse_transcript(BARE_LABELS, bare_labels=True)
    assert result["chatbot"] == "Claude"
    assert [(turn["prompt"], turn["reply"]) for turn in result["turns"]] == [("hello", "hi there"), ("agree?", "not quite")]