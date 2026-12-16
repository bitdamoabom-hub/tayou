# Tayou Architecture & Policy Decisions (DECISIONS)

> 새 세션이나 검증관이 과거 합의를 임의로 뒤집지 않도록 중요한 설계·정책 결정을 기록한다.

## 템플릿
- **날짜**: YYYY-MM-DD
- **결정**: 무엇을 어떻게 정했는가
- **배경/이유**: 왜 이 선택을 했는가
- **금지/주의(Constraints)**: 이후 세션이 깨뜨리면 안 되는 계약·규칙

---

## 기록
- **2026-12-04 · AI 네이티브 개발 운영 규칙 도입**
  - **결정**: 전역 플러그인 `ai-native-dev` 규칙과 `docs/ai/{WBS,DECISIONS,HANDOFF}.md` 외부 기억 구조를 사용한다.
  - **배경/이유**: 긴 대화 문맥으로 인한 토큰 낭비와 회귀 결함을 줄이고, 구현과 독립 검증을 분리하기 위함.
  - **금지/주의**: `.env` 기반 외부 API/DB 일괄 스크립트(`import-*`, `worker-once`)는 승인 없이 자동 실행하지 않으며, 테스트 출력·로그에 키를 노출하지 않는다.

- **2026-12-14 · 해외 여행객 동반자(Korea Travel Companion) 전면 피벗**
  - **결정**:
    1. **GPS 자동 분기:** 인천공항·영종도(약 12km 반경 + T1/T2 1.8km 정밀 판별) 진입 시 `AirportHome` 자동 진입, 그 외 한국 내 지역은 `TravelHome`, 해외/위치 미확인 시 `PreArrivalHome` 표시. 우상단 1탭으로 공항↔시내 상호 전환 허용.
    2. **브랜드 100% 집중:** 기존 국내 출퇴근(`HomeCommute`/`routines`) 및 동네 게시판(`/town`) UI 진입점은 숨기고, DB 테이블과 기존 라우트(`/buses`, `/subway`, `/map`, `/alerts`, `/me`)는 호환성 유지를 위해 안전 보존한다.
    3. **언어 정책:** 기본(Fallback) 언어를 `en`(영어)으로 전환하고, 대만·홍콩 여행객용 번체중문(`tw` / `zh-Hant`)을 추가해 5개 언어(`en/ko/ja/zh/tw`)를 지원한다.
    4. **출시 순서:** PWA(모바일 웹) 우선 완성 후 Capacitor Android 앱으로 확장한다.
    5. **인천공항 실시간 API & 3-Layer 실내 길안내:** AREX 일반열차는 기존 `/api/subway/arrivals`를 재사용하고, 인천공항 버스(`B551177/BusInformation/getBusInfo`) 및 공항철도 운행정보(`B551177/AirportRailroadOperationInfo/getAirportRailroad`)는 검증된 2026 시간표 폴백 + `ICN_OPENAPI_LIVE=1` 환경변수 게이트 실연동 구조로 구축한다. 실내 출구→버스/철도 안내는 GPS 축 투영(Layer 1) + 1탭 출구/입국장 보정(Layer 2) + 네이버 실내지도 딥링크(Layer 3) 하이브리드로 제공한다.
  - **배경/이유**: 기존 대중교통·다국어·길찾기 자산을 재활용해 외국인 한국 여행의 최대 페인포인트(인천공항 입국·이동·교통카드·언어장벽)를 비로그인 즉시 해결하기 위함.
  - **금지/주의**:
    - 핵심 여행 기능(공항 모드·체크리스트·숙소 저장·Show Korean 카드·환율 계산)은 로그인 없이 `localStorage` 기반으로 100% 동작해야 한다.
    - `db/042-user-lang.sql`의 `users_lang_check` 제약 때문에 `PATCH /api/me`는 `db/051-lang-tw.sql` 적용 전에도 `tw` 요청이 실패하지 않도록 방어 처리해야 한다.
    - 2026 최신 팩트(아시아나 OZ → T2 이전, 11/23~ 인천공항 1·2터미널역 B1 해외카드로 ₩10,000 충전된 교통카드 ₩15,000 구매 가능, K-ETA 면제 2027년 말 연장 및 면제 입국자 e-Arrival Card 필수, 기후동행카드 공항 승차 불가, N6001 폐선, N6002 서울역 미정차, 서울역 IBK 폐쇄)를 임의로 옛 정보로 되돌리지 않는다.
