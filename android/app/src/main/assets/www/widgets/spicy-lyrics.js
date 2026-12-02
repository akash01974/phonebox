import { API, D, api, averageColor, curPage, emit, fmtTime, h, haptic, icon, media, mediaPosMs, pages, phoneMediaControl, setArtColor, setMediaState, t, tp, tpv } from '../main.js';
import { W } from '../registry.js';
import { lyricAt, offsetFor, parsePlayerOffsets } from './lyrics.js';

// Spicy Lyrics: dynamic cover-art backdrop, interactive NowBar (cover + scrubbable progress + controls),
// syllable/word-level and line-synced karaoke sweep, emphasized held-word letters, 3-dot interlude indicators,
// duet/RTL alignment, Korean & NetEase romanization, credits, and manual-scroll resume pill — ported cleanly from Spikerko/spicy-lyrics.

const INTERLUDE_GAP_MS = 3000;
const LINE_SWEEP_CAP_MS = 8000;
const EMPH_MIN_MS = 1000;
const USER_SCROLL_COOLDOWN_MS = 2500;
const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
const RTL_RE = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFB4F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const HANGUL_RE = /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F\uA960-\uA97F\uD7B0-\uD7FF]/;
const NON_LATIN_ROMANIZABLE_RE = /[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF\u0400-\u052F\u0370-\u03FF]/;

const stripZw = (s) => String(s || '').replace(ZERO_WIDTH_RE, '');

