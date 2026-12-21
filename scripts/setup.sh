#!/bin/sh
set -e
cd "$(dirname "$0")/.."

npm install
git config core.hooksPath .githooks

if ! command -v gitleaks >/dev/null 2>&1; then
  echo "note: gitleaks is not installed - the pre-commit hook will warn but not block until you install it."
  echo "  macOS: brew install gitleaks"
fi

echo "setup complete. hooksPath -> .githooks, dependencies installed."
echo "next: cp .env.example .env and fill it in, or run 'ant auth login'."
