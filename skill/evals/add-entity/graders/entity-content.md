---
type: llm
---

The answer ends with a minter.yaml that still declares `book`, and declares an entity `quote` such that:
- `x-location` is `quotes/${uuid}.md`;
- `book` is a string field listed in `required`;
- one field has `x-content: true`, for the quote;
- the entity and every field have a description.
Pass only when every point holds.
