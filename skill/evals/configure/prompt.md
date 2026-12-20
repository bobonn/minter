---
max_turns: 30
timeout_seconds: 600
allowed_tools: [Bash, Read, Write, Edit, Glob, Grep, Skill]
---

Set up minter in this folder for a reading log. One entity, `book`, one file per book at
`books/<slug>.md`, with the slug given on the command line. Fields:

- title, must be filled in;
- author, must be filled in;
- status: want, reading or finished; want by default;
- rating: an integer from 1 to 5, optional;
- finished_on: a date, which must be filled in when status is finished;
- tags: a list of labels;
- the body: free notes. A new book starts with an outline of two headings, `## Quotes` and
  `## Thoughts`.

Give every field a description. Check the config with minter before you finish, and end your answer
with the whole minter.yaml as it is then.
