---
type: regex
target: { source: file, path: minter.yaml }
pattern: '\n  quote:\n[\s\S]*quotes/\$\{uuid\}\.md'
---

minter.yaml declares a quote entity at quotes/${uuid}.md.
