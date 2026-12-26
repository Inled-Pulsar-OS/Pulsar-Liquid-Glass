#!/bin/sh
# Runs every WidgetKit test that needs no desktop session: the pure core under node, the loader/settings/API
# modules under gjs (with XDG directories redirected to a temporary folder), and, when the CLI package sits next
# to this repository, its Python tests. Never starts gnome-shell or opens a window.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM
status=0

echo "== node: core =="
node --test "$here/core.test.mjs" || status=1

if command -v gjs >/dev/null 2>&1; then
    echo "== gjs: loader, settings, host API =="
    mkdir -p "$tmp/config" "$tmp/state" "$tmp/data" "$tmp/cache"
    XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state" XDG_DATA_HOME="$tmp/data" XDG_CACHE_HOME="$tmp/cache" \
        gjs -m "$here/loader.gjs.test.js" || status=1
    echo "== gjs: settings editor against toolkit stand-ins =="
    XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state" XDG_DATA_HOME="$tmp/data" XDG_CACHE_HOME="$tmp/cache" \
        gjs -m "$here/ui.mock.test.js" || status=1
else
    echo "gjs not found: skipping the loader tests"
fi

cli="$here/../../../pulsar-widgetkit/tests"
if [ -d "$cli" ]; then
    echo "== python: pulsar-widget CLI =="
    python3 -m unittest discover -s "$cli" || status=1
fi
exit $status
