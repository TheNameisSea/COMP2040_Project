#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
make
if [ -x web/.venv/bin/python ]; then
    python=web/.venv/bin/python
else
    python=python3
fi
"$python" web/manage.py migrate --noinput
exec "$python" web/manage.py runserver 127.0.0.1:"${1:-8000}" --noreload