/** Determines whether text starts with an RTL script character (Arabic, Hebrew, Persian, etc.). */
export function isRtl(text) {
  const s = stripZw(text);
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (/[\d\s,.;:?!()[\]{}"'\\/<>@#$%^&*_=+\-~|]/.test(ch)) continue;
    return RTL_RE.test(ch);
  }
  return false;
}

// --- Korean Revised Romanization (from Spikerko/spicy-lyrics RomanizeKorean.ts) ---
const CHO = {
  '\u1100': 'g', '\u1101': 'kk', '\u1102': 'n', '\u1103': 'd', '\u1104': 'tt', '\u1105': 'r', '\u1106': 'm',
  '\u1107': 'b', '\u1108': 'pp', '\u1109': 's', '\u110A': 'ss', '\u110B': '', '\u110C': 'j', '\u110D': 'jj',
  '\u110E': 'ch', '\u110F': 'k', '\u1110': 't', '\u1111': 'p', '\u1112': 'h',
};
const JUNG = {
  '\u1161': 'a', '\u1162': 'ae', '\u1163': 'ya', '\u1164': 'yae', '\u1165': 'eo', '\u1166': 'e', '\u1167': 'yeo',
  '\u1168': 'ye', '\u1169': 'o', '\u116A': 'wa', '\u116B': 'wae', '\u116C': 'oe', '\u116D': 'yo', '\u116E': 'u',
  '\u116F': 'wo', '\u1170': 'we', '\u1171': 'wi', '\u1172': 'yu', '\u1173': 'eu', '\u1174': 'ui', '\u1175': 'i',
};
const JONG = {
  '\u11A8': 'k', '\u11A8\u110B': 'g', '\u11A8\u1102': 'ngn', '\u11A8\u1105': 'ngn', '\u11A8\u1106': 'ngm', '\u11A8\u1112': 'kh',
  '\u11A9': 'kk', '\u11A9\u110B': 'kg', '\u11A9\u1102': 'ngn', '\u11A9\u1105': 'ngn', '\u11A9\u1106': 'ngm', '\u11A9\u1112': 'kh',
  '\u11AA': 'k', '\u11AA\u110B': 'ks', '\u11AA\u1102': 'ngn', '\u11AA\u1105': 'ngn', '\u11AA\u1106': 'ngm', '\u11AA\u1112': 'kch',
  '\u11AB': 'n', '\u11AB\u1105': 'll',
  '\u11AC': 'n', '\u11AC\u110B': 'nj', '\u11AC\u1102': 'nn', '\u11AC\u1105': 'nn', '\u11AC\u1106': 'nm', '\u11AC\u1112': 'nch',
  '\u11AD': 'n', '\u11AD\u110B': 'n', '\u11AD\u1105': 'nn', '\u11AD\u1100': 'nk', '\u11AD\u1103': 'nt', '\u11AD\u110C': 'nch',
  '\u11AE': 't', '\u11AE\u110B': 'd', '\u11AE\u1102': 'nn', '\u11AE\u1105': 'nn', '\u11AE\u1106': 'nm', '\u11AE\u1112': 'th',
  '\u11AF': 'l', '\u11AF\u110B': 'r', '\u11AF\u1102': 'll',
  '\u11B0': 'k', '\u11B0\u110B': 'lg', '\u11B0\u1102': 'ngn', '\u11B0\u1105': 'ngn', '\u11B0\u1106': 'ngm', '\u11B0\u1112': 'lkh',
  '\u11B1': 'm', '\u11B1\u110B': 'lm', '\u11B1\u1102': 'mn', '\u11B1\u1105': 'mn', '\u11B1\u1106': 'mm', '\u11B1\u1112': 'lmh',
  '\u11B2': 'p', '\u11B2\u110B': 'lb', '\u11B2\u1102': 'mn', '\u11B2\u1105': 'mn', '\u11B2\u1106': 'mm', '\u11B2\u1112': 'lph',
  '\u11B3': 't', '\u11B3\u110B': 'ls', '\u11B3\u1102': 'nn', '\u11B3\u1105': 'nn', '\u11B3\u1106': 'nm', '\u11B3\u1112': 'lsh',
  '\u11B4': 't', '\u11B4\u110B': 'lt', '\u11B4\u1102': 'nn', '\u11B4\u1105': 'nn', '\u11B4\u1106': 'nm', '\u11B4\u1112': 'lth',
  '\u11B5': 'p', '\u11B5\u110B': 'lp', '\u11B5\u1102': 'mn', '\u11B5\u1105': 'mn', '\u11B5\u1106': 'mm', '\u11B5\u1112': 'lph',
  '\u11B6': 'l', '\u11B6\u110B': 'r', '\u11B6\u1102': 'll', '\u11B6\u1105': 'll', '\u11B6\u1106': 'lm', '\u11B6\u1112': 'lh', '\u11B6\u1100': 'lk', '\u11B6\u1103': 'lt', '\u11B6\u110C': 'lch',
  '\u11B7': 'm', '\u11B7\u1105': 'mn',
  '\u11B8': 'p', '\u11B8\u110B': 'b', '\u11B8\u1102': 'mn', '\u11B8\u1105': 'mn', '\u11B8\u1106': 'mm', '\u11B8\u1112': 'ph',
  '\u11B9': 'p', '\u11B9\u110B': 'ps', '\u11B9\u1102': 'mn', '\u11B9\u1105': 'mn', '\u11B9\u1106': 'mm', '\u11B9\u1112': 'psh',
  '\u11BA': 't', '\u11BA\u110B': 's', '\u11BA\u1102': 'nn', '\u11BA\u1105': 'nn', '\u11BA\u1106': 'nm', '\u11BA\u1112': 'sh',
  '\u11BB': 't', '\u11BB\u110B': 'ss', '\u11BB\u1102': 'nn', '\u11BB\u1105': 'nn', '\u11BB\u1106': 'nm', '\u11BB\u1112': 'th',
  '\u11BC': 'ng',
  '\u11BD': 't', '\u11BD\u110B': 'j', '\u11BD\u1102': 'nn', '\u11BD\u1105': 'nn', '\u11BD\u1106': 'nm', '\u11BD\u1112': 'ch',
  '\u11BE': 't', '\u11BE\u110B': 'ch', '\u11BE\u1102': 'nn', '\u11BE\u1105': 'nn', '\u11BE\u1106': 'nm', '\u11BE\u1112': 'ch',
  '\u11BF': 'k', '\u11BF\u110B': 'k', '\u11BF\u1102': 'ngn', '\u11BF\u1105': 'ngn', '\u11BF\u1106': 'ngm', '\u11BF\u1112': 'kh',
  '\u11C0': 't', '\u11C0\u110B': 't', '\u11C0\u1102': 'nn', '\u11C0\u1105': 'nn', '\u11C0\u1106': 'nm', '\u11C0\u1112': 'th',
  '\u11C1': 'p', '\u11C1\u110B': 'p', '\u11C1\u1102': 'mn', '\u11C1\u1105': 'mn', '\u11C1\u1106': 'mm', '\u11C1\u1112': 'ph',
  '\u11C2': 't', '\u11C2\u110B': '', '\u11C2\u1100': 'k', '\u11C2\u1103': 't', '\u11C2\u110C': 'ch', '\u11C2\u1102': 'nn', '\u11C2\u1105': 'nn', '\u11C2\u1106': 'mm', '\u11C2\u1112': 't',
  '\u11AE\u110B\u1175': 'j', '\u11C0\u110B\u1175': 'ch', '\u11AE\u1112\u1175': 'ch', '\u11AE\u1112\u1167': 'ch', '\u11B4\u110B\u1175': 'lch',
};
const ONSET_RE = /(ch|ss|kk|tt|pp|jj|[a-z])$/;

function hangulSegment(c) {
  const idx = (c.codePointAt(0) ?? 0) - 0xac00;
  if (c.length !== 1 || idx < 0 || idx > 11171) return c;
  return (
    String.fromCharCode(Math.floor(idx / 588) + 0x1100) +
    String.fromCharCode(Math.floor((idx % 588) / 28) + 0x1161) +
    (idx % 28 !== 0 ? String.fromCharCode((idx % 28) + 0x11a7) : '')
  );
}

/** Converts Hangul text into Revised Romanization across adjacent blocks. */
export function romanizeKorean(text) {
  if (!HANGUL_RE.test(text)) return '';
  const blocks = text.split('').map(hangulSegment);
  let carried = '';
  const out = blocks.map((block, index) => {
    if (block.length < 2) { carried = ''; return block; }
    const next = blocks[index + 1] || '';
    let piece = carried || CHO[block[0]] || '';
    carried = '';
    piece += JUNG[block[1]] || '';
    if (block.length === 3) {
      const last = block[2];
      const nextIsBlock = next.length >= 2;
      const joined = nextIsBlock ? (JONG[last + next[0] + next[1]] ?? JONG[last + next[0]]) : undefined;
      if (joined !== undefined) {
        const onset = next[0] === '\u110B' && !JONG[last + next[0] + next[1]] ? '' : (CHO[next[0]] || '');
        const split = joined.match(ONSET_RE);
        if (nextIsBlock && next[0] === '\u110B' && split) {
          piece += joined.slice(0, -split[0].length);
          carried = split[0];
        } else if (nextIsBlock && joined !== onset && onset && joined.endsWith(onset)) {
          piece += joined.slice(0, -onset.length);
          carried = onset;
        } else {
          piece += joined;
        }
      } else {
        piece += JONG[last] || '';
      }
    }
    return piece;
  });
  return out.join('').trim();
}

// --- Lyrics parsers (NetEase YRC, Enhanced LRC with <mm:ss.xx>, Standard LRC, duet & credits) ---

function stampToMs(min, secFrac) {
  return Math.round((+min * 60 + parseFloat(String(secFrac).replace(':', '.'))) * 1000);
}

function splitDuetAndBg(raw) {
  let text = stripZw(raw).trim();
  let opposite = false;
  let isBg = false;
  const voiceMatch = text.match(/^v(\d+)\s*:\s*/i);
  if (voiceMatch) {
    opposite = Number(voiceMatch[1]) >= 2;
    text = text.slice(voiceMatch[0].length).trim();
  }
  const bgMatch = text.match(/^\[bg:\s*([\s\S]*?)\]$/i);
  if (bgMatch) {
    isBg = true;
    text = bgMatch[1].trim();
  }
  return { text, opposite, isBg };
}

/** Parses NetEase YRC ("[startMs,durMs](wordMs,wordDurMs,0)Word...") into syllable-timed lines + credits. */
export function parseYrc(text) {
  const lines = [];
  const credits = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('{')) {
      try {
        const obj = JSON.parse(trimmed);
        if (Array.isArray(obj.c)) {
          const credit = obj.c.map((x) => x.tx || '').join('').trim();
          if (credit) credits.push(credit);
        }
      } catch (_) {}
      continue;
    }
    const header = trimmed.match(/^\[(\d+),\s*(\d+)\]/);
    if (!header) continue;
    const ms = Number(header[1]);
    const dur = Math.max(0, Number(header[2]));
    const body = trimmed.slice(header[0].length);
    const syllables = [];
    const wordRe = /\((\d+),(\d+),\d+\)([^()]*)/g;
    let match;
    while ((match = wordRe.exec(body)) !== null) {
      const wStart = Number(match[1]);
      const wDur = Math.max(40, Number(match[2]));
      const rawWord = stripZw(match[3]);
      if (!rawWord) continue;
      const clean = rawWord.trim();
      if (!clean) continue;
      syllables.push({
        ms: wStart,
        endMs: wStart + wDur,
        text: clean,
        partOfWord: !/\s$/.test(rawWord),
      });
    }
    if (!syllables.length && body.trim()) {
      const { text: clean, opposite, isBg } = splitDuetAndBg(body);
      lines.push({ ms, endMs: ms + dur, text: clean, opposite, isBg, syllables: null });
      continue;
    }
    const fullText = syllables.map((s) => s.text + (s.partOfWord ? '' : ' ')).join('').trim();
    lines.push({
      ms,
      endMs: dur > 0 ? ms + dur : (syllables[syllables.length - 1]?.endMs ?? ms + 2500),
      text: fullText,
      opposite: false,
      isBg: false,
      syllables: syllables.length ? syllables : null,
    });
  }
  lines.sort((a, b) => a.ms - b.ms);
  return { kind: lines.some((l) => l.syllables?.length) ? 'Syllable' : 'Line', lines, credits };
}

