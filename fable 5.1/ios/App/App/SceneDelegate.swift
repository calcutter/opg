import UIKit
import Capacitor

/// Full-screen, landscape-only game view controller. Status bar hidden, home indicator dimmed,
/// dark background so there is no white flash while the WebView loads.
class OPGViewController: CAPBridgeViewController {
    override var prefersStatusBarHidden: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        let dark = UIColor(red: 0x07 / 255.0, green: 0x0a / 255.0, blue: 0x14 / 255.0, alpha: 1)
        view.backgroundColor = dark
        webView?.backgroundColor = dark
        webView?.isOpaque = false
        webView?.scrollView.backgroundColor = dark
        webView?.scrollView.contentInsetAdjustmentBehavior = .never
        webView?.scrollView.isScrollEnabled = false
        webView?.scrollView.bounces = false
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.backgroundColor = UIColor(red: 0x07 / 255.0, green: 0x0a / 255.0, blue: 0x14 / 255.0, alpha: 1)
        window?.rootViewController = OPGViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
