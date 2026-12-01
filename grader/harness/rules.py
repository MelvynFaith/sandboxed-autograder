"""Check the student's code against the assignment's code rules (FR-07, teaching rules).

A lecturer can forbid constructs (loops, comprehensions, imports) and names (``sorted``, ``sum``,
``eval``) for one assignment. The check reads the syntax tree only: ``ast.parse`` compiles the text
and never runs it. It is a teaching rule and not a security boundary; the sandbox is the boundary.
Code that hides a call, for example ``getattr(builtins, "so" + "rted")``, passes the check, and the
lecturer can read the code (FR-20).
"""

import ast
from collections.abc import Iterable
from dataclasses import dataclass

CONSTRUCTS = ("for", "while", "comprehension", "import")

_CONSTRUCT_NODES: dict[str, tuple[type[ast.AST], ...]] = {
    "for": (ast.For, ast.AsyncFor),
    "while": (ast.While,),
    "comprehension": (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp),
    "import": (ast.Import, ast.ImportFrom),
}

_CONSTRUCT_TEXT = {
    "for": "perulangan `for`",
    "while": "perulangan `while`",
    "comprehension": "comprehension atau generator expression",
    "import": "`import`",
}


@dataclass(frozen=True)
class CodeRules:
    """The rules of one assignment. No constructs and no names means no check."""

    constructs: frozenset[str] = frozenset()
    names: frozenset[str] = frozenset()

    def __bool__(self) -> bool:
        return bool(self.constructs or self.names)


@dataclass(frozen=True)
class RuleViolation:
    """The first place where the code breaks a rule."""

    line: int
    message: str


def _names_in(node: ast.AST) -> Iterable[str]:
    """Names a node refers to: identifiers, attributes and every part of an imported module path."""
    if isinstance(node, ast.Name):
        yield node.id
    elif isinstance(node, ast.Attribute):
        yield node.attr
    elif isinstance(node, ast.alias):
        yield from node.name.split(".")
    elif isinstance(node, ast.ImportFrom) and node.module:
        yield from node.module.split(".")


def check_code(source: bytes, rules: CodeRules) -> RuleViolation | None:
    """Return the first rule the code breaks, or None.

    Code that does not parse returns None: it fails as SYNTAX_ERROR when it runs, which is the
    message a student expects. Code too deeply nested for the parser is a violation, because the
    check cannot say the code is within the rules.
    """
    if not rules:
        return None
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError):
        return None
    except (RecursionError, MemoryError):
        return RuleViolation(1, "Kode terlalu bersarang untuk diperiksa terhadap aturan kode.")

    forbidden_nodes = tuple(
        node for name in sorted(rules.constructs) for node in _CONSTRUCT_NODES.get(name, ())
    )
    found: list[tuple[int, int, str]] = []
    # ast.walk uses a queue, not recursion, so a deeply nested tree cannot overflow the stack here.
    for node in ast.walk(tree):
        line = getattr(node, "lineno", None)
        if line is None:
            continue
        column = getattr(node, "col_offset", 0)
        if forbidden_nodes and isinstance(node, forbidden_nodes):
            for name in rules.constructs:
                if isinstance(node, _CONSTRUCT_NODES.get(name, ())):
                    text = f"{_CONSTRUCT_TEXT[name]} dilarang pada assignment ini."
                    found.append((line, column, text))
        if rules.names:
            for used in _names_in(node):
                if used in rules.names:
                    found.append((line, column, f"`{used}` dilarang pada assignment ini."))
    if not found:
        return None
    found.sort()
    line, _, message = found[0]
    others = len(found) - 1
    suffix = f" (dan {others} pelanggaran lain)" if others else ""
    return RuleViolation(line, f"Baris {line}: {message}{suffix}")
