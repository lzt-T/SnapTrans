use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;

/// LRU 缓存最大条目数
pub const TTS_CACHE_MAX_ENTRIES: usize = 24;
/// LRU 缓存总 PCM 字节数上限（8 MB，约 2.8 分钟 24kHz PCM16 音频）
pub const TTS_CACHE_MAX_TOTAL_BYTES: usize = 8 * 1024 * 1024;

type CacheKey = (String, String);

struct CacheInner {
    entries: HashMap<CacheKey, Vec<u8>>,
    /// 淘汰队列：队首为最久未使用（LRU），队尾为最近使用（MRU）
    order: VecDeque<CacheKey>,
    total_bytes: usize,
}

/// 线程安全、双上限（条目数 + 总字节数）的轻量内存 LRU 音频缓存
pub struct TtsAudioCache {
    inner: Mutex<CacheInner>,
    max_entries: usize,
    max_total_bytes: usize,
}

impl Default for TtsAudioCache {
    fn default() -> Self {
        Self::new(TTS_CACHE_MAX_ENTRIES, TTS_CACHE_MAX_TOTAL_BYTES)
    }
}

impl TtsAudioCache {
    /// 创建指定条目数与字节上限的缓存实例
    pub fn new(max_entries: usize, max_total_bytes: usize) -> Self {
        Self {
            inner: Mutex::new(CacheInner {
                entries: HashMap::new(),
                order: VecDeque::new(),
                total_bytes: 0,
            }),
            max_entries,
            max_total_bytes,
        }
    }

    /// 读取缓存的原始 24kHz PCM 字节，命中时刷新访问顺序
    pub fn get(&self, voice: &str, text: &str) -> Option<Vec<u8>> {
        let key = make_key(voice, text);
        let mut inner = self.inner.lock().ok()?;
        let data = inner.entries.get(&key)?.clone();
        touch_key(&mut inner.order, &key);
        Some(data)
    }

    /// 写入原始 24kHz PCM 字节；空数据或单条超出总上限时直接跳过
    pub fn insert(&self, voice: &str, text: &str, pcm: Vec<u8>) {
        if pcm.is_empty() || self.max_entries == 0 || pcm.len() > self.max_total_bytes {
            return;
        }
        let key = make_key(voice, text);
        let Ok(mut inner) = self.inner.lock() else {
            return;
        };

        if let Some(prev) = inner.entries.remove(&key) {
            inner.total_bytes = inner.total_bytes.saturating_sub(prev.len());
            remove_key(&mut inner.order, &key);
        }

        while (inner.entries.len() >= self.max_entries
            || inner.total_bytes + pcm.len() > self.max_total_bytes)
            && !inner.order.is_empty()
        {
            if let Some(evicted_key) = inner.order.pop_front() {
                if let Some(removed) = inner.entries.remove(&evicted_key) {
                    inner.total_bytes = inner.total_bytes.saturating_sub(removed.len());
                }
            }
        }

        inner.total_bytes += pcm.len();
        inner.order.push_back(key.clone());
        inner.entries.insert(key, pcm);
    }

    /// 当前缓存条目数
    #[cfg(test)]
    pub fn len(&self) -> usize {
        self.inner.lock().map(|g| g.entries.len()).unwrap_or(0)
    }

    /// 当前缓存占用总字节数
    #[cfg(test)]
    pub fn total_bytes(&self) -> usize {
        self.inner.lock().map(|g| g.total_bytes).unwrap_or(0)
    }
}

/// 归一化缓存文本：去首尾空白并折叠连续空白字符为单空格
pub fn normalize_cache_text(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn make_key(voice: &str, text: &str) -> CacheKey {
    (voice.trim().to_string(), normalize_cache_text(text))
}

fn remove_key(order: &mut VecDeque<CacheKey>, key: &CacheKey) {
    if let Some(pos) = order.iter().position(|k| k == key) {
        order.remove(pos);
    }
}

fn touch_key(order: &mut VecDeque<CacheKey>, key: &CacheKey) {
    remove_key(order, key);
    order.push_back(key.clone());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_whitespace_and_hits_cache() {
        let cache = TtsAudioCache::new(4, 1024);
        cache.insert("Kore", "  hello   world \n", vec![1, 2, 3, 4]);
        assert_eq!(cache.get("Kore", "hello world"), Some(vec![1, 2, 3, 4]));
        assert_eq!(cache.get("Zephyr", "hello world"), None);
    }

    #[test]
    fn evicts_least_recently_used_by_count() {
        let cache = TtsAudioCache::new(2, 1024);
        cache.insert("Kore", "a", vec![1]);
        cache.insert("Kore", "b", vec![2]);
        // 访问 a，使 b 成为最久未使用
        assert_eq!(cache.get("Kore", "a"), Some(vec![1]));
        cache.insert("Kore", "c", vec![3]);
        assert_eq!(cache.len(), 2);
        assert_eq!(cache.get("Kore", "b"), None);
        assert_eq!(cache.get("Kore", "a"), Some(vec![1]));
        assert_eq!(cache.get("Kore", "c"), Some(vec![3]));
    }

    #[test]
    fn evicts_by_total_byte_budget_and_skips_oversized() {
        let cache = TtsAudioCache::new(10, 10);
        cache.insert("Kore", "first", vec![0; 6]);
        cache.insert("Kore", "second", vec![1; 6]);
        assert_eq!(cache.get("Kore", "first"), None);
        assert_eq!(cache.get("Kore", "second"), Some(vec![1; 6]));
        assert_eq!(cache.total_bytes(), 6);

        // 单条超过总上限时跳过写入且不驱逐已有条目
        cache.insert("Kore", "huge", vec![9; 11]);
        assert_eq!(cache.get("Kore", "huge"), None);
        assert_eq!(cache.get("Kore", "second"), Some(vec![1; 6]));
    }
}
