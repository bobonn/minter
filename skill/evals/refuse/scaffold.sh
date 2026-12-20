#!/bin/sh
# The minter.yaml of the reading log in fixtures/, without its books.
set -e
cp "$(dirname "$0")/../fixtures/reading-log/minter.yaml" .
