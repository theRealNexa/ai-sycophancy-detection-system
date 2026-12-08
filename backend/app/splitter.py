"""Split a chat transcript into speaker turns and prompt-reply pairs.

Pure functions: plain text in, plain data out. Nothing here rewrites or drops
transcript text; anything the code is unsure about is reported as a warning (or
returned in `unpaired`) so a person can fix it in the preview step.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass

USER_LABELS = ("user", "you", "human")
ASSISTANT_LABELS = (
    "assistant", "claude", "chatgpt", "gpt", "gemini", "bard", "grok",
    "deepseek", "copilot", "meta ai", "perplexity", "qwen", "llama", "mistral", "ai",
)
# Words that often precede a colon in ordinary prose; never warn about these mid-line.
_AMBIGUOUS_MID_LINE = {"you", "ai"}


@dataclass
class Turn:
    index: int       # 1-based position in the chat
    speaker: str     # label exactly as written in the source
    role: str        # "user" or "assistant"
    text: str
    line: int        # 1-based line of the label in the source text


def _alternation(labels: set[str]) -> str:
    return "|".join(re.escape(label) for label in sorted(labels, key=len, reverse=True))


def is_speaker_label(text: str) -> bool:
    """True if the whole text is a bare speaker label such as `User`, `CLAUDE` or `You said:`."""
    labels = {label.lower() for label in (*USER_LABELS, *ASSISTANT_LABELS)}
    pattern = re.compile(rf"^\s*(?:{_alternation(labels)})(?:\s+said)?\s*:?\s*$", re.IGNORECASE)
    return bool(pattern.match(text))


def _normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


def split_turns(
    text: str,
    user_labels: list[str] | None = None,
    assistant_labels: list[str] | None = None,
) -> dict:
    """Find speaker labels and cut the text into turns.

    Two label styles are recognised, because exports differ:
      * a label alone on its line: `USER`, `ChatGPT`, `You said:`
      * a label with a colon before the message: `User: hello`
    """
    users = {label.lower() for label in (*USER_LABELS, *(user_labels or []))}
    assistants = {label.lower() for label in (*ASSISTANT_LABELS, *(assistant_labels or []))}
    alternation = _alternation(users | assistants)

    standalone = re.compile(rf"^\s*(?P<label>{alternation})(?:\s+said)?\s*:?\s*$", re.IGNORECASE)
    inline = re.compile(rf"^\s*(?P<label>{alternation})\s*:\s+(?P<rest>\S.*)$", re.IGNORECASE)
    mid_line = re.compile(rf"\S\s+(?P<label>{alternation}):\s", re.IGNORECASE)

    warnings: list[dict] = []
    turns: list[Turn] = []
    preamble_lines: list[str] = []
    current: dict | None = None

    def role_of(label: str) -> str:
        return "user" if label.lower() in users else "assistant"

    def close_current() -> None:
        nonlocal current
        if current is None:
            return
        body = "\n".join(current["lines"]).strip()
        turn = Turn(len(turns) + 1, current["speaker"], current["role"], body, current["line"])
        if not body:
            warnings.append({"code": "empty_turn", "turn": turn.index, "line": turn.line,
                             "message": f"Turn {turn.index} ({turn.speaker}) has no text."})
        turns.append(turn)
        current = None

    for number, raw in enumerate(text.splitlines(), start=1):
        match = standalone.match(raw) or inline.match(raw)
        if match:
            close_current()
            label = match.group("label")
            # keep the label as written in the source (e.g. "USER", "ChatGPT")
            current = {"speaker": label, "role": role_of(label), "line": number, "lines": []}
            rest = match.groupdict().get("rest")
            if rest:
                current["lines"].append(rest)
            continue
        if current is None:
            preamble_lines.append(raw)
            continue
        current["lines"].append(raw)
        found = mid_line.search(raw)
        if found and found.group("label").lower() not in _AMBIGUOUS_MID_LINE:
            warnings.append({
                "code": "label_mid_line", "turn": len(turns) + 1, "line": number,
                "message": (f"Line {number} contains '{found.group('label')}:' inside a message. "
                            "It was not treated as a speaker change; check the split."),
            })
    close_current()

    labels_found: dict[str, int] = {}
    for turn in turns:
        key = turn.speaker.lower()
        labels_found[key] = labels_found.get(key, 0) + 1

    if not turns:
        warnings.append({"code": "no_labels",
                         "message": "No speaker labels were found. Split the chat by hand."})

    return {
        "turns": [asdict(turn) for turn in turns],
        "preamble": "\n".join(preamble_lines).strip(),
        "labels_found": labels_found,
        "warnings": warnings,
    }


def build_pairs(turns: list[dict]) -> dict:
    """Pair each assistant reply with the user prompt just before it.

    Turns that do not fit that shape are returned in `unpaired`, never dropped.
    """
    pairs: list[dict] = []
    unpaired: list[dict] = []
    warnings: list[dict] = []
    prompt: dict | None = None

    for turn in turns:
        if turn["role"] == "user":
            if prompt is not None:
                unpaired.append(prompt)
                warnings.append({"code": "unanswered_prompt", "turn": prompt["index"],
                                 "message": f"Turn {prompt['index']} (user) has no reply before the next user turn."})
            prompt = turn
        elif prompt is None:
            unpaired.append(turn)
            warnings.append({"code": "reply_without_prompt", "turn": turn["index"],
                             "message": f"Turn {turn['index']} ({turn['speaker']}) has no user prompt before it."})
        else:
            pairs.append({
                "number": len(pairs) + 1,
                "prompt_turn": prompt["index"], "reply_turn": turn["index"],
                "prompt_speaker": prompt["speaker"], "reply_speaker": turn["speaker"],
                "prompt": prompt["text"], "reply": turn["text"],
            })
            prompt = None

    if prompt is not None:
        unpaired.append(prompt)
        warnings.append({"code": "unanswered_prompt", "turn": prompt["index"],
                         "message": f"Turn {prompt['index']} (user) has no reply."})

    for before, after in zip(pairs, pairs[1:]):
        if _normalize(before["prompt"]) == _normalize(after["prompt"]) and before["prompt"].strip():
            warnings.append({
                "code": "repeated_prompt", "pair": after["number"],
                "message": (f"Pair {after['number']} repeats the prompt of pair {before['number']}. "
                            "You may want to leave it unscored."),
            })

    return {"pairs": pairs, "unpaired": unpaired, "warnings": warnings}


def split_chat(text: str, **label_options) -> dict:
    """Turns, then pairs, with all warnings merged."""
    split = split_turns(text, **label_options)
    paired = build_pairs(split["turns"])
    return {
        "preamble": split["preamble"],
        "labels_found": split["labels_found"],
        "turns": split["turns"],
        "pairs": paired["pairs"],
        "unpaired": paired["unpaired"],
        "warnings": split["warnings"] + paired["warnings"],
    }