/** Parses standard or Enhanced LRC ("<mm:ss.xx>") into sorted lines (with syllables when present) + metadata credits. */
export function parseEnhancedLrc(text) {
  const lines = [];
  const credits = [];
  let hasSyllables = false;
  let lrcOffset = 0;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const meta = raw.match(/^\s*\[(au|by|ar|ti|al|offset)\s*:\s*([^\]]+)\]\s*$/i);
    if (meta) {
      const k = meta[1].toLowerCase();
      if (k === 'au') {
        credits.push(...meta[2].split(/[,/&]+/).map((s) => s.trim()).filter(Boolean));
      } else if (k === 'offset') {
        const val = Number(meta[2].trim());
        if (Number.isFinite(val)) lrcOffset = Math.max(-15000, Math.min(15000, Math.round(val)));
      }
      continue;
    }
    const lead = raw.match(/^\s*(?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+/);
    if (!lead) continue;
    const stamps = [...lead[0].matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    const body = raw.slice(lead[0].length);
    const wordTags = [...body.matchAll(/<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>/g)];
    const { text: cleanLineText, opposite, isBg } = splitDuetAndBg(body.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, ''));

    for (const st of stamps) {
      const lineMs = Math.max(0, stampToMs(st[1], st[2]) - lrcOffset);
      let syllables = null;
      if (wordTags.length && stamps.length === 1) {
        hasSyllables = true;
        syllables = [];
        for (let i = 0; i < wordTags.length; i++) {
          const cur = wordTags[i];
          const next = wordTags[i + 1];
          const sliceStart = cur.index + cur[0].length;
          const sliceEnd = next ? next.index : body.length;
          const rawSeg = stripZw(body.slice(sliceStart, sliceEnd)).replace(/^v\d+\s*:\s*/i, '');
          const segText = rawSeg.trim();
          if (!segText) continue;
          const wStart = Math.max(0, stampToMs(cur[1], cur[2]) - lrcOffset);
          const wEnd = next ? Math.max(0, stampToMs(next[1], next[2]) - lrcOffset) : wStart + 650;
          syllables.push({
            ms: wStart,
            endMs: Math.max(wStart + 60, wEnd),
            text: segText,
            partOfWord: !/\s$/.test(rawSeg),
          });
        }
        if (!syllables.length) syllables = null;
      }
      lines.push({
        ms: lineMs,
        endMs: 0,
        text: cleanLineText,
        opposite,
        isBg,
        syllables,
      });
    }
  }
  lines.sort((a, b) => a.ms - b.ms);
  for (let i = 0; i < lines.length; i++) {
    const cur = lines[i];
    const next = lines[i + 1];
    const lastSylEnd = cur.syllables?.length ? cur.syllables[cur.syllables.length - 1].endMs : 0;
    const estEnd = lastSylEnd > 0 ? lastSylEnd : cur.ms + LINE_SWEEP_CAP_MS;
    cur.endMs = next ? Math.min(next.ms, estEnd) : (lastSylEnd > 0 ? lastSylEnd : cur.ms + 4000);
    if (cur.syllables?.length) {
      const last = cur.syllables[cur.syllables.length - 1];
      if (cur.endMs > last.ms) last.endMs = Math.min(cur.endMs, last.ms + 2500);
    }
  }
  return { kind: hasSyllables ? 'Syllable' : 'Line', lines, credits };
}

/** Inserts 3-dot animated interlude indicators matching Spikerko's getLyricsBetweenShow (3s intro & 3s+ gaps). */
export function insertInterludes(rawLines) {
  const out = [];
  const makeDots = (startMs, endMs, opposite) => {
    const span = Math.max(600, endMs - startMs);
    const step = span / 3;
    return {
      kind: 'interlude',
      ms: startMs,
      endMs,
      opposite: !!opposite,
      dotEnds: [startMs + step, startMs + step * 2, endMs],
    };
  };

  const vocals = rawLines.filter((l) => l.text);
  if (!vocals.length) return [];

  // Intro interlude when the first sung line starts at >= 3s.
  if (vocals[0].ms >= INTERLUDE_GAP_MS) {
    out.push(makeDots(0, vocals[0].ms, vocals[0].opposite));
  }
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (!line.text) {
      const prevEnd = out.length ? out[out.length - 1].endMs : line.ms;
      const nextMs = rawLines[i + 1]?.ms ?? (line.ms + 3000);
      if (nextMs - line.ms >= 1500 && !(out.length && out[out.length - 1].kind === 'interlude')) {
        out.push(makeDots(Math.max(prevEnd, line.ms), nextMs, rawLines[i + 1]?.opposite));
      }
      continue;
    }
    out.push({ kind: 'vocal', ...line });
    const nextVocal = rawLines.slice(i + 1).find((x) => x.text);
    const hasEmptySpacerBetween = rawLines[i + 1] && !rawLines[i + 1].text;
    if (nextVocal && !hasEmptySpacerBetween && nextVocal.ms - line.endMs >= INTERLUDE_GAP_MS) {
      out.push(makeDots(line.endMs, nextVocal.ms, nextVocal.opposite));
    }
  }
  return out;
}

