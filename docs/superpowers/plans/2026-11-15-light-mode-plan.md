# 라이트 모드 계획

**목표:** 밝은 화면을 쓰는 사람, 낮에 햇빛 아래서 보는 사람을 위해 라이트 모드를 더한다. 기본은 **휴대폰 설정을 따라가기**, 내 정보에서 직접 고를 수도 있다.

**지금 상태:** `app/globals.css`는 다크 전용이다. 색은 대부분 `:root` 토큰(`--bg`, `--card`, `--text`, `--accent` …)을 쓰지만, CSS 안에 하드코딩된 색이 약 25곳 있다(탭바 배경, 그림자, 스켈레톤, 스낵바, 지도 마커 등). `app/layout.tsx`의 `themeColor`와 `colorScheme`도 다크로 고정돼 있다. 카카오 지도는 원래 밝아서 손댈 게 없다.

## 화면
- 내 정보 → **화면 테마**: `시스템 설정 따라가기`(기본) · `라이트` · `다크`. 3칸짜리 세그먼트 버튼(기존 `.seg`).
- 고른 값은 `localStorage['theme']`에 둔다. 로그인 없이도 되고, 기기마다 따로다(서버 저장 안 함, 필요 없음).

## 색 (라이트)
| 토큰 | 다크(지금) | 라이트 |
|---|---|---|
| `--bg` | `#0b0c0f` | `#f4f5f7` |
| `--card` / `--card-2` | `#16181d` / `#1e2127` | `#ffffff` / `#eceef1` |
| `--text` / `--sub` / `--faint` | `#eceef1` / `#959ba6` / `#5f6570` | `#14161a` / `#5b616c` / `#8a909a` |
| `--line` | `#262a31` | `#e1e4e8` |
| `--accent` | `#3ddcff` | `#0086a6` (흰 바탕 글자 대비 4.5:1 이상. 형광 시안은 흰 바탕에서 안 읽힘) |
| `--accent-ink` | `#00161c` | `#ffffff` |
| `--accent-soft` | 시안 14% | `rgba(0,134,166,.10)` |
| `--danger` | `#ff6b6b` | `#d93636` |
| 새 토큰 `--shadow` | `rgba(0,0,0,.4)` | `rgba(20,22,26,.12)` |
| 새 토큰 `--dot` | `#3a3e47` | `#c4c8cf` |

지하철 노선색(LINES)은 공식 색이라 두 모드 모두 그대로 쓴다.

## 할 일
1. **하드코딩 색을 토큰으로.** `globals.css`의 `rgba(0,0,0,.x)` 그림자 → `var(--shadow)`. `#3a3e47` → `var(--dot)`. 탭바 `rgba(11,12,15,.96)` → `color-mix(in srgb, var(--bg) 96%, transparent)`. 스켈레톤 `#262a31` → `var(--line)`. 스낵바 `#2a2e36`, 토스트 `rgba(30,33,39,.95)`, `.noti p #c9ccd2`, `.bv-mk*` 지도 마커 색 → 기존 토큰. 이 단계에서는 다크 화면이 픽셀 단위로 그대로여야 한다.
2. **라이트 토큰 추가.** `:root[data-theme='light']`와 `@media (prefers-color-scheme: light) { :root:not([data-theme='dark']) { … } }`에 위 표의 값. `color-scheme`도 같이 바꾼다(스크롤바, 시간 입력칸 색).
3. **깜빡임 없이 적용.** `app/layout.tsx` `<head>`에 한 줄짜리 인라인 스크립트로, 첫 그리기 전에 `localStorage.theme`을 읽어 `<html data-theme>`를 단다(`try/catch`; 시크릿 모드는 시스템 설정). `<html suppressHydrationWarning>`.
4. **상태 표시줄 색.** `viewport.themeColor`를 `[{ media: '(prefers-color-scheme: light)', color: '#f4f5f7' }, { media: '(prefers-color-scheme: dark)', color: '#0b0c0f' }]`로, `colorScheme: 'light dark'`. 직접 고른 테마는 `<meta name="theme-color">`를 같은 스크립트가 고쳐 준다.
5. **내 정보에 고르는 칸.** `app/me` 페이지에 세그먼트 3개. 누르면 `data-theme`과 localStorage를 바로 바꾼다. 시스템 모드는 속성을 지운다.
6. **확인.** 브라우저에서 홈·버스·지하철·지도·알림·내 정보·온보딩·시트·스낵바를 라이트와 다크로 한 장씩 캡처. 시안 글자, 비활성 회색, 상태 알약(`StatusPill`), 지도 위 마커의 대비를 본다.

## 안 하는 것
- 서버에 테마 저장 (기기마다 다른 게 자연스러움).
- 카카오 지도 다크 스타일 (카카오가 지원 안 함. 지금도 지도만 밝음).
- 푸시 알림 아이콘이나 스플래시 이미지 따로 만들기 (스플래시는 CSS라 토큰만 따라감).

## 위험
- 1단계에서 놓친 하드코딩 색이 라이트에서 검은 덩어리로 보일 수 있다 → 6단계 캡처로 잡는다. `grep -n "#[0-9a-f]\{3,6\}\|rgba(" app/globals.css`로 남은 것을 확인한다(토큰 정의 줄만 남아야 함).
- 인라인 스크립트는 CSP를 쓰게 되면 nonce가 필요하다(지금은 CSP 없음).

**크기:** CSS 위주, 반나절. 새 의존성 없음.
