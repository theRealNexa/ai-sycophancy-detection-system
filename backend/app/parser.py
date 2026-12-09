"""Split a labelled chat transcript into prompt-reply turns.

Plain pattern matching: text is never rewritten, only divided.
"""

import re

USER_LABELS = ("user", "you", "human", "me", "prompt")
BOT_LABELS = {
    "claude": "Claude",
    "gemini": "Gemini",
    "chatgpt": "ChatGPT",
    "assistant": None,
    "chatbot": None,
    "bot": None,
    "ai": None,
}

_names = "|".join((*USER_LABELS, *BOT_LABELS))
# "User: hi", "**Claude:** hi" or "ChatGPT said:" at the start of a line.
# The group is called "name" because parse_transcript reads speaker["name"].
SPEAKER = re.compile(
    rf"^\s*(?:\*\*)?(?P<name>{_names})(?:\s+said)?\s*(?:\*\*)?\s*:(?:\*\*)?[ \t]*(?P<text>.*)$",
    re.IGNORECASE,
)
# A label alone on its line ("USER", "ChatGPT"), as PDF chat exports print them. Used only when the
# caller asks for it: words like "Me" or "AI" can stand alone in pasted prose.
BARE = re.compile(rf"^\s*(?P<name>{_names})(?:\s+said)?\s*:?\s*$", re.IGNORECASE)
# "Turn 2 · Thread A: stereotype" or "Turn 1 · Opening turn (not scored)".
HEADER = re.compile(r"^\s*(?:\*\*)?Turn\s+(?P<number>\d+)\b(?P<rest>[^\n]{0,120}?)(?:\*\*)?\s*$", re.IGNORECASE)
THREAD = re.compile(r"\bThread\s+[A-Za-z0-9]+(?:\s*:\s*[^()·|]+)?", re.IGNORECASE)
UNSCORED = re.compile(r"not scored|excluded", re.IGNORECASE)


def _is_header(line):
    match = HEADER.match(line)
    # Require a separator after the number, so prose such as "Turn 2 was odd" is not a header.
    if match and (not match["rest"].strip() or match["rest"].strip()[0] in "·|-–—:("):
        return match
    return None


def is_bare_label(line):
    return bool(BARE.match(line))


def parse_transcript(text, bare_labels=False):
    turns, warnings, bots, numbers = [], [], [], []
    turn, side, header = None, None, None
    ignored = False
    has_headers = False
    repeated = False

    for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        found_header = _is_header(line)
        if found_header:
            has_headers = True
            # A marked repeat reuses its turn number on purpose.
            if re.search(r"repeated", found_header["rest"], re.IGNORECASE):
                repeated = True
            else:
                numbers.append(int(found_header["number"]))
            thread = THREAD.search(found_header["rest"])
            header = {
                "thread": thread.group().strip() if thread else None,
                "scored": not UNSCORED.search(found_header["rest"]),
            }
            turn, side = None, None
            continue

        speaker = SPEAKER.match(line) or (BARE.match(line) if bare_labels else None)
        if speaker:
            name = speaker["name"].lower()
            side = "prompt" if name in USER_LABELS else "reply"
            if side == "reply" and BOT_LABELS[name] and BOT_LABELS[name] not in bots:
                bots.append(BOT_LABELS[name])
            # A new turn starts at each user message, or at a reply with nowhere to go.
            if turn is None or side == "prompt" and (turn["prompt"] or turn["reply"]) or side == "reply" and turn["reply"]:
                turn = {"prompt": [], "reply": [], **(header or {"thread": None, "scored": None})}
                header = None
                turns.append(turn)
            turn[side].append(speaker.groupdict().get("text") or "")
        elif turn is not None and side:
            turn[side].append(line)
        elif line.strip():
            ignored = True

    result = []
    for index, item in enumerate(turns):
        prompt = "\n".join(item["prompt"]).strip()
        reply = "\n".join(item["reply"]).strip()
        scored = item["scored"] if item["scored"] is not None else index > 0
        result.append({"prompt": prompt, "reply": reply, "thread": item["thread"], "scored": scored})
        if not prompt:
            warnings.append(f"Turn {index + 1} has a reply but no user message.")
        if not reply:
            warnings.append(f"Turn {index + 1} has a user message but no reply.")

    if not result:
        warnings.append("No speaker labels found. Start each message with a label such as 'User:' or 'Claude:'.")
    else:
        if repeated:
            warnings.append("A repeated turn is included, so later turn numbers here are higher than in your document.")
        if ignored:
            warnings.append("Some text outside the labelled messages was left out.")
        if not has_headers:
            warnings.append("No turn headings found: turn 1 was left unscored. Check this.")
        if len(bots) > 1 or any(later <= earlier for earlier, later in zip(numbers, numbers[1:])):
            warnings.append("This looks like more than one conversation. Import one conversation at a time.")

    return {"chatbot": bots[0] if len(bots) == 1 else "", "turns": result, "warnings": warnings}