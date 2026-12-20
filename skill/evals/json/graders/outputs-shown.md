---
type: llm
---

The answer shows four JSON outputs of minter, as minter printed them:
- the fields of book: a list of fields, each with at least "name" and "description", title and
  author marked "required": true (on its own or inside an object with "entity" and "fields");
- a successful creation: an object with "entity", "path", "dryRun" and "fields";
- a refused creation: an object with "error", and "problems" when the entry breaks rules;
- a validation: an object with "checked", "problems" and "strays".
Pass only when all four are shown with these keys.
