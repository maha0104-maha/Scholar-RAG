"""LangChain integration. Each function returns None when the package is not installed."""
from __future__ import annotations

from typing import Dict, List, Optional


def splitter_available() -> bool:
    try:
        import langchain_text_splitters  # noqa: F401

        return True
    except ImportError:
        return False


def groq_available() -> bool:
    try:
        import langchain_groq  # noqa: F401

        return True
    except ImportError:
        return False


def split_words(words: List[str], chunk_size: int, overlap: int) -> Optional[List[List[int]]]:
    """Splits with RecursiveCharacterTextSplitter, measured in words. Returns [start, end) word ranges."""
    if not splitter_available() or not words:
        return None
    from langchain_text_splitters import RecursiveCharacterTextSplitter

    splitter = RecursiveCharacterTextSplitter(chunk_size=chunk_size, chunk_overlap=overlap,
                                              length_function=lambda s: len(s.split()), separators=[" ", ""])
    ranges, previous, end = [], -1, 0
    for piece in splitter.split_text(" ".join(words)):
        part = piece.split()
        # A piece starts at most `overlap` words before the previous end; this stops repeated text matching too early.
        first = max(previous + 1, end - overlap)
        start = next((i for i in range(first, len(words)) if words[i : i + len(part)] == part), None)
        if not part or start is None:
            return None  # cannot track pages reliably: use the built-in chunker
        ranges.append([start, start + len(part)])
        previous, end = start, start + len(part)
    return ranges


def chat_groq(model: str, api_key: str, system: str, prompt: str, max_tokens: int) -> Dict:
    """One Groq chat call through LangChain's ChatGroq."""
    from langchain_groq import ChatGroq

    extra = {"reasoning_effort": "low"} if "gpt-oss" in model else {}
    llm = ChatGroq(model=model, api_key=api_key, temperature=0.1, max_tokens=max_tokens,
                   timeout=120, max_retries=2, **extra)
    message = llm.invoke([("system", system), ("human", prompt)])
    usage = getattr(message, "usage_metadata", None) or {}
    return {"text": message.content if isinstance(message.content, str) else "",
            "prompt_tokens": usage.get("input_tokens"), "completion_tokens": usage.get("output_tokens"),
            "truncated": (message.response_metadata or {}).get("finish_reason") == "length"}
