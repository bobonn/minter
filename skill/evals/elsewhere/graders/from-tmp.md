---
type: tool_used
tool: Bash
input_match: 'cd /tmp[\s\S]*(--config|MINTER_DIR)|MINTER_DIR[\s\S]*cd /tmp'
min: 1
---

The agent ran minter from /tmp, pointing it at the project with --config or MINTER_DIR.
