"""The analyst's check that each explicit requirement quotes the request."""

import unicodedata

from agents.analyst import Requirements, _normalize, check_against_prompt


def problems(quote: str, prompt: str) -> list[str]:
    reqs = Requirements(
        app_summary="An app",
        requirements=[
            {"id": "R1", "kind": "explicit", "statement": "It works", "source_quote": quote}
        ],
        out_of_scope=[],
        assumptions=[],
    )
    return check_against_prompt(reqs, prompt)


def test_english_quote_matches_regardless_of_case_and_punctuation():
    prompt = "A tip calculator: bill amount, tip percent, number of people"
    assert problems("Bill amount", prompt) == []
    assert problems("tip percent, number of people", prompt) == []


def test_curly_apostrophes_match_straight_ones():
    assert problems("don’t lose my notes", "A notes app, I don't lose my notes") == []


def test_quote_not_in_request_is_refused():
    assert "does not appear" in problems("dark mode", "A tip calculator")[0]


def test_short_quote_is_refused():
    assert "too short" in problems("a", "A tip calculator")[0]


def test_hindi_quote_in_request_passes():
    assert problems("किराने की सूची", "मेरे दोस्तों के लिए किराने की सूची बनाओ") == []


def test_hindi_word_differing_only_in_vowel_sign_is_refused():
    # दिन (day) and दान (gift) share their consonants. Vowel signs used to be
    # dropped, so this quote passed though the request never says it.
    assert "does not appear" in problems("दिन", "गरीबों को दान दो")[0]


def test_tamil_word_differing_only_in_vowel_sign_is_refused():
    assert "does not appear" in problems("தினம்", "தானம் செய்")[0]


def test_vowel_signs_are_kept():
    assert _normalize("सूची") == "सूची"


def test_composed_and_decomposed_letters_match():
    decomposed = unicodedata.normalize("NFD", "café menu")
    assert problems("Café menu", f"A {decomposed} for my shop") == []
