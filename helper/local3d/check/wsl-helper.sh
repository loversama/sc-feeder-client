#!/bin/sh
# For a development app running in WSL: starts the Windows helper (VOIDLOG_LOCAL3D_EXE) with its paths as Windows
# sees them. The stop for a running game then looks at Windows, where the game runs.
n=$#
while [ "$n" -gt 0 ]; do
  a=$1; shift; n=$((n - 1))
  case $a in
    --archive|--out) v=$(wslpath -w "$1"); shift; n=$((n - 1)); set -- "$@" "$a" "$v" ;;
    *) set -- "$@" "$a" ;;
  esac
done
exec "$VOIDLOG_LOCAL3D_EXE" "$@"
