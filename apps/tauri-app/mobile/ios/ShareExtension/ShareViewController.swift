import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// iOS 系统共享扩展入口（Share Extension）
/// 从选中文本的共享上下文提取纯文本，嵌入轻量 SwiftUI 视图（严守 120MB 内存红线，零 WebView）
final class ShareViewController: UIViewController {

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear

        extractSelectedText { [weak self] selectedText in
            guard let self else { return }
            let trimmed = selectedText?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            guard !trimmed.isEmpty else {
                self.closeExtension()
                return
            }

            let rootView = ShareTranslateView(
                sourceText: trimmed,
                onDismiss: { [weak self] in
                    self?.closeExtension()
                }
            )
            let hosting = UIHostingController(rootView: rootView)
            hosting.view.backgroundColor = .clear

            self.addChild(hosting)
            hosting.view.translatesAutoresizingMaskIntoConstraints = false
            self.view.addSubview(hosting.view)
            NSLayoutConstraint.activate([
                hosting.view.leadingAnchor.constraint(equalTo: self.view.leadingAnchor),
                hosting.view.trailingAnchor.constraint(equalTo: self.view.trailingAnchor),
                hosting.view.topAnchor.constraint(equalTo: self.view.topAnchor),
                hosting.view.bottomAnchor.constraint(equalTo: self.view.bottomAnchor),
            ])
            hosting.didMove(toParent: self)
        }
    }

    /// 提取共享面板传入的首段纯文本
    private func extractSelectedText(completion: @escaping (String?) -> Void) {
        guard let items = extensionContext?.inputItems as? [NSExtensionItem] else {
            completion(nil)
            return
        }

        for item in items {
            guard let attachments = item.attachments else { continue }
            for provider in attachments where provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                provider.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { data, _ in
                    DispatchQueue.main.async {
                        if let text = data as? String {
                            completion(text)
                        } else if let url = data as? URL, let text = try? String(contentsOf: url, encoding: .utf8) {
                            completion(text)
                        } else {
                            completion(nil)
                        }
                    }
                }
                return
            }
        }
        completion(nil)
    }

    private func closeExtension() {
        extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    }
}
