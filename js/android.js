// android.js — 안드로이드 앱(위젯 · 알람)과 연결
// 앱 안에서 열렸을 때만 동작하고, 크롬(PC/휴대폰)에서는 아무것도 하지 않습니다.
// 앱에 넘기는 것: 쓴 날짜 목록 · 오늘~7일 복선 할 일 · 시각이 적힌 할 일의 알람 시각 (일기 본문은 넘기지 않음)
import * as S from './storage.js';

const bridge = window.EotuAndroid || null;
export const isApp = !!bridge;

/** 그날 일기를 '썼다'의 기준: 본문이나 주석에 글이 있음 (자동으로 넘어온 복선만 있는 날은 제외) */
export const isWritten = (d) => !!(d.body.trim() || d.footnote.trim());

const CHECK_RE = /^(\s*(?:[-*]\s*)?)\[( |x|X)\]\s?/;
const TIME_RE = /^\[?([01]?\d|2[0-3]):([0-5]\d)\]?\s*(.*)$/;
const AHEAD_DAYS = 7;

/** 복선 한 줄 → { text, h, m } (완료됐거나 할 일이 아니면 null) */
function parseLine(line) {
  const m = line.match(CHECK_RE);
  if (m && m[2].toLowerCase() === 'x') return null;
  const text = line.replace(CHECK_RE, '').replace(/^\s*[-*]\s*/, '').trim();
  if (!text) return null;
  const t = text.match(TIME_RE);
  if (!m && !t) return null; // 체크박스도 시각도 없는 줄은 할 일로 보지 않음
  return t ? { text, h: Number(t[1]), m: Number(t[2]), rest: t[3].trim() } : { text };
}

function buildState() {
  const live = S.liveDiaries();
  const today = S.todayStr();
  const from = S.addDays(today, -400);
  const written = [...new Set(live.filter((d) => d.date >= from && d.date <= today && isWritten(d)).map((d) => d.date))].sort();

  const todos = {};
  const alarms = [];
  const now = Date.now();
  for (let i = 0; i <= AHEAD_DAYS; i++) {
    const date = S.addDays(today, i);
    const items = live.filter((d) => d.date === date)
      .flatMap((d) => d.foreshadow.split('\n').map(parseLine).filter(Boolean));
    if (!items.length) continue;
    todos[date] = items.map((x) => x.text);
    const [y, mo, da] = date.split('-').map(Number);
    items.filter((x) => x.h !== undefined).forEach((x) => {
      const at = new Date(y, mo - 1, da, x.h, x.m).getTime();
      const hhmm = `${String(x.h).padStart(2, '0')}:${String(x.m).padStart(2, '0')}`;
      if (at > now) alarms.push({ at, title: `${hhmm} ${x.rest || '할 일'}` });
    });
  }
  return { written, todos, alarms };
}

let timer = null;
/** 앱에 최신 상태 전달 (저장이 잦으므로 잠시 모아서) */
export function push(delay = 800) {
  if (!isApp) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    try { bridge.update(JSON.stringify(buildState())); } catch (e) { console.warn('앱 전달 실패', e); }
  }, delay);
}

// ---------- 알림 설정 ----------
export function getSettings() {
  try { return JSON.parse(bridge.getSettings()); } catch { return { remindOn: true, remindTime: '21:00', todoOn: true }; }
}
export function setSettings(patch) { if (isApp) bridge.setSettings(JSON.stringify(patch)); }
export const notifPermission = () => (isApp ? bridge.notifPermission() : 'denied');
export function requestNotifPermission() { if (isApp) bridge.requestNotifPermission(); }

// ---------- 앱 → 웹 이벤트 ----------
const handlers = new Set();
export function onEvent(fn) { handlers.add(fn); }
window.addEventListener('eotu-android', (e) => handlers.forEach((fn) => { try { fn(e.detail || {}); } catch (err) { console.error(err); } }));

/** 구글 드라이브 권한 요청 (interactive=false면 창 없이 조용히 시도) → { token, expiresIn } 또는 { error } */
export function googleAuth(interactive) {
  return new Promise((resolve) => {
    if (!isApp) { resolve({ error: 'not-app' }); return; }
    const fn = (d) => { if (d.type === 'auth') { handlers.delete(fn); resolve(d); } };
    handlers.add(fn);
    bridge.googleAuth(!!interactive);
  });
}
