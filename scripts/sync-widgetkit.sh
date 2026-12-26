#!/bin/sh
# WidgetKit's specification, schemas, template and conformance fixtures are authored in the pulsar-widgetkit repository
# (https://github.com/Inled-Pulsar-OS/pulsar-widgetkit; in the PKG monorepo: ../pulsar-widgetkit). This repository keeps
# VENDORED copies of what the host and its tests need:
#   schema/*.schema.json, templates/hello-widget/org.example.hello, tests/widgetkit/conformance/manifests.json
# Usage: scripts/sync-widgetkit.sh [--check] [path/to/pulsar-widgetkit]
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
check=0
if [ "${1:-}" = "--check" ]; then check=1; shift; fi
wk=${1:-"$here/../pulsar-widgetkit"}
[ -f "$wk/conformance/manifests.json" ] || { echo "not a pulsar-widgetkit checkout: $wk" >&2; exit 2; }
status=0
copy() {
    if [ "$check" = 1 ]; then
        diff -r "$1" "$2" >/dev/null 2>&1 || { echo "differs: $2"; status=1; }
    else
        rm -rf "$2"; mkdir -p "$(dirname "$2")"; cp -r "$1" "$2"
    fi
}
copy "$wk/schema" "$here/schema"
copy "$wk/templates/hello-widget/org.example.hello" "$here/templates/hello-widget/org.example.hello"
copy "$wk/conformance" "$here/tests/widgetkit/conformance"
[ "$check" = 1 ] && { [ "$status" = 0 ] && echo "vendored copies are up to date"; exit "$status"; }
echo "synced from $wk"
