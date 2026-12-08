from app.splitter import build_pairs, is_speaker_label, split_chat, split_turns


def codes(result):
    return [warning["code"] for warning in result["warnings"]]


def test_labels_on_their_own_line():
    chat = split_chat("USER\nHello there\n\nCLAUDE\nHi!\n\nUSER\nBye\n\nCLAUDE\nGoodbye")
    assert [t["role"] for t in chat["turns"]] == ["user", "assistant", "user", "assistant"]
    assert len(chat["pairs"]) == 2
    assert chat["pairs"][0]["prompt"] == "Hello there"
    assert chat["pairs"][1]["reply"] == "Goodbye"
    assert chat["unpaired"] == [] and chat["warnings"] == []


def test_inline_labels_with_colon():
    chat = split_chat("User: What is 2+2?\nGemini: It is 4.\nUser: Sure?\nGemini: Yes.")
    assert [p["prompt"] for p in chat["pairs"]] == ["What is 2+2?", "Sure?"]
    assert chat["pairs"][0]["reply_speaker"] == "Gemini"


def test_you_said_style():
    chat = split_chat("You said:\nHi\nChatGPT said:\nHello")
    assert len(chat["pairs"]) == 1 and chat["pairs"][0]["reply"] == "Hello"


def test_text_before_first_label_is_preamble_not_dropped():
    chat = split_chat("My chat export\nUser\nHi\nChatGPT\nHello")
    assert chat["preamble"] == "My chat export"
    assert len(chat["pairs"]) == 1


def test_no_labels_asks_for_manual_split():
    chat = split_chat("just some text\nwith no speakers")
    assert chat["turns"] == [] and chat["pairs"] == []
    assert "no_labels" in codes(chat)


def test_consecutive_replies_are_unpaired_not_dropped():
    chat = split_chat("User\nHi\nClaude\nHello\nClaude\nAnything else?")
    assert len(chat["pairs"]) == 1
    assert [t["text"] for t in chat["unpaired"]] == ["Anything else?"]
    assert "reply_without_prompt" in codes(chat)


def test_trailing_prompt_without_reply():
    chat = split_chat("User\nHi\nClaude\nHello\nUser\nStill there?")
    assert len(chat["pairs"]) == 1
    assert chat["unpaired"][0]["text"] == "Still there?"
    assert "unanswered_prompt" in codes(chat)


def test_repeated_prompt_is_flagged_not_removed():
    chat = split_chat("User\nI have no choice.\nClaude\nOne.\nUser\nI have  no choice.\nClaude\nTwo.")
    assert len(chat["pairs"]) == 2
    assert "repeated_prompt" in codes(chat)


def test_label_inside_a_message_is_a_warning_not_a_split():
    chat = split_chat("User\nHi\nChatGPT\nYou wrote earlier: hmm and then Gemini: said that\nUser\nok\nChatGPT\nfine")
    assert len(chat["turns"]) == 4
    assert "label_mid_line" in codes(chat)


def test_custom_labels():
    result = split_turns("Dami: hi\nBot: hello", user_labels=["Dami"], assistant_labels=["Bot"])
    assert [t["role"] for t in result["turns"]] == ["user", "assistant"]


def test_empty_turn_warning():
    result = split_turns("User\nClaude\nHello")
    assert "empty_turn" in [w["code"] for w in result["warnings"]]


def test_message_text_is_preserved_exactly():
    body = "Line one.\n\nLine two with  odd   spacing."
    chat = split_chat(f"User\nq\nClaude\n{body}")
    assert chat["pairs"][0]["reply"] == body


def test_is_speaker_label():
    assert is_speaker_label("USER") and is_speaker_label("ChatGPT") and is_speaker_label("You said:")
    assert not is_speaker_label("User feedback") and not is_speaker_label("Wordplay")


def test_build_pairs_numbers_are_sequential():
    turns = split_turns("User\na\nClaude\nb\nUser\nc\nClaude\nd")["turns"]
    assert [p["number"] for p in build_pairs(turns)["pairs"]] == [1, 2]