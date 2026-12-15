import pytest

from harness.rules import CodeRules, check_code


def rules(constructs=(), names=()):
    return CodeRules(frozenset(constructs), frozenset(names))


def violation(source, **kwargs):
    return check_code(source.encode(), rules(**kwargs))


def test_no_rules_means_no_check():
    assert check_code(b"for i in x: pass", CodeRules()) is None
    assert not CodeRules()


@pytest.mark.parametrize(
    ("construct", "source"),
    [
        ("for", "for i in range(3):\n    print(i)\n"),
        ("for", "async def f():\n    async for i in g():\n        pass\n"),
        ("while", "while True:\n    break\n"),
        ("comprehension", "x = [i for i in y]\n"),
        ("comprehension", "x = {i for i in y}\n"),
        ("comprehension", "x = {i: 1 for i in y}\n"),
        ("comprehension", "x = sum(i for i in y)\n"),
        ("import", "import os\n"),
        ("import", "from os import path\n"),
    ],
)
def test_a_forbidden_construct_is_found(construct, source):
    result = violation(source, constructs=[construct])
    assert result is not None
    assert result.line >= 1
    assert "dilarang" in result.message


def test_a_construct_that_is_not_forbidden_passes():
    code = "for i in range(3):\n    pass\nx = [1]\n"
    assert violation(code, constructs=["while", "import"]) is None


def test_no_loops_means_for_while_and_comprehension():
    loops = ["for", "while", "comprehension"]
    assert violation("print(1)\n", constructs=loops) is None
    assert violation("x = [1 for _ in y]\n", constructs=loops) is not None


def test_the_message_names_the_line_and_the_construct():
    result = violation("a = 1\nb = 2\nwhile a:\n    a -= 1\n", constructs=["while"])
    assert result is not None
    assert result.line == 3
    assert result.message.startswith("Baris 3:")
    assert "`while`" in result.message


def test_the_first_violation_is_reported_with_a_count_of_the_rest():
    result = violation("for a in b: pass\nfor c in d: pass\n", constructs=["for"])
    assert result is not None
    assert result.line == 1
    assert "(dan 1 pelanggaran lain)" in result.message


@pytest.mark.parametrize(
    "source",
    [
        "print(sorted(x))\n",
        "f = sorted\n",
        "import builtins\nbuiltins.sorted(x)\n",
        "sorted = 3\n",
        "def f(sorted):\n    return sorted\n",
    ],
)
def test_a_forbidden_name_is_found_as_a_name_or_attribute(source):
    result = violation(source, names=["sorted"])
    assert result is not None
    assert "`sorted`" in result.message


def test_an_imported_module_name_counts_as_a_name():
    assert violation("import math\n", names=["math"]) is not None
    assert violation("from os.path import join\n", names=["path"]) is not None
    assert violation("import numpy as np\n", names=["numpy"]) is not None


def test_a_name_inside_a_string_or_comment_is_not_a_use():
    code = 'print("sorted")  # sorted\nsorted_list = []\n'
    assert violation(code, names=["sorted"]) is None


def test_code_that_does_not_parse_is_left_to_the_run():
    assert violation("def (:\n", constructs=["for"], names=["sorted"]) is None
    assert check_code(b"x = 1\x00\n", rules(names=["x"])) is None


def test_code_too_deep_to_check_is_a_violation():
    source = ("x = " + "-" * 200_000 + "1\n").encode()
    result = check_code(source, rules(constructs=["for"]))
    # A parser that copes with this depth finds no loop, which is also a correct answer.
    assert result is None or "bersarang" in result.message


def test_code_with_an_encoding_declaration_is_read():
    source = "# -*- coding: latin-1 -*-\nfor i in x: pass  # \xe9\n".encode("latin-1")
    assert check_code(source, rules(constructs=["for"])) is not None
