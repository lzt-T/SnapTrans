import SwiftUI
import UIKit

/// App Group 标识符，与主 App entitlements 保持一致以共享 snaptrans.db
private let appGroupIdentifier = "group.com.snaptrans.app"

/// 原生 Share Extension 双语文案表
private struct ShareStrings {
    let isZh: Bool
    let preparing: String
    let pendingConfig: String
    let missingKey: String
    let error: String
    let failed: String
    let initFailedPrefix: String
    let targetLangLabel: String
    let translating: String
    let dictMode: String
    let sentenceMode: String
    let favorite: String
    let favorited: String
    let copy: String
    let copied: String
    let languages: [(code: String, label: String)]

    static let zh = ShareStrings(
        isZh: true,
        preparing: "准备中",
        pendingConfig: "待配置",
        missingKey: "请先在 SnapTrans 主应用中填写 Gemini 访问密钥。",
        error: "错误",
        failed: "失败",
        initFailedPrefix: "初始化翻译核心失败：",
        targetLangLabel: "目标语言",
        translating: "正在翻译…",
        dictMode: "词典",
        sentenceMode: "句子",
        favorite: "收藏",
        favorited: "已收藏",
        copy: "复制译文",
        copied: "已复制",
        languages: [
            ("zh-CN", "简体中文"),
            ("en", "英语"),
            ("ja", "日语"),
            ("ko", "韩语"),
            ("fr", "法语"),
            ("de", "德语"),
            ("es", "西班牙语"),
        ]
    )

    static let en = ShareStrings(
        isZh: false,
        preparing: "Preparing",
        pendingConfig: "Setup",
        missingKey: "Please open SnapTrans and add your Gemini API key first.",
        error: "Error",
        failed: "Failed",
        initFailedPrefix: "Failed to initialize translation core: ",
        targetLangLabel: "Target language",
        translating: "Translating…",
        dictMode: "Dict",
        sentenceMode: "Sentence",
        favorite: "Save",
        favorited: "Saved",
        copy: "Copy",
        copied: "Copied",
        languages: [
            ("zh-CN", "Chinese (Simplified)"),
            ("en", "English"),
            ("ja", "Japanese"),
            ("ko", "Korean"),
            ("fr", "French"),
            ("de", "German"),
            ("es", "Spanish"),
        ]
    )

    static func resolve(_ pref: String?) -> ShareStrings {
        switch pref?.trimmingCharacters(in: .whitespacesAndNewlines) {
        case "zh-CN":
            return .zh
        case "en":
            return .en
        default:
            let preferred = (Locale.preferredLanguages.first ?? "en").lowercased()
            if preferred == "zh" || preferred.hasPrefix("zh-") || preferred.hasPrefix("zh_") {
                return .zh
            }
            return .en
        }
    }
}

/// 原生 SwiftUI 轻量翻译卡片，通过 UniFFI 直调 Rust 核心流式翻译
struct ShareTranslateView: View {
    let sourceText: String
    let onDismiss: () -> Void

    @State private var strings = ShareStrings.resolve("system")
    @State private var translatedText = ""
    @State private var modeLabel = ShareStrings.resolve("system").preparing
    @State private var targetLang = ShareStrings.resolve("system").isZh ? "zh-CN" : "en"
    @State private var isTranslating = false
    @State private var errorMessage: String?
    @State private var historyId: Int64?
    @State private var isFavorite = false
    @State private var copied = false
    @State private var client: SnapTransClient?
    @State private var preferredScheme: ColorScheme?

    var body: some View {
        ZStack(alignment: .bottom) {
            Color.black.opacity(0.32)
                .ignoresSafeArea()
                .onTapGesture(perform: onDismiss)

            VStack(alignment: .leading, spacing: 12) {
                // 顶栏
                HStack(spacing: 8) {
                    Text("SnapTrans")
                        .font(.system(size: 15, weight: .semibold))
                    Text(modeLabel)
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 2)
                        .background(Color(.tertiarySystemFill), in: Capsule())

                    Spacer()

                    Picker(strings.targetLangLabel, selection: $targetLang) {
                        ForEach(strings.languages, id: \.code) { item in
                            Text(item.label).tag(item.code)
                        }
                    }
                    .pickerStyle(.menu)
                    .onChange(of: targetLang) { _, newValue in
                        startTranslation(lang: newValue)
                    }

                    Button(action: onDismiss) {
                        Image(systemName: "xmark")
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(.secondary)
                            .padding(6)
                    }
                }

                // 原文摘要
                Text(sourceText)
                    .font(.system(size: 13))
                    .foregroundStyle(.secondary)
                    .lineLimit(3)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(10)
                    .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12))

