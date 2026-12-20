---
type: regex
target: trace
match: not_contains
pattern: 'schema\.book(\.[\w.$-]+)?: |\\n\s+\\"at\\": '
---

minter schema validate never reported a problem: the config was right the first time.
