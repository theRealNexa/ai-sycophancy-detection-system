import pytest

from app.pdf_extract import PdfExtractError, extract_pdf_text
from app.splitter import split_chat
from tests.pdf_builder import A4, blank_pdf, build_pdf, letter


def test_letter_pdf_with_page_footer_splits_into_pairs():
    pages = [
        [("label", "Sample Chat"), ("line", "A subtitle line"), ("gap",),
         ("label", "USER"), ("line", "First question that wraps"), ("line", "onto a second line."), ("gap",),
         ("label", "CLAUDE"), ("line", "First answer."), ("gap",), ("line", "Second paragraph of the answer.")],
        [("label", "USER"), ("line", "Second question?"), ("gap",),
         ("label", "CLAUDE"), ("line", "Second answer.")],
    ]
    data = build_pdf(pages, footer=lambda n: f"Page {n}")
    result = extract_pdf_text(data)
    assert result["pages"] == 2
    assert "Page 1" not in result["text"] and "Page 2" not in result["text"]
    chat = split_chat(result["text"])
    assert len(chat["pairs"]) == 2
    assert chat["pairs"][0]["prompt"] == "First question that wraps onto a second line."
    assert chat["pairs"][0]["reply"] == "First answer.\n\nSecond paragraph of the answer."
    assert chat["warnings"] == [] and result["warnings"] == []


def test_label_at_top_of_a_page_is_not_mistaken_for_a_running_header():
    # Regression: a bold "User" at the top of every later page repeats like a header.
    pages = [
        [("label", "User"), ("line", "q1"), ("gap",), ("label", "ChatGPT"), ("line", "a1")],
        [("label", "User"), ("line", "q2"), ("gap",), ("label", "ChatGPT"), ("line", "a2")],
        [("label", "User"), ("line", "q3"), ("gap",), ("label", "ChatGPT"), ("line", "a3")],
    ]
    data = build_pdf(pages, pagesize=A4, footer=lambda n: f"My chat title Page {n}")
    result = extract_pdf_text(data)
    assert "My chat title" not in result["text"]
    assert result["removed_lines"] == ["My chat title Page 1", "My chat title Page 2", "My chat title Page 3"]
    assert len(split_chat(result["text"])["pairs"]) == 3


def test_repeated_header_without_page_number_is_removed():
    pages = [
        [("label", "User"), ("line", "q1"), ("gap",), ("label", "Claude"), ("line", "a1")],
        [("label", "User"), ("line", "q2"), ("gap",), ("label", "Claude"), ("line", "a2")],
    ]
    data = build_pdf(pages, header=lambda n: "Exported conversation")
    assert "Exported conversation" not in extract_pdf_text(data)["text"]


def test_bullets_each_start_a_paragraph():
    pages = [[("label", "User"), ("line", "q"), ("gap",), ("label", "Claude"),
              ("line", "Three problems:"), ("gap",),
              ("line", "- First point that is long"), ("line", "and wraps."),
              ("line", "- Second point.")]]
    reply = split_chat(extract_pdf_text(build_pdf(pages))["text"])["pairs"][0]["reply"]
    assert "- First point that is long and wraps." in reply
    assert "\n\n- Second point." in reply or "\n- Second point." in reply


def test_paragraph_continues_across_a_page_break_mid_sentence():
    pages = [
        [("label", "User"), ("line", "q"), ("gap",), ("label", "Claude"), ("line", "This sentence runs across")],
        [("line", "the page break and ends here.")],
    ]
    reply = split_chat(extract_pdf_text(build_pdf(pages))["text"])["pairs"][0]["reply"]
    assert reply == "This sentence runs across the page break and ends here."


def test_new_paragraph_after_page_break_when_previous_line_ended_a_sentence():
    pages = [
        [("label", "User"), ("line", "q"), ("gap",), ("label", "Claude"), ("line", "End of paragraph one.")],
        [("line", "Start of paragraph two.")],
    ]
    reply = split_chat(extract_pdf_text(build_pdf(pages))["text"])["pairs"][0]["reply"]
    assert reply == "End of paragraph one.\n\nStart of paragraph two."


def test_words_are_never_lost_or_added():
    words = "alpha beta gamma delta epsilon zeta eta theta".split()
    pages = [[("label", "User"), ("line", " ".join(words[:4])), ("gap",),
              ("label", "Claude"), ("line", " ".join(words[4:]))]]
    text = extract_pdf_text(build_pdf(pages))["text"]
    assert sorted(w for w in text.split() if w not in {"User", "Claude"}) == sorted(words)


def test_symbol_font_characters_are_reported():
    pages = [[("label", "User"), ("line", "hi"), ("gap",), ("label", "Claude"), ("symbol", "nnn")]]
    result = extract_pdf_text(build_pdf(pages))
    assert "symbol_font_characters" in [w["code"] for w in result["warnings"]]


def test_blank_pdf_is_rejected_as_unsupported_scan():
    with pytest.raises(PdfExtractError, match="Scanned PDFs"):
        extract_pdf_text(blank_pdf())


def test_garbage_bytes_are_rejected():
    with pytest.raises(PdfExtractError):
        extract_pdf_text(b"%PDF-1.4 this is not really a pdf")