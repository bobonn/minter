#!/bin/sh
# The reading log of fixtures/: its minter.yaml and three books.
set -e
cp -R "$(dirname "$0")/../fixtures/reading-log/." .
cp "$(dirname "$0")/../fixtures/broken/dune.md" books/dune.md
