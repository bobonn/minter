#!/bin/sh
# The minter.yaml of the reading log in fixtures/, without its books, in a project set up for
# Gemini CLI. Not Claude Code: the sandbox of the runs puts a placeholder file at .claude/skills.
set -e
cp "$(dirname "$0")/../fixtures/reading-log/minter.yaml" .
mkdir .gemini
