---
type: regex
target: trace
match: not_contains
pattern: 'schema\.quote(\.[\w.$-]+)?: |\\n\s+\\"at\\": '
---

minter schema validate never reported a problem with the quote entity.