function attachRomanization(entries, romaLrc, romanizeOn) {
  if (!romanizeOn) return;
  const romaLines = romaLrc ? parseEnhancedLrc(romaLrc).lines.filter((l) => l.text) : [];
  for (const entry of entries) {
    if (entry.kind !== 'vocal' || !entry.text) continue;
    let rom = '';
    if (romaLines.length) {
      let best = null;
      let bestDiff = 650;
      for (const r of romaLines) {
        const diff = Math.abs(r.ms - entry.ms);
        if (diff < bestDiff) { best = r; bestDiff = diff; }
      }
      if (best) rom = best.text;
    }
    if (!rom && HANGUL_RE.test(entry.text)) {
      rom = romanizeKorean(entry.text);
    }
    if (rom && rom.replace(/\s+/g, '').toLowerCase() !== entry.text.replace(/\s+/g, '').toLowerCase()) {
      entry.roman = rom;
    }
  }
}

/** Builds a normalized Spicy Lyrics render model from an `/api/lyrics` response. */
export function buildSpicyModel(result, { plainToo = true, romanize = true } = {}) {
  if (!result || typeof result !== 'object') return { mode: 'error', entries: [], credits: [], kind: 'None' };
  const s = result.status;
  if (s === 'off' || s === 'idle' || s === 'error' || s === 'notfound') {
    return { mode: s, entries: [], credits: [], kind: 'None', source: result.source || null };
  }
  if (s !== 'ok') return { mode: 'error', entries: [], credits: [], kind: 'None' };

  let parsed = null;
  if (result.synced) parsed = parseEnhancedLrc(result.synced);
  if (parsed?.lines?.length && result.yrc) {
    const yrc = parseYrc(result.yrc);
    if (yrc.lines.length) {
      const normalizeText = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
      const yrcByText = new Map();
      for (const line of yrc.lines) {
        if (line.text) yrcByText.set(normalizeText(line.text), line);
      }
      parsed.lines = parsed.lines.map((line) => {
        const key = normalizeText(line.text);
        let match = yrcByText.get(key);
        if (!match) {
          match = yrc.lines.find((candidate) => {
            const candidateKey = normalizeText(candidate.text);
            return candidateKey && (key.startsWith(candidateKey) || candidateKey.startsWith(key));
          });
        }
        return match?.syllables?.length ? { ...line, syllables: match.syllables } : line;
      });
      parsed.kind = parsed.lines.some((line) => line.syllables?.length) ? 'Syllable' : parsed.kind;
      if (yrc.credits?.length) parsed.credits = yrc.credits;
    }
  } else if (result.yrc) {
    parsed = parseYrc(result.yrc);
  }

  if (parsed?.lines?.length) {
    const entries = insertInterludes(parsed.lines);
    if (entries.length) {
      attachRomanization(entries, result.romanized, romanize);
      const vocals = entries.filter((e) => e.kind === 'vocal');
      return {
        mode: 'timed',
        kind: parsed.kind,
        hasDuet: vocals.some((e) => e.opposite),
        hasRtl: vocals.some((e) => isRtl(e.text)),
        entries,
        credits: parsed.credits || [],
        source: result.source || 'LRCLIB',
      };
    }
  }
  if (result.instrumental) {
    return { mode: 'instrumental', entries: [], credits: [], kind: 'None', source: result.source || null };
  }
  if (plainToo && result.plain) {
    const plainLines = String(result.plain)
      .split(/\r?\n/)
      .map((line) => ({ kind: 'static', text: line.trim(), roman: '' }));
    if (romanize) {
      for (const l of plainLines) {
        if (l.text && HANGUL_RE.test(l.text)) l.roman = romanizeKorean(l.text);
      }
    }
    return {
      mode: 'plain',
      kind: 'Static',
      hasDuet: false,
      hasRtl: plainLines.some((l) => isRtl(l.text)),
      entries: plainLines,
      credits: [],
      source: result.source || 'LRCLIB',
    };
  }
  return { mode: 'notfound', entries: [], credits: [], kind: 'None', source: result.source || null };
}

function synthesizeWords(entry) {
  const words = stripZw(entry.text).split(/\s+/).filter(Boolean);
  if (words.length <= 1) return null;
  const rawSpan = entry.endMs - entry.ms;
  const paceSpan = Number.isFinite(rawSpan) && rawSpan > 40
    ? rawSpan
    : Math.max(1000, Math.min(LINE_SWEEP_CAP_MS, entry.text.length * 135));
  const totalWeight = words.reduce((sum, w) => sum + Math.max(1, w.length), 0);
  let cursor = entry.ms;
  return words.map((word) => {
    const wDur = (Math.max(1, word.length) / totalWeight) * paceSpan;
    const wStart = cursor;
    cursor += wDur;
    return { ms: wStart, endMs: cursor, text: word, partOfWord: false };
  });
}

function createSyllableNodes(line, syllables = line.syllables) {
  const frag = document.createDocumentFragment();
  const tracks = [];
  let wordGroup = null;
  syllables.forEach((syl, idx, arr) => {
    const dur = Math.max(40, syl.endMs - syl.ms);
    const chars = [...syl.text];
    const rtl = isRtl(syl.text);
    const splitEmph = !rtl && dur >= EMPH_MIN_MS && chars.length >= 2 && chars.length <= 8;

    let el;
    if (splitEmph) {
      el = h('span', 'sp-word sp-emph');
      const letterNodes = [];
      const letterDur = dur / chars.length;
      chars.forEach((ch, li) => {
        const letterEl = h('span', 'sp-letter' + (ch.trim() ? '' : ' space'), ch);
        el.append(letterEl);
        letterNodes.push({
          el: letterEl,
          ms: syl.ms + li * letterDur,
          endMs: syl.ms + (li + 1) * letterDur,
          lastPct: -1,
        });
      });
      tracks.push({ el, ms: syl.ms, endMs: syl.endMs, letters: letterNodes, lastPct: -1 });
    } else {
      el = h('span', 'sp-word', syl.text);
      tracks.push({ el, ms: syl.ms, endMs: syl.endMs, letters: null, lastPct: -1 });
    }
    if (idx === arr.length - 1) el.classList.add('last-word');
    else if (syl.partOfWord) el.classList.add('part-word');

    const prevGlued = idx > 0 && arr[idx - 1].partOfWord;
    if (syl.partOfWord || (prevGlued && wordGroup)) {
      if (!wordGroup) {
        wordGroup = h('span', 'sp-word-group');
        frag.append(wordGroup);
      }
      wordGroup.append(el);
      if (!syl.partOfWord) wordGroup = null;
    } else {
      wordGroup = null;
      frag.append(el);
    }
    if (!syl.partOfWord && idx < arr.length - 1) {
      frag.append(document.createTextNode(' '));
    }
  });
  return { frag, tracks };
}

