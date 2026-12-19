import SwiftUI
import UIKit

/// App Group 标识符，与主 App entitlements 保持一致以共享 snaptrans.db
private let appGroupIdentifier = "group.com.snaptrans.app"

/// 原生 SwiftUI 轻量翻译卡片，通过 UniFFI 直调 Rust 核心流式翻译
struct ShareTranslateView: View {
    let sourceText: String
    let onDismiss: () -> Void

    @State private var translatedText = ""
    @State private var modeLabel = "准备中"
    @State private var targetLang = "zh-CN"
    @State private var isTranslating = false
    @State private var errorMessage: String?
    @State private var historyId: Int64?
    @State private var isFavorite = false
    @State private var copied = false
    @State private var client: SnapTransClient?

    private let languages: [(code: String, label: String)] = [
        ("zh-CN", "简体中文"),
        ("en", "英语"),
        ("ja", "日语"),
        ("ko", "韩语"),
        ("fr", "法语"),
        ("de", "德语"),
        ("es", "西班牙语"),
    ]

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
                        .foregroundStyle(Color.indigo)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 2)
                        .background(Color.indigo.opacity(0.12), in: Capsule())

                    Spacer()

                    Picker("目标语言", selection: $targetLang) {
                        ForEach(languages, id: \.code) { item in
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
                            Text("正在翻译…")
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
                        Label(isFavorite ? "已收藏" : "收藏", systemImage: isFavorite ? "star.fill" : "star")
                            .font(.system(size: 13, weight: .medium))
                    }
                    .buttonStyle(.bordered)
                    .disabled(historyId == nil)

                    Button {
                        UIPasteboard.general.string = translatedText
                        copied = true
                    } label: {
                        Label(copied ? "已复制" : "复制译文", systemImage: copied ? "checkmark" : "doc.on.doc")
                            .font(.system(size: 13, weight: .medium))
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(.indigo)
                    .disabled(translatedText.isEmpty)
                }
            }
            .padding(18)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
            .padding(.horizontal, 12)
            .padding(.bottom, 16)
        }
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
                    targetLang = settings.defaultTargetLang.isEmpty ? "zh-CN" : settings.defaultTargetLang
                    if !settings.hasApiKey {
                        modeLabel = "待配置"
                        errorMessage = "请先在 SnapTrans 主应用中填写 Gemini 访问密钥。"
                    } else {
                        startTranslation(lang: targetLang)
                    }
                }
            } catch {
                DispatchQueue.main.async {
                    modeLabel = "错误"
                    errorMessage = "初始化翻译核心失败：\(error.localizedDescription)"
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
                    modeLabel = (mode == "word") ? "词典" : "句子"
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
                    modeLabel = "失败"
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
