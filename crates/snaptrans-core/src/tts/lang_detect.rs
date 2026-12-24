/// 面向系统语音的轻量语种检测（仅在 `lang_hint` 为 `auto` 或空时执行）
/// 覆盖应用支持的 7 种语言：简体中文、日语、韩语、法语、德语、西班牙语与英语兜底
pub fn detect_speech_language(text: &str, lang_hint: &str) -> &'static str {
    let hint = lang_hint.trim().to_ascii_lowercase();
    match hint.as_str() {
        "zh-cn" | "zh-hans" | "zh" | "zh_cn" => return "zh-CN",
        "en" | "en-us" | "en-gb" => return "en",
        "ja" | "ja-jp" => return "ja",
        "ko" | "ko-kr" => return "ko",
        "fr" | "fr-fr" => return "fr",
        "de" | "de-de" => return "de",
        "es" | "es-es" => return "es",
        _ => {}
    }

    let trimmed = text.trim();
    if trimmed.is_empty() {
        return "en";
    }

    let mut has_kana = false;
    let mut has_hangul = false;
    let mut has_han = false;

    for ch in trimmed.chars() {
        match ch {
            '\u{3040}'..='\u{309F}' | '\u{30A0}'..='\u{30FF}' => has_kana = true,
            '\u{AC00}'..='\u{D7AF}' | '\u{1100}'..='\u{11FF}' => has_hangul = true,
            '\u{4E00}'..='\u{9FFF}' => has_han = true,
            _ => {}
        }
    }

    if has_kana {
        return "ja";
    }
    if has_hangul {
        return "ko";
    }
    if has_han {
        return "zh-CN";
    }

    // 对拉丁字母文本按特征字符与高频停用词轻量打分
    let lower = trimmed.to_lowercase();
    let mut de_score: i32 = 0;
    let mut es_score: i32 = 0;
    let mut fr_score: i32 = 0;

    for ch in lower.chars() {
        match ch {
            'ß' => de_score += 4,
            'ä' | 'ö' | 'ü' => de_score += 2,
            'ñ' | '¿' | '¡' => es_score += 4,
            'á' | 'í' | 'ó' | 'ú' => es_score += 1,
            'ç' | 'œ' | 'ê' | 'à' | 'è' | 'ù' | 'â' | 'î' | 'ô' | 'û' | 'ë' | 'ï' => fr_score += 2,
            'é' => {
                fr_score += 1;
                es_score += 1;
            }
            _ => {}
        }
    }

    for token in lower.split(|c: char| !c.is_alphabetic()) {
        if token.is_empty() {
            continue;
        }
        match token {
            "der" | "die" | "das" | "und" | "ist" | "nicht" | "ich" | "sie" | "ein" | "eine"
            | "mit" | "auf" | "für" | "auch" => de_score += 2,
            "el" | "la" | "los" | "las" | "que" | "por" | "para" | "con" | "está" | "como"
            | "pero" | "hola" | "gracias" | "una" => es_score += 2,
            "le" | "les" | "des" | "est" | "vous" | "avec" | "pour" | "dans" | "nous" | "bonjour"
            | "merci" | "une" | "sur" => fr_score += 2,
            _ => {}
        }
    }

    let max_score = de_score.max(es_score).max(fr_score);
    if max_score >= 2 {
        if de_score == max_score && de_score > es_score && de_score > fr_score {
            return "de";
        }
        if es_score == max_score && es_score > fr_score {
            return "es";
        }
        if fr_score == max_score {
            return "fr";
        }
    }

    "en"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_hint_takes_priority() {
        assert_eq!(detect_speech_language("Hello", "zh-CN"), "zh-CN");
        assert_eq!(detect_speech_language("你好", "en"), "en");
        assert_eq!(detect_speech_language("Test", "ja"), "ja");
        assert_eq!(detect_speech_language("Test", "ko"), "ko");
        assert_eq!(detect_speech_language("Test", "fr"), "fr");
        assert_eq!(detect_speech_language("Test", "de"), "de");
        assert_eq!(detect_speech_language("Test", "es"), "es");
    }

    #[test]
    fn detects_cjk_scripts_and_mixed_text() {
        assert_eq!(detect_speech_language("你好，今天天气不错", "auto"), "zh-CN");
        assert_eq!(detect_speech_language("日本語のテストです", "auto"), "ja");
        assert_eq!(detect_speech_language("안녕하세요", "auto"), "ko");
        // 含假名且混有汉字应识别为日语
        assert_eq!(detect_speech_language("東京に行く", "auto"), "ja");
        // 含韩文混英文应识别为韩语
        assert_eq!(detect_speech_language("SnapTrans 번역", "auto"), "ko");
    }

    #[test]
    fn detects_latin_languages_and_defaults_to_english() {
        assert_eq!(
            detect_speech_language("Guten Morgen, wie geht es dir? Ich bin müde.", "auto"),
            "de"
        );
        assert_eq!(
            detect_speech_language("¡Hola! ¿Cómo estás? Muchas gracias por tu ayuda.", "auto"),
            "es"
        );
        assert_eq!(
            detect_speech_language("Bonjour, merci beaucoup pour votre réponse.", "auto"),
            "fr"
        );
        assert_eq!(detect_speech_language("Hello world, how are you?", "auto"), "en");
        assert_eq!(detect_speech_language("", "auto"), "en");
    }
}