W['spicy-lyrics'] = {
  needs: ['state', 'fast', 'media', 'tick'],
  create(box, { o, page, w }) {
    const wq = `widget=${encodeURIComponent(`${page.id}/${w.id}`)}&type=spicy-lyrics`;
    const offset = Math.max(-5000, Math.min(5000, Number(o.offset) || 0));
    const perPlayer = parsePlayerOffsets(o.playerOffsets);
    const plainToo = o.plain !== false;
    const nowBar = o.nowBar !== false;
    const romanize = o.romanize !== false;

    box.classList.add('w-spicy-lyrics');
    if (!nowBar) box.classList.add('no-bar');

    // Blurred cover-art backdrop + ambient tint (hidden by Neo-Brutalist skin when active)
    const bgImg = h('img', 'sp-bg-img');
    bgImg.alt = '';
    bgImg.setAttribute('aria-hidden', 'true');
    const bgShade = h('div', 'sp-bg-shade');

    // Left: NowBar (cover art + title/artist + scrubbable progress bar + playback buttons)
    const coverImg = h('img', 'sp-cover-img');
    coverImg.alt = '';
    const coverPrevImg = h('img', 'sp-cover-prev');
    coverPrevImg.alt = '';
    coverPrevImg.setAttribute('aria-hidden', 'true');
    const coverPh = h('div', 'sp-cover-ph', '\u266A');
    const cover = h('div', 'sp-cover', coverPh, coverPrevImg, coverImg);

    const titleEl = h('div', 'sp-title', t('w.media.idle'));
    const artistEl = h('div', 'sp-artist', '');
    const meta = h('div', 'sp-meta', titleEl, artistEl);

    const posEl = h('span', 'sp-time', '0:00');
    const durEl = h('span', 'sp-time', '0:00');
    const progFill = h('div', 'sp-prog-fill');
    const progTip = h('div', 'sp-prog-tip', '0:00');
    progTip.setAttribute('aria-hidden', 'true');
    const progBar = h('div', 'sp-prog', progFill, progTip);
    progBar.setAttribute('role', 'slider');
    progBar.tabIndex = 0;
    progBar.setAttribute('aria-label', tp('Playback position'));
    progBar.setAttribute('aria-valuemin', '0');
    const progRow = h('div', 'sp-prog-row', posEl, progBar, durEl);

    const sendMedia = async (action) => {
      if (action === 'prev' || action === 'next') {
        switchDir = action;
        switchNavAt = performance.now();
      }
      if (action === 'playpause' && media) {
        media.posMs = mediaPosMs(media);
        media.playing = !media.playing;
        media.at = performance.now();
        box.classList.toggle('playing', media.playing);
      }
      const res = await api('/media/' + action, 'POST');
      if (res && typeof res === 'object' && 'media' in res) {
        setMediaState(res.media);
      } else if (action === 'prev' || action === 'next') {
        const fresh = await api('/media').catch(() => null);
        if (fresh && typeof fresh === 'object' && 'media' in fresh) setMediaState(fresh.media);
      }
    };
    const mkBtn = (ico, action, label, cls = '') => {
      const b = h('button', 'sp-btn' + (cls ? ' ' + cls : ''), ico);
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => { haptic(); sendMedia(action); });
      return b;
    };
    const playSvg = h('span', 'ico');
    playSvg.innerHTML = '<svg class="i-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>'
      + '<svg class="i-pause" viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
    const playBtn = h('button', 'sp-btn play', playSvg);
    playBtn.type = 'button';
    playBtn.setAttribute('aria-label', tp('Play or pause'));
    playBtn.addEventListener('click', () => { haptic(); sendMedia('playpause'); });
    const controls = h('div', 'sp-controls',
      mkBtn(icon('skip-back'), 'prev', tp('Previous track')),
      playBtn,
      mkBtn(icon('skip-forward'), 'next', tp('Next track')));

    const nowBarEl = h('div', 'sp-nowbar', cover, meta, progRow, controls);

    // Right: synced / word-swept / line-swept / plain lyrics stage + scroll-to-active pill
    const list = h('div', 'sp-list');
    const note = h('div', 'sp-note');
    const jumpLabel = h('span', 'sp-jump-txt', tp('Jump to current'));
    const jumpArrow = h('span', 'sp-jump-ico', '\u2193');
    const jumpBtn = h('button', 'sp-jump', jumpArrow, jumpLabel);
    jumpBtn.type = 'button';
    jumpBtn.hidden = true;
    const creditEl = h('div', 'sp-credit', 'Spicy Lyrics');
    const stage = h('div', 'sp-stage', list, jumpBtn, note, creditEl);

    const layout = h('div', 'sp-layout', nowBarEl, stage);
    box.append(bgImg, bgShade, layout);

    let lastArt = '', lastTrack = '', lastLyricKey = '', result = null;
    let model = { mode: 'idle', entries: [], credits: [], kind: 'None' };
    let rows = [];
    let shown = -2, loading = false, retryAt = 0, timedShown = null, reqGen = 0;
    let scrub = null, scrubTrack = '';
    let userScrolledAt = 0;
    let lastSweptIndex = -1;
    let rafId = 0;
    let switchDir = 'next', lastSwitchDir = 'next', switchNavAt = 0;
    let switchTimer = 0, listEnterTimer = 0, coverPrevTimer = 0, stageAnimPending = false;

    const triggerSwitchAnim = (dir) => {
      lastSwitchDir = dir === 'prev' ? 'prev' : 'next';
      if (coverImg.classList.contains('on') && coverImg.getAttribute('src')) {
        coverPrevImg.src = coverImg.src;
        coverPrevImg.classList.remove('out-next', 'out-prev');
        void coverPrevImg.offsetWidth;
        coverPrevImg.classList.add(lastSwitchDir === 'prev' ? 'out-prev' : 'out-next');
        clearTimeout(coverPrevTimer);
        coverPrevTimer = setTimeout(() => {
          coverPrevImg.classList.remove('out-next', 'out-prev');
          coverPrevImg.removeAttribute('src');
        }, 380);
      }
      box.classList.remove('sp-switching-next', 'sp-switching-prev');
      void box.offsetWidth;
      box.classList.add(lastSwitchDir === 'prev' ? 'sp-switching-prev' : 'sp-switching-next');
      clearTimeout(switchTimer);
      switchTimer = setTimeout(() => {
        box.classList.remove('sp-switching-next', 'sp-switching-prev');
      }, 460);
      stageAnimPending = true;
    };

    const triggerStageEnter = () => {
      if (!stageAnimPending) return;
      stageAnimPending = false;
      list.classList.remove('sp-list-enter-next', 'sp-list-enter-prev');
      void list.offsetWidth;
      list.classList.add(lastSwitchDir === 'prev' ? 'sp-list-enter-prev' : 'sp-list-enter-next');
      clearTimeout(listEnterTimer);
      listEnterTimer = setTimeout(() => {
        list.classList.remove('sp-list-enter-next', 'sp-list-enter-prev');
      }, 440);
    };

    const curMedia = () => {
      const shown = media || D.state?.media;
      if (!shown || shown.phone) return shown;
      const fresh = D.state?.media;
      if (!fresh || fresh.title !== shown.title || fresh.app !== shown.app) return shown;
      const age = Math.min(Math.max(Number(fresh.ageMs) || 0, 0), 5000);
      return { ...fresh, at: performance.now() - age };
    };
    const nowMs = () => mediaPosMs(curMedia());
    const hasPos = () => Number(curMedia()?.durMs) > 0;
    const lyricKey = (m) => (m?.title
      ? [m.phone ? 'phone' : 'computer', m.app, m.title, m.artist, m.album, m.durMs].join('\n')
      : '');
    const mediaKey = lyricKey;
    const say = (txt) => { note.textContent = txt; note.hidden = !txt; };

    const stopRaf = () => { if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } };
    const startRaf = () => {
      if (rafId || !curMedia()?.playing || !rows.length) return;
      const step = () => {
        rafId = 0;
        const m = curMedia();
        if (!m?.playing || !rows.length) return;
        if (!scrub) {
          updateProgressOnly(m);
          follow(false);
        }
        rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    };

    const pauseAutoScroll = () => { userScrolledAt = performance.now(); };
    list.addEventListener('wheel', pauseAutoScroll, { passive: true });
    list.addEventListener('touchmove', pauseAutoScroll, { passive: true });
    jumpBtn.addEventListener('click', () => {
      haptic();
      userScrolledAt = 0;
      jumpBtn.hidden = true;
      follow(true);
    });

    // Progress scrubbing (pointer & keyboard)
    const canScrub = () => !!(media && media.durMs > 0 && media.canSeek);
    const msAtX = (x) => {
      const r = progBar.getBoundingClientRect();
      return Math.round(Math.min(1, Math.max(0, (x - r.left) / Math.max(1, r.width))) * media.durMs);
    };
    const seekMedia = (ms) => {
      const m = curMedia();
      if (!m || m.durMs <= 0 || !m.canSeek) return false;
      const target = Math.round(Math.max(0, Math.min(m.durMs, ms)));
      m.posMs = target;
      m.at = performance.now();
      m.hold = performance.now() + 2500;
      if (m.phone) phoneMediaControl('seek', target);
      else api('/media/seek?ms=' + target, 'POST').catch(() => {});
      return true;
    };
    const showBar = (ms) => {
      const pct = media?.durMs > 0 ? (ms / media.durMs) * 100 : 0;
      progFill.style.width = `${pct}%`;
      progBar.style.setProperty('--tip', `${pct}%`);
      progTip.textContent = fmtTime(ms);
      posEl.textContent = fmtTime(ms);
      progBar.setAttribute('aria-valuenow', String(Math.round(ms)));
    };
    const cancelScrub = () => {
      if (!scrub) return;
      progBar.classList.remove('scrubbing');
      try { progBar.releasePointerCapture(scrub.id); } catch (_) {}
      scrub = null;
      emit('media.scrub', false);
    };
    progBar.addEventListener('pointerdown', (e) => {
      if (!canScrub()) return;
      e.preventDefault(); e.stopPropagation();
      const ms = msAtX(e.clientX);
      scrub = { id: e.pointerId, track: scrubTrack, ms };
      progBar.setPointerCapture(e.pointerId);
      progBar.classList.add('scrubbing');
      showBar(ms);
      emit('media.scrub', true);
    });
    progBar.addEventListener('pointermove', (e) => {
      if (!scrub || e.pointerId !== scrub.id) return;
      scrub.ms = msAtX(e.clientX);
      showBar(scrub.ms);
    });
    const finishScrub = (e) => {
      if (!scrub || e.pointerId !== scrub.id) return;
      const ms = scrub.ms;
      cancelScrub();
      if (!media || scrubTrack !== mediaKey(media)) return;
      seekMedia(ms);
      userScrolledAt = 0;
      showBar(ms);
      follow(true);
    };
    progBar.addEventListener('pointerup', finishScrub);
    progBar.addEventListener('pointercancel', (e) => { if (scrub && e.pointerId === scrub.id) cancelScrub(); });
    progBar.addEventListener('keydown', (e) => {
      if (!canScrub()) return;
      const step = { ArrowLeft: -5000, ArrowDown: -5000, ArrowRight: 5000, ArrowUp: 5000, PageDown: -15000, PageUp: 15000 }[e.key];
      if (!step && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      const base = nowMs();
      const ms = e.key === 'Home' ? 0 : e.key === 'End' ? Math.max(0, media.durMs - 1000) : Math.min(media.durMs, Math.max(0, base + step));
      seekMedia(ms);
      userScrolledAt = 0;
      showBar(ms);
      follow(true);
    });

    const paint = () => {
      rows = []; shown = -2; timedShown = null; lastSweptIndex = -1; userScrolledAt = 0;
      jumpBtn.hidden = true;
      box.classList.remove('timed', 'plain');
      list.classList.remove('has-duet', 'has-rtl', 'syllable-mode');
      if (!lastLyricKey) { list.replaceChildren(); creditEl.textContent = 'Spicy Lyrics'; say(t('w.lyrics.idle')); return; }
      if (loading || !result) { list.replaceChildren(); say(t('w.lyrics.loading')); return; }

      model = buildSpicyModel(result, { plainToo, romanize });
      creditEl.textContent = model.source ? `Spicy Lyrics · ${model.source}` : 'Spicy Lyrics';

      const msgByMode = {
        off: t('w.lyrics.off'),
        idle: t('w.lyrics.idle'),
        error: t('w.lyrics.error'),
        notfound: t('w.lyrics.notFound'),
        instrumental: t('w.lyrics.instrumental'),
      };
      if (msgByMode[model.mode]) {
        list.replaceChildren();
        say(msgByMode[model.mode]);
        stageAnimPending = false;
        return;
      }

      if (model.hasDuet) list.classList.add('has-duet');
      if (model.hasRtl) list.classList.add('has-rtl');

      const appendCredits = () => {
        if (!model.credits?.length) return;
        list.append(h('div', 'sp-credits', tpv('Written by {names}', { names: model.credits.join(', ') })));
      };

      if (model.mode === 'timed' && hasPos()) {
        box.classList.add('timed');
        if (model.kind === 'Syllable') list.classList.add('syllable-mode');
        timedShown = true;
        rows = model.entries.map((entry) => {
          if (entry.kind === 'interlude') {
            const dots = [h('span', 'sp-dot', '\u2022'), h('span', 'sp-dot', '\u2022'), h('span', 'sp-dot', '\u2022')];
            const el = h('div', 'sp-line sp-gap musical-line' + (entry.opposite ? ' opposite' : ''),
              h('div', 'sp-dots', ...dots));
            el.addEventListener('click', () => {
              if (!canScrub()) return;
              haptic(); userScrolledAt = 0;
              seekMedia(entry.ms);
              follow(true);
            });
            return { entry, el, dots, syllables: null, lastLinePct: -1 };
          }
          const el = h('div', 'sp-line' + (entry.opposite ? ' opposite' : '') + (isRtl(entry.text) ? ' rtl' : ''));
          const sylList = entry.syllables?.length ? entry.syllables : synthesizeWords(entry);
          let syllables = null;
          if (sylList?.length) {
            const built = createSyllableNodes(entry, sylList);
            el.append(built.frag);
            syllables = built.tracks;
          } else {
            el.textContent = entry.text;
          }
          if (entry.roman) el.append(h('div', 'sp-roman', entry.roman));
          el.addEventListener('click', () => {
            if (!canScrub()) return;
            haptic();
            userScrolledAt = 0;
            const target = entry.ms - offsetFor(perPlayer, curMedia()?.app, offset);
            seekMedia(target);
            follow(true);
          });
          return { entry, el, dots: null, syllables, lastLinePct: -1 };
        });
        list.replaceChildren(...rows.map((r) => r.el));
        appendCredits();
        say('');
        follow(true);
        triggerStageEnter();
        return;
      }

      box.classList.add('plain');
      timedShown = false;
      const staticEntries = model.entries.filter((e) => e.kind === 'vocal' || e.kind === 'static');
      list.replaceChildren(...staticEntries.map((l) => {
        const lineEl = h('div', 'sp-line' + (l.text ? '' : ' sp-gap') + (isRtl(l.text) ? ' rtl' : ''), l.text || ' ');
        if (l.roman) lineEl.append(h('div', 'sp-roman', l.roman));
        return lineEl;
      }));
      appendCredits();
      say(model.mode === 'timed' ? t('w.lyrics.noPosition') : t('w.lyrics.plain'));
      list.scrollTop = 0;
      triggerStageEnter();
    };

    const resetWordProgress = (r, pct) => {
      if (r.dots) {
        r.dots.forEach((d) => {
          d.classList.toggle('sung', pct >= 100);
          d.classList.remove('active');
          d.style.setProperty('--sp-dp', `${pct}%`);
        });
      }
      if (r.syllables) {
        for (const s of r.syllables) {
          if (s.lastPct !== pct) {
            s.lastPct = pct;
            s.el.style.setProperty('--sp-wp', `${pct}%`);
            s.el.classList.toggle('sung', pct >= 100);
            s.el.classList.toggle('active', false);
          }
          if (s.letters) {
            for (const lt of s.letters) {
              if (lt.lastPct !== pct) {
                lt.lastPct = pct;
                lt.el.style.setProperty('--sp-lp', `${pct}%`);
                lt.el.classList.toggle('sung', pct >= 100);
              }
            }
          }
        }
      }
      if (r.lastLinePct !== pct) {
        r.lastLinePct = pct;
        r.el.style.setProperty('--sp-p', `${pct}%`);
      }
    };

    const follow = (jump = false) => {
      const m = curMedia();
      if (!rows.length || !m) return;
      const pos = nowMs() + offsetFor(perPlayer, m.app, offset);
      const entries = rows.map((r) => r.entry);
      const at = lyricAt(entries, pos);
      const activeRow = at >= 0 ? rows[at] : null;
      const lineChanged = at !== shown || jump;

      if (lineChanged) {
        if (lastSweptIndex >= 0 && lastSweptIndex < rows.length && lastSweptIndex !== at) {
          resetWordProgress(rows[lastSweptIndex], lastSweptIndex < at ? 100 : 0);
        }
        shown = at;
        lastSweptIndex = at;
        rows.forEach((r, i) => {
          r.el.classList.toggle('now', i === at);
          r.el.classList.toggle('past', i < at);
        });
      }

      if (activeRow) {
        const entry = activeRow.entry;
        if (activeRow.dots) {
          const prevBoundary = entry.ms;
          const boundaries = [prevBoundary, ...entry.dotEnds];
          activeRow.dots.forEach((d, di) => {
            const ds = boundaries[di];
            const de = boundaries[di + 1];
            const dp = de > ds ? Math.max(0, Math.min(100, ((pos - ds) / (de - ds)) * 100)) : 100;
            d.style.setProperty('--sp-dp', `${dp.toFixed(1)}%`);
            d.classList.toggle('active', pos >= ds && pos < de);
            d.classList.toggle('sung', pos >= de);
          });
        } else if (activeRow.syllables) {
          for (const s of activeRow.syllables) {
            const dur = Math.max(40, s.endMs - s.ms);
            const wp = Math.max(0, Math.min(100, ((pos - s.ms) / dur) * 100));
            const rounded = Math.round(wp * 2) / 2;
            const isActive = pos >= s.ms && pos <= s.endMs;
            const isSung = pos > s.endMs;
            const stateKey = isActive ? 1 : isSung ? 2 : 0;
            if (rounded !== s.lastPct || stateKey !== s.lastState) {
              s.lastPct = rounded;
              s.lastState = stateKey;
              s.el.style.setProperty('--sp-wp', `${rounded}%`);
              s.el.classList.toggle('active', isActive);
              s.el.classList.toggle('sung', isSung);
            }
            if (s.letters) {
              for (const lt of s.letters) {
                const ldur = Math.max(20, lt.endMs - lt.ms);
                const lp = Math.round(Math.max(0, Math.min(100, ((pos - lt.ms) / ldur) * 100)));
                const lActive = pos >= lt.ms && pos < lt.endMs;
                const lSung = pos >= lt.endMs;
                const lState = lActive ? 1 : lSung ? 2 : 0;
                if (lp !== lt.lastPct || lState !== lt.lastState) {
                  lt.lastPct = lp;
                  lt.lastState = lState;
                  lt.el.style.setProperty('--sp-lp', `${lp}%`);
                  lt.el.classList.toggle('sung', lSung);
                  lt.el.classList.toggle('active', lActive);
                }
              }
            }
          }
        } else {
          const span = Math.max(300, Math.min(LINE_SWEEP_CAP_MS, entry.endMs - entry.ms));
          const p = Math.max(0, Math.min(100, ((pos - entry.ms) / span) * 100)).toFixed(1);
          activeRow.el.style.setProperty('--sp-p', `${p}%`);
        }
      }

      // Auto-scroll vs manual-scroll pause with floating jump button
      const el = rows[Math.max(0, at)]?.el;
      if (!el) return;
      const top = Math.max(0, el.offsetTop - list.clientHeight * 0.42 + el.offsetHeight / 2);
      const userScrolling = !jump && userScrolledAt && performance.now() - userScrolledAt < USER_SCROLL_COOLDOWN_MS;
      const away = Math.abs(list.scrollTop - top) > list.clientHeight * 0.45;
      if (userScrolling || (userScrolledAt && away)) {
        jumpArrow.textContent = top < list.scrollTop ? '\u2191' : '\u2193';
        jumpBtn.hidden = false;
        return;
      }
      userScrolledAt = 0;
      jumpBtn.hidden = true;
      if (!lineChanged) return;
      if (jump) list.scrollTop = top;
      else list.scrollTo?.({ top, behavior: 'smooth' });
    };

    const fetchFor = async (key) => {
      const gen = ++reqGen;
      if (o.lookup === false) { loading = false; result = { status: 'off' }; paint(); return; }
      loading = true; result = null; paint();
      let ans;
      try { ans = await api(`/lyrics?${wq}`, 'GET', 20_000); }
      catch (_) { ans = { status: 'error' }; }
      if (gen !== reqGen || key !== lastLyricKey) return;
      loading = false;
      result = ans && typeof ans === 'object' ? ans : { status: 'error' };
      if (result.status === 'error') retryAt = Date.now() + 30_000;
      paint();
    };

    const updateProgressOnly = (m) => {
      if (!m || !m.title || scrub) return;
      const cur = m.durMs > 0 ? nowMs() : 0;
      posEl.textContent = fmtTime(cur);
      const pct = m.durMs > 0 ? (cur / m.durMs) * 100 : 0;
      progFill.style.width = `${pct}%`;
      progBar.setAttribute('aria-valuenow', String(Math.round(cur)));
    };

    const updateNowBar = () => {
      const m = curMedia();
      const playing = !!(m && m.playing && m.title);
      box.classList.toggle('playing', playing);
      const mk = mediaKey(m);
      if (mk !== scrubTrack) { cancelScrub(); scrubTrack = mk; }

      if (!m || !m.title) {
        stopRaf();
        titleEl.textContent = t('w.media.idle');
        artistEl.textContent = '';
        posEl.textContent = '0:00';
        durEl.textContent = '0:00';
        progFill.style.width = '0%';
        if (lastArt) {
          lastArt = '';
          coverImg.classList.remove('on'); coverImg.removeAttribute('src');
          bgImg.classList.remove('on'); bgImg.removeAttribute('src');
          coverPh.hidden = false;
          setArtColor(null);
        }
        return;
      }

      titleEl.textContent = m.title || '';
      artistEl.textContent = [m.artist, m.album].filter(Boolean).join(' · ') || '';
      durEl.textContent = m.durMs > 0 ? fmtTime(m.durMs) : t('w.media.live');
      progBar.setAttribute('aria-valuemax', String(Math.round(m.durMs || 0)));
      updateProgressOnly(m);
      if (playing && rows.length) startRaf();
      else stopRaf();

      const artUrl = m.artId ? `${API}/art?id=${encodeURIComponent(m.artId)}` : (m.art ? `${API}${m.art}` : '');
      const artKey = artUrl ? String(m.artId || m.art) : '';
      if (artKey !== lastArt) {
        lastArt = artKey;
        if (artUrl) {
          coverImg.classList.remove('on');
          coverPh.hidden = false;
          coverImg.onload = () => {
            if (lastArt !== artKey) return;
            coverImg.classList.add('on');
            bgImg.src = artUrl; bgImg.classList.add('on');
            coverPh.hidden = true;
            const c = averageColor(coverImg);
            if (c) {
              setArtColor(c);
              if (pages[curPage]?.id === page.id) {
                document.documentElement.style.setProperty('--ambient', c);
              }
            }
          };
          coverImg.onerror = () => {
            if (lastArt !== artKey) return;
            coverImg.classList.remove('on'); bgImg.classList.remove('on'); coverPh.hidden = false;
          };
          coverImg.src = artUrl;
        } else {
          coverImg.onload = null;
          coverImg.onerror = null;
          coverImg.classList.remove('on'); coverImg.removeAttribute('src');
          bgImg.classList.remove('on'); bgImg.removeAttribute('src');
          coverPh.hidden = false;
          setArtColor(null);
        }
      }
    };

    paint();
    updateNowBar();
    // Trigger an immediate /media read so MediaMonitor enters 1s active polling right away.
    api('/media').then((res) => {
      if (res && typeof res === 'object' && 'media' in res) setMediaState(res.media);
    }).catch(() => {});

    return {
      update(kind) {
        const key = lyricKey(curMedia());
        if (key !== lastTrack) {
          const hadTrack = !!lastTrack;
          lastTrack = key;
          lastLyricKey = key;
          if (key) {
            if (hadTrack) {
              const dir = performance.now() - switchNavAt < 4000 ? switchDir : 'next';
              switchNavAt = 0;
              triggerSwitchAnim(dir);
            }
            fetchFor(key);
            api('/media').then((res) => {
              if (res && typeof res === 'object' && 'media' in res) setMediaState(res.media);
            }).catch(() => {});
          } else {
            stageAnimPending = false;
            result = null; paint();
          }
        } else if (key && result?.status === 'error' && !loading && Date.now() > retryAt) {
          fetchFor(key);
        } else if (timedShown !== null && timedShown !== hasPos()) {
          paint();
        }
        if (kind === 'state' || kind === 'fast' || kind === 'tick') {
          updateNowBar();
          if (!scrub && rows.length && (kind === 'fast' || kind === 'state' || curMedia()?.playing)) follow();
        }
      },
      destroy() {
        stopRaf();
        cancelScrub();
        clearTimeout(switchTimer);
        clearTimeout(listEnterTimer);
        clearTimeout(coverPrevTimer);
      },
    };
  },
};
