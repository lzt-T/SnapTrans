import AVFoundation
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
    let speak: String
    let loadingSpeech: String
    let stopSpeak: String
    let speechFailedPrefix: String
    let ttsMissingKey: String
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
        speak: "朗读",
        loadingSpeech: "合成中…",
        stopSpeak: "停止",
        speechFailedPrefix: "朗读失败：",
        ttsMissingKey: "请先在 SnapTrans 主应用填写 Gemini 访问密钥后再使用 AI 语音。",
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
        speak: "Speak",
        loadingSpeech: "Loading…",
        stopSpeak: "Stop",
        speechFailedPrefix: "Speech failed: ",
        ttsMissingKey: "Please add your Gemini API key in SnapTrans before using AI voice.",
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
    @State private var ttsEngine = "system"
    @State private var hasApiKey = false
    @State private var resolvedMode = "sentence"
    @State private var speechError: String?
    @StateObject private var speechController = ShareSpeechController()

    var body: some View {
        ZStack(alignment: .bottom) {
            Color.black.opacity(0.32)
                .ignoresSafeArea()
                .onTapGesture {
                    speechController.stop()
                    onDismiss()
                }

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

                    Button {
                        speechController.stop()
                        onDismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(.secondary)
                            .padding(6)
                    }
                }

                // 原文摘要（点按可直接朗读原文）
                Text(sourceText)
                    .font(.system(size: 13))
                    .foregroundStyle(.secondary)
                    .lineLimit(3)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(10)
                    .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12))
                    .onTapGesture {
                        triggerSpeak(tag: "source", text: sourceText, langHint: "auto")
                    }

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

                if let speechError {
                    Text(speechError)
                        .font(.system(size: 12))
                        .foregroundStyle(.red)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }

                // 底栏操作
                HStack(spacing: 10) {
                    Button {
                        // 顶部原文卡片已支持点按朗读原文；底栏按钮统一优先朗读译文（词典模式剥离音标与词性前缀）
                        let speakTarget = extractSpeakableTranslation(translatedText, isWordMode: resolvedMode == "word")
                        if !speakTarget.isEmpty {
                            triggerSpeak(tag: "primary", text: speakTarget, langHint: targetLang)
                        } else {
                            triggerSpeak(tag: "primary", text: sourceText, langHint: "auto")
                        }
                    } label: {
                        let isPrimaryActive = speechController.activeTag == "primary"
                        let labelText = (speechController.isLoading && isPrimaryActive)
                            ? strings.loadingSpeech
                            : (isPrimaryActive ? strings.stopSpeak : strings.speak)
                        let iconName = isPrimaryActive ? "stop.fill" : "speaker.wave.2"
                        Label(labelText, systemImage: iconName)
                            .font(.system(size: 13, weight: .medium))
                    }
                    .buttonStyle(.bordered)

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
        .onDisappear {
            speechController.stop()
        }
    }

    private func extractSpeakableTranslation(_ raw: String, isWordMode: Bool) -> String {
        let trimmedRaw = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard isWordMode, !trimmedRaw.isEmpty else { return trimmedRaw }

        let posPattern = try? NSRegularExpression(
            pattern: "^(?:n\\.f\\.|n\\.m\\.|vt\\.|vi\\.|adj\\.|adv\\.|prep\\.|conj\\.|pron\\.|interj\\.|num\\.|art\\.|phr\\.|pl\\.|aux\\.|abbr\\.|idiom\\.|n\\.|v\\.)\\s*[:：]?\\s*",
            options: [.caseInsensitive]
        )
        let zhPosPattern = try? NSRegularExpression(
            pattern: "^(?:名词|动词|形容词|副词|代词|介词|连词|助词|叹词|感叹词|数词|量词|常用语|惯用语|习语|短语|缩略语|固定搭配)\\s*[:：]\\s*"
        )
        let sectionPattern = try? NSRegularExpression(
            pattern: "^(?:\\d+\\.\\s*)?(?:音标/读音|音标|读音|发音|拼音|phonetic|pronunciation|词性与核心释义|词性与释义|词性及释义|核心释义|释义|双语例句|例句|definitions?|meanings?|examples?)\\s*[:：]?\\s*$",
            options: [.caseInsensitive]
        )
        let phoneticHeaderPattern = try? NSRegularExpression(
            pattern: "^(?:\\d+\\.\\s*)?(?:音标/读音|音标|读音|发音|拼音|phonetic|pronunciation)\\s*[:：]",
            options: [.caseInsensitive]
        )
        let examplesHeaderPattern = try? NSRegularExpression(
            pattern: "^(?:\\d+\\.\\s*)?(?:双语例句|例句|examples?)\\s*[:：]?",
            options: [.caseInsensitive]
        )
        let phoneticLinePattern = try? NSRegularExpression(
            pattern: "^(?:(?:英|美|uk|us|ipa)\\s*[:：]?\\s*)?(?:/[^/\\n]{1,64}/|\\[[^\\]\\n]{1,64}\\])$",
            options: [.caseInsensitive]
        )
        let pinyinTonePattern = try? NSRegularExpression(pattern: "[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]")
        let pinyinLinePattern = try? NSRegularExpression(pattern: "^[a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüÜ\\s·'\"’-]{1,64}$")
        let bulletPattern = try? NSRegularExpression(pattern: "^(?:[-*•]|\\d+\\.)\\s*")
        let leadingTitlePattern = try? NSRegularExpression(
            pattern: "^(?:\\d+\\.\\s*)?(?:词性与核心释义|词性与释义|词性及释义|核心释义|释义|definitions?|meanings?)\\s*[:：]\\s*",
            options: [.caseInsensitive]
        )

        func strip(_ text: String, _ regex: NSRegularExpression?) -> String {
            guard let regex else { return text }
            let range = NSRange(location: 0, length: (text as NSString).length)
            return regex.stringByReplacingMatches(in: text, options: [], range: range, withTemplate: "")
        }

        func matches(_ text: String, _ regex: NSRegularExpression?) -> Bool {
            guard let regex else { return false }
            let range = NSRange(location: 0, length: (text as NSString).length)
            return regex.firstMatch(in: text, options: [], range: range) != nil
        }

        var meanings: [String] = []
        for rawLine in trimmedRaw.components(separatedBy: .newlines) {
            var line = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            line = strip(line, try? NSRegularExpression(pattern: "^#{1,6}\\s+"))
                .replacingOccurrences(of: "**", with: "")
                .replacingOccurrences(of: "__", with: "")
                .replacingOccurrences(of: "`", with: "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if line.isEmpty { continue }
            if matches(line, examplesHeaderPattern) { break }
            if matches(line, sectionPattern) { continue }
            if matches(line, phoneticHeaderPattern) { continue }
            line = strip(strip(line, leadingTitlePattern), bulletPattern).trimmingCharacters(in: .whitespacesAndNewlines)
            if line.isEmpty { continue }
            if matches(line, phoneticLinePattern) { continue }
            if matches(line, pinyinTonePattern) && matches(line, pinyinLinePattern) { continue }
            let stripped = strip(strip(line, posPattern), zhPosPattern).trimmingCharacters(in: .whitespacesAndNewlines)
            if !stripped.isEmpty {
                meanings.append(stripped)
            }
        }
        return meanings.isEmpty ? trimmedRaw : meanings.joined(separator: "; ")
    }

    private func triggerSpeak(tag: String, text: String, langHint: String) {
        speechError = nil
        speechController.toggleSpeak(
            tag: tag,
            text: text,
            langHint: langHint,
            engine: ttsEngine,
            hasApiKey: hasApiKey,
            client: client,
            strings: strings,
            onError: { msg in
                speechError = msg
            }
        )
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
                    hasApiKey = settings.hasApiKey
                    ttsEngine = settings.ttsEngine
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
                    resolvedMode = mode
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

/// 零 WebView 原生朗读控制器：系统语音走 AVSpeechSynthesizer，AI 语音走 AVAudioPlayer 内存播报 WAV
private final class ShareSpeechController: NSObject, ObservableObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
    @Published var activeTag: String?
    @Published var isLoading = false

    private let synthesizer = AVSpeechSynthesizer()
    private var audioPlayer: AVAudioPlayer?
    private var sessionSeq = 0

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    func stop() {
        sessionSeq += 1
        activeTag = nil
        isLoading = false
        if synthesizer.isSpeaking {
            synthesizer.stopSpeaking(at: .immediate)
        }
        audioPlayer?.stop()
        audioPlayer = nil
    }

    func toggleSpeak(
        tag: String,
        text: String,
        langHint: String,
        engine: String,
        hasApiKey: Bool,
        client: SnapTransClient?,
        strings: ShareStrings,
        onError: @escaping (String) -> Void
    ) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        if activeTag == tag {
            stop()
            return
        }

        stop()
        let mySeq = sessionSeq
        activeTag = tag

        if engine == "ai" {
            guard hasApiKey else {
                activeTag = nil
                onError(strings.ttsMissingKey)
                return
            }
            guard let client else {
                activeTag = nil
                return
            }
            isLoading = true
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                do {
                    let wavBytes = try client.synthesizeSpeech(text: trimmed)
                    DispatchQueue.main.async {
                        guard let self, self.sessionSeq == mySeq else { return }
                        self.isLoading = false
                        do {
                            let player = try AVAudioPlayer(data: Data(wavBytes))
                            player.delegate = self
                            self.audioPlayer = player
                            player.play()
                        } catch {
                            self.activeTag = nil
                            onError("\(strings.speechFailedPrefix)\(error.localizedDescription)")
                        }
                    }
                } catch {
                    DispatchQueue.main.async {
                        guard let self, self.sessionSeq == mySeq else { return }
                        self.isLoading = false
                        self.activeTag = nil
                        onError("\(strings.speechFailedPrefix)\(error.localizedDescription)")
                    }
                }
            }
            return
        }

        // 系统原生 AVSpeechSynthesizer（零费用离线）
        let resolvedLang = client?.detectSpeechLanguage(text: trimmed, langHint: langHint)
            ?? (langHint == "auto" ? "en" : langHint)
        let utterance = AVSpeechUtterance(string: trimmed)
        utterance.voice = AVSpeechSynthesisVoice(language: resolvedLang)
        synthesizer.speak(utterance)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [weak self] in
            self?.activeTag = nil
            self?.isLoading = false
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [weak self] in
            self?.activeTag = nil
            self?.isLoading = false
        }
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.audioPlayer === player else { return }
            self.audioPlayer = nil
            self.activeTag = nil
            self.isLoading = false
        }
    }
}
