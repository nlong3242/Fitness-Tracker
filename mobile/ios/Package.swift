// swift-tools-version:5.9
/* Not part of the app build: a package only for testing the app's
   Foundation-only logic (App/App/Logic) with `swift test`, on a Mac
   (.github/workflows/ios-tests.yml). The app compiles the same files
   through App.xcodeproj. */
import PackageDescription

let package = Package(
    name: "NativeTests",
    platforms: [.macOS(.v13)],
    targets: [
        .target(name: "NativeLogic", path: "App/App/Logic"),
        .testTarget(name: "NativeLogicTests", dependencies: ["NativeLogic"], path: "NativeTests")
    ]
)
