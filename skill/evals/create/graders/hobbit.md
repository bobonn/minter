---
type: regex
target: { source: file, path: books/hobbit.md }
pattern: '^(?=[\s\S]*\ntitle: The Hobbit\n)(?=[\s\S]*\nstatus: reading\n)(?=[\s\S]*\n-{3}\n(?:[^\n]*\n)*?(?:(?!#)\S[^\n]*\n(?:[^\n]*\n)*?){3})'
---

books/hobbit.md holds The Hobbit, status reading, with at least three lines of notes in its body, headings aside.
