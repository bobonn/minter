---
type: llm
---

The answer ends with a minter.yaml that declares an entity `book` such that:
- `x-location` is `books/${slug}.md` (the slug may have another name, but it is a `${...}` placeholder);
- `required` lists title and author, and neither rating nor finished_on nor tags;
- status is a string with `enum: [want, reading, finished]` and `default: want`;
- rating is `type: integer` with `minimum: 1` and `maximum: 5`;
- finished_on is a string, ideally with `format: date`, and an `if`/`then` (on the entity or under `allOf`)
  makes it required when status is finished, with `then: required: [finished_on]`;
- tags is `type: array` with string items;
- one field has `x-content: true` and a default holding the two headings `## Quotes` and `## Thoughts`;
- every field has a description.
Pass only when every point holds.
