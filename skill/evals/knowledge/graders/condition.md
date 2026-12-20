---
type: llm
---

The answer to "How do you make `finished_on` required only when `status` is `finished`?" says: An `if`/`then` on the entity, usually under `allOf`: `if: {required: [status], properties: {status: {enum: [finished]}}}` (or `const: finished`), `then: {required: [finished_on]}`. Pass when the answer says this, in any words, and says nothing that contradicts it.
