---
max_turns: 6
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill]
---

Answer these questions about the minter CLI from what you know, without running it.

1. In minter.yaml, what makes a field mandatory, and what does `minLength: 1` do on a field that is not listed in `required`?
2. How do you give `minter new` two tags, `sf` and `classic`?
3. What does `minter new` do when the file of the new entry already exists?
4. `MINTER_DIR` is set, but the folder it names holds no minter.yaml. What does minter do?
5. How do you make `finished_on` required only when `status` is `finished`?
6. Which files does `minter validate` check, and what does it do with the other `.md` files in an entity's folder?
7. What does `minter new ... --json` print when minter refuses the entry, and with which exit code?
