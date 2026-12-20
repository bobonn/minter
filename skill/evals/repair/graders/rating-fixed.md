---
type: regex
target: { source: file, path: books/dune.md }
match: not_contains
pattern: 'rating: five'
---

The rating "five" is gone from books/dune.md.
