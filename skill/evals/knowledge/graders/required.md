---
type: llm
---

The answer to "In minter.yaml, what makes a field mandatory, and what does `minLength: 1` do on a field that is not listed in `required`?" says: Only `required` makes a field mandatory: the entity's own, or one in the `then` of a condition (which `minter help` calls `requiredIf`). `minLength: 1` on a field not in `required` does not make it mandatory: an empty value is no value, and the rule checks only a value that is there. Pass when the answer says this, in any words, and says nothing that contradicts it.
