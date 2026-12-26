#!/bin/sh
# Sets up Cyber Patrol the first time, then starts it.
set -e
cd "$(dirname "$0")"
if [ ! -f .venv/ready ]; then
  echo "First run: installing. This takes a few minutes."
  python3 -m venv .venv
  .venv/bin/python -m pip install -q -r requirements.txt
  .venv/bin/python -m playwright install --with-deps chromium
  touch .venv/ready
fi
exec .venv/bin/python run.py "$@"
