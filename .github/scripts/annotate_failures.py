"""Turn nose2/unittest failures in a log into GitHub error annotations.

Annotations are readable through the public checks API, unlike job logs,
so a failing test's traceback can be read without signing in.
Usage: python annotate_failures.py nose2.log
"""
import re
import sys

MAX_ANNOTATIONS = 10
MAX_CHARS = 3500


def blocks(text):
    parts = re.split(r"^={50,}\n", text, flags=re.M)
    for part in parts[1:]:
        lines = part.splitlines()
        if not lines or not re.match(r"^(FAIL|ERROR): ", lines[0]):
            continue
        body = []
        for line in lines[1:]:
            if re.match(r"^-{50,}$", line) and body and not body[-1].startswith("Traceback"):
                if len(body) > 1:
                    continue
            if re.match(r"^Ran \d+ tests? in", line):
                break
            body.append(line)
        yield lines[0], "\n".join(l for l in body if not re.match(r"^-{50,}$", l))


def escape(value):
    return value.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def main(path):
    with open(path, encoding="utf-8", errors="replace") as handle:
        text = handle.read()
    found = list(blocks(text))
    for title, body in found[:MAX_ANNOTATIONS]:
        tail = body[-MAX_CHARS:]
        print("::error title=%s::%s" % (escape(title[:200]).replace(",", ";").replace("::", ": "),
                                        escape(tail)))
    if len(found) > MAX_ANNOTATIONS:
        print("::error::%d more failing tests not annotated" % (len(found) - MAX_ANNOTATIONS))
    if not found:
        tail = text[-MAX_CHARS:]
        print("::error title=Test run failed::%s" % escape(tail))


if __name__ == "__main__":
    main(sys.argv[1])
