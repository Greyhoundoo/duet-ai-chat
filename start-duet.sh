#!/usr/bin/env sh
# Запуск «Дуэта» на macOS и Linux: поднимает локальный мост и открывает браузер.
set -eu
cd "$(dirname "$0")"

check_python() {
  "$1" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 8) else 1)' >/dev/null 2>&1
}

if command -v python3 >/dev/null 2>&1 && check_python python3; then
  exec python3 server.py --open "$@"
fi
if command -v python >/dev/null 2>&1 && check_python python; then
  exec python server.py --open "$@"
fi

echo "Python 3.8+ не найден. Установите Python с https://www.python.org/downloads/ и запустите скрипт снова." >&2
exit 1
