#!/usr/bin/env bash
# 在 macOS 上构建 iOS 真机/模拟器 SnapTransFFI.xcframework 与 UniFFI Swift 绑定
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

rustup target add aarch64-apple-ios aarch64-apple-ios-sim

cargo build -p snaptrans-ffi --lib --target aarch64-apple-ios --release
cargo build -p snaptrans-ffi --lib --target aarch64-apple-ios-sim --release

SWIFT_OUT="$REPO_ROOT/target/uniffi-bindings/swift"
XCFRAMEWORK_OUT="$REPO_ROOT/target/uniffi-bindings/SnapTransFFI.xcframework"
rm -rf "$SWIFT_OUT" "$XCFRAMEWORK_OUT"
mkdir -p "$SWIFT_OUT"

cargo run -p snaptrans-ffi --features bindgen --bin uniffi-bindgen -- generate \
  --library "$REPO_ROOT/target/aarch64-apple-ios/release/libsnaptrans_ffi.a" \
  --language swift \
  --out-dir "$SWIFT_OUT"

mkdir -p "$SWIFT_OUT/Headers"
mv "$SWIFT_OUT"/*.h "$SWIFT_OUT/Headers/"
mv "$SWIFT_OUT"/*.modulemap "$SWIFT_OUT/Headers/module.modulemap"

xcodebuild -create-xcframework \
  -library "$REPO_ROOT/target/aarch64-apple-ios/release/libsnaptrans_ffi.a" \
  -headers "$SWIFT_OUT/Headers" \
  -library "$REPO_ROOT/target/aarch64-apple-ios-sim/release/libsnaptrans_ffi.a" \
  -headers "$SWIFT_OUT/Headers" \
  -output "$XCFRAMEWORK_OUT"

echo "[SnapTrans] 已产出 XCFramework: $XCFRAMEWORK_OUT"
echo "[SnapTrans] 已生成 Swift 绑定: $SWIFT_OUT/snaptrans_ffi.swift"