                // 译文展示区
                ScrollView {
                    if let errorMessage {
                        Text(errorMessage)
                            .font(.system(size: 14))
                            .foregroundStyle(.red)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    } else if translatedText.isEmpty && isTranslating {
                        HStack(spacing: 8) {
                            ProgressView()
                            Text(strings.translating)
                                .font(.system(size: 14))
                                .foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, 8)
                    } else {
                        Text(translatedText)
                            .font(.system(size: 16))
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .frame(minHeight: 110, maxHeight: 220)

                // 底栏操作
                HStack(spacing: 10) {
                    Spacer()

                    Button {
                        toggleFavorite()
                    } label: {
                        Label(isFavorite ? strings.favorited : strings.favorite, systemImage: isFavorite ? "star.fill" : "star")
                            .font(.system(size: 13, weight: .medium))
                    }
                    .buttonStyle(.bordered)
                    .tint(isFavorite ? .orange : .primary)
                    .disabled(historyId == nil)

                    Button {
                        UIPasteboard.general.string = translatedText
                        copied = true
                    } label: {
                        Label(copied ? strings.copied : strings.copy, systemImage: copied ? "checkmark" : "doc.on.doc")
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(Color(.systemBackground))
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Color.primary)
                    .disabled(translatedText.isEmpty)
                }
            }
            .padding(18)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
            .padding(.horizontal, 12)
            .padding(.bottom, 16)
        }
        .preferredColorScheme(preferredScheme)
        .onAppear(perform: setupAndTranslate)
    }

    private func setupAndTranslate() {
        let baseDir = FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: appGroupIdentifier)
            ?? FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
        let dbPath = baseDir.appendingPathComponent("snaptrans.db").path

        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let created = try SnapTransClient(dbPath: dbPath)
                let settings = try created.getSettings()
                DispatchQueue.main.async {
                    client = created
                    let resolved = ShareStrings.resolve(settings.language)
                    strings = resolved
                    preferredScheme = {
                        switch settings.theme.trimmingCharacters(in: .whitespacesAndNewlines) {
                        case "dark": return .dark
                        case "light": return .light
                        default: return nil
                        }
                    }()
                    targetLang = settings.defaultTargetLang.isEmpty
                        ? (resolved.isZh ? "zh-CN" : "en")
                        : settings.defaultTargetLang
                    if !settings.hasApiKey {
                        modeLabel = resolved.pendingConfig
                        errorMessage = resolved.missingKey
                    } else {
                        startTranslation(lang: targetLang)
                    }
                }
            } catch {
                DispatchQueue.main.async {
                    modeLabel = strings.error
                    errorMessage = "\(strings.initFailedPrefix)\(error.localizedDescription)"
                }
            }
        }
    }

    private func startTranslation(lang: String) {
        guard let client else { return }
        translatedText = ""
        errorMessage = nil
        historyId = nil
        isFavorite = false
        copied = false
        isTranslating = true

        let callback = SwiftStreamCallback(
            onStarted: { mode in
                DispatchQueue.main.async {
                    modeLabel = (mode == "word") ? strings.dictMode : strings.sentenceMode
                }
            },
            onDelta: { delta in
                DispatchQueue.main.async {
                    translatedText += delta
                }
            },
            onCompleted: { full, id in
                DispatchQueue.main.async {
                    translatedText = full
                    historyId = id
                    isTranslating = false
                }
            },
            onError: { msg in
                DispatchQueue.main.async {
                    modeLabel = strings.failed
                    errorMessage = msg
                    isTranslating = false
                }
            }
        )

        DispatchQueue.global(qos: .userInitiated).async {
            _ = try? client.translateSelection(
                text: sourceText,
                targetLang: lang,
                callback: callback
            )
        }
    }

    private func toggleFavorite() {
        guard let client, let historyId else { return }
        DispatchQueue.global(qos: .userInitiated).async {
            if let next = try? client.toggleFavorite(historyId: historyId) {
                DispatchQueue.main.async {
                    isFavorite = next
                }
            }
        }
    }
}

/// UniFFI 流式回调的 Swift 桥接实现
private final class SwiftStreamCallback: FfiStreamCallback {
    let onStartedHandler: (String) -> Void
    let onDeltaHandler: (String) -> Void
    let onCompletedHandler: (String, Int64) -> Void
    let onErrorHandler: (String) -> Void

    init(
        onStarted: @escaping (String) -> Void,
        onDelta: @escaping (String) -> Void,
        onCompleted: @escaping (String, Int64) -> Void,
        onError: @escaping (String) -> Void
    ) {
        self.onStartedHandler = onStarted
        self.onDeltaHandler = onDelta
        self.onCompletedHandler = onCompleted
        self.onErrorHandler = onError
    }

    func onStarted(resolvedMode: String) { onStartedHandler(resolvedMode) }
    func onDelta(text: String) { onDeltaHandler(text) }
    func onCompleted(fullText: String, historyId: Int64) { onCompletedHandler(fullText, historyId) }
    func onError(message: String) { onErrorHandler(message) }
}
