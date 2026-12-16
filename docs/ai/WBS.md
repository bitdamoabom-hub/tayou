# Tayou WBS (Work Breakdown Structure)

> **단일 병합 창구(Single Merge Gate)**: 사용자(또는 지정된 PM 세션)만 최종 병합·배포를 승인한다.  
> **기본 검증 명령**: `npm test` · `npx tsc --noEmit` · `npm run check:i18n` · `npm run build`  
> **비용/실호출 게이트**: `--env-file=.env`를 쓰는 `import-*`·`worker-once` 및 `ICN_OPENAPI_LIVE=1` 외부 API 실호출 테스트는 사용자 승인 후에만 실행한다.

| ID | 작업 단위 | 담당 파일/디렉터리 (충돌 방지) | 관련 계약/스키마 | 완료 기준 (DoD) | 병합 순서 | 상태 |
| :- | :-------- | :----------------------------- | :--------------- | :-------------- | :-------: | :--- |
| W1 | 5개 언어 i18n 피벗 (`en` 기본 + `tw` 번체) | `lib/i18n/*`, `proxy.ts`, `lib/lang-choice.ts`, `lib/station-names.ts`, `lib/attractions.ts`, `lib/tour-spots.ts`, `lib/food-picks.ts`, `lib/naver.ts`, `lib/translate.ts`, `app/[lang]/layout.tsx`, `app/sitemap.ts`, `app/api/me/route.ts`, `db/051-lang-tw.sql` | `Lang = 'ko' \| 'en' \| 'zh' \| 'tw' \| 'ja'` | 기존 테스트 + 신규 i18n/tw 테스트 통과, `tsc --noEmit` 통과 | 1 | `done` |
| W2 | GPS 분기·공항 데이터·실내 게이트 길안내·API 어댑터 | `lib/use-geo.ts`, `lib/travel/geo-zone.ts`, `lib/travel/icn-data.ts`, `lib/travel/icn-wayfinder.ts`, `lib/travel/airport-api.ts`, `lib/travel/trip-profile.ts`, `lib/travel/airport-sky-svg.ts`, `app/api/airport/transport/route.ts`, `tests/geo-zone.test.ts`, `tests/icn-wayfinder.test.ts`, `tests/airport-api.test.ts` | `TravelZone`, `GateAnchorId`, `AirportTransportResponse` | T1/T2/영종도/서울/해외 분기·실내 게이트 방향·시간표 파싱/폴백 단위테스트 100% 통과 | 2 | `done` |
| W3 | 메인 페이지 4화면 구현 (시안 1:1 반영) | `app/[lang]/page.tsx`, `components/travel/HomeRouter.tsx`, `components/travel/AirportHome.tsx`, `components/travel/IndoorGateFinder.tsx`, `components/travel/TravelHome.tsx`, `components/travel/PreArrivalHome.tsx`, `app/globals.css` | `tayou_main_page_mockups.html` 시안 계약 | 주간(T2)/심야(T1)/서울메인/해외·GPS미확인 4상태 전환, 실내 게이트 길안내, 다크/라이트 및 5개 언어 깨짐 없음 | 3 | `done` |
| W4 | 여행자 쉘 (4탭바·2스텝 온보딩·`/kit`·`/trip`) | `components/TabBar.tsx`, `components/Onboarding.tsx`, `app/[lang]/kit/page.tsx`, `components/kit/TravelKitView.tsx`, `app/[lang]/trip/page.tsx`, `components/trip/MyTripView.tsx` | 4탭(`Today/Move/Kit/Trip`), 비로그인 `localStorage` | 비로그인 즉시 작동, 오프라인 Show Korean·교통카드 추천·환율·1330 동작, `check:i18n` 통과 | 4 | `done` |
| W5 | 통합 검증 & 독립 적대적 QA | 전체 변경 범위 | `npm test`, `tsc`, `check:i18n`, `next build`, adversarial-verify | 전 검증 그린 + 독립 QA `PASS` + `docs/ai/HANDOFF.md` 갱신 | 5 | `done` |
| W6 | v3 핵심 로직 & 5개 언어 사전 | `lib/travel/v3-plan.ts`, `lib/travel/trip-profile.ts`, `lib/tour-spots.ts`, `lib/i18n/korean-cards.ts`, `lib/i18n/dict/v3.ts`, `lib/i18n/parts.ts`, `tests/v3-plan.test.ts` | `AirportAreaId`, `TransitPickResult`, `EsimPickResult`, `LocalCollectionId` | 5개 언어 `check:i18n --strict` 0오류, v3 단위테스트 100% 통과 | 6 | `done` |
| W7 | 플로팅 글래스 4탭바 & v3 CSS | `components/TabBar.tsx`, `app/globals.css` | 4탭 + 하단 108px 안전영역, 라이트/다크 호환 | 하단 CTA 겹침 0건, 390px 가로 오버플로 0건 | 7 | `done` |
| W8 | Scene 01~04 (온보딩 3컷 + 해외 10초 시뮬레이터) | `components/Onboarding.tsx`, `components/travel/PreArrivalHome.tsx`, `components/travel/HomeRouter.tsx` | 비로그인 `localStorage`, 항공사+숙소+일수 시뮬레이터 | 3컷 스토리보드 + 언어/통화 원탭 + 맞춤 플랜 생성·공유 동작 | 8 | `done` |
| W9 | Scene 05~06 (인천공항 주간 숙소별 추천 + 심야) | `components/travel/AirportHome.tsx` | 2026 팩트 유지 + 숙소 지역 1탭 맞춤 추천 | 홍대·명동·강남·동대문·서울역 맞춤 결론 + 2D 도면 + 심야 N6701 | 9 | `done` |
| W10 | Scene 07~08 (서울 시내 홈 + 로컬 컬렉션 스플릿뷰) | `components/travel/TravelHome.tsx`, `components/travel/LocalCollectionsView.tsx`, `app/[lang]/collections/page.tsx`, `app/sitemap.ts` | 막차 카운트다운 + 3컷 벤토 + `food-picks.json` 지도 스플릿 | 막차·ShowCard 바로가기 + 컬렉션 지도/필터/1분 오디오팁/주문카드 동작 | 10 | `done` |
| W11 | Scene 09~10 (카드·eSIM 계산기 + ShowCard TTS) & 전수 QA | `components/kit/TravelKitView.tsx`, `components/ShowCard.tsx` | `Our Pick` 일당가 계산기 + Tax Refund + TTS/조합기 | `tsc`, `npm test`, `check:i18n --strict`, `next build`, 독립 QA `PASS` | 11 | `done` |
