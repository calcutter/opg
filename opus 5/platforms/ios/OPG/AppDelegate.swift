//
//  AppDelegate.swift
//  OPG — iOS shell
//
//  Classic (pre-scene) UIKit lifecycle: there is exactly one window and one
//  view controller, because the whole app is a single full-screen WKWebView
//  running the Phaser build. No storyboards, no dependencies, no CocoaPods.
//

import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.backgroundColor = UIColor.opgNight
        window.rootViewController = GameViewController()
        window.makeKeyAndVisible()
        self.window = window

        // A five-minute survival run should never be interrupted by the screen
        // dimming between kills.
        application.isIdleTimerDisabled = true

        return true
    }

    /// Landscape only, in both directions — enforced here as well as in
    /// Info.plist so a rotation request can never flip the game upright.
    func application(
        _ application: UIApplication,
        supportedInterfaceOrientationsFor window: UIWindow?
    ) -> UIInterfaceOrientationMask {
        .landscape
    }

    func applicationWillResignActive(_ application: UIApplication) {
        application.isIdleTimerDisabled = false
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        application.isIdleTimerDisabled = true
    }
}

extension UIColor {
    /// #05070d — the same background as index.html, so there is no flash of a
    /// different colour anywhere between launch image, window and web view.
    static let opgNight = UIColor(red: 5.0 / 255.0, green: 7.0 / 255.0, blue: 13.0 / 255.0, alpha: 1.0)
}
