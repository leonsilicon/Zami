#!/usr/bin/env bash
# Builds Zami for the arm64 iOS simulator (Release, unsigned) on a Mac with Xcode, and packs
# it: ./build-simulator.sh OUT.tgz
# zami-maestro.yml runs it on GitHub's macOS runner, for the iPhone flows in Frostline.
set -euo pipefail
cd "$(dirname "$0")"
out=$1

build=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/zami-simulator.XXXXXX")
trap 'rm -rf -- "$build"' EXIT
EXPO_NO_GIT_STATUS=1 vpx expo prebuild --platform ios --clean
xcodebuild -workspace ios/Zami.xcworkspace -scheme Zami -configuration Release \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$build" \
  ARCHS=arm64 COMPILER_INDEX_STORE_ENABLE=NO -quiet build
# Mac file attributes would become stray files on Linux.
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$out" \
  -C "$build/Build/Products/Release-iphonesimulator" Zami.app
