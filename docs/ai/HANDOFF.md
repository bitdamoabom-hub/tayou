# Handoff (2026-12-17)
## Done
- **Supabase `food_picks` 75곳 풀필드 동기화**: 전 매장 사진 5장·평균 17.7개 구조화 메뉴(`대표`/가격/설명)·`hours_json`(KST 실시간 영업중/브레이크/휴무 판별)·스토리 → `lib/food-picks-db.json` + `scripts/sync-food-picks-db.ts`(`npm run sync-food-picks`)
- **`/collections` 전면 리디자인**: 실제 네이버 지도 SDK v3(페이지 번호 핀 1~8 + 지도 프리뷰 카드 → 상세 열기) + 매장 상세 시트(`FoodDetailSheet`: 5장 스와이프 갤러리·메뉴 다중 선택→한국어 주문카드 TTS·요일별 시간표·택시카드·전화·네이버) + 8개 페이지네이션·검색·7개 업종·지금 영업중·정렬
- 검증: `tsc` 0오류, `npm test` 915/915 통과, `check:i18n --strict` 신규 0건, `npm run build` 173p 성공
## Remaining (최우선: 타 화면 UX/텍스트 다이어트)
- [1] **문장 → 숫자·태그 1~2줄 압축**: `dict/v3.ts`·`travel.ts`의 공항·시내·키트 긴 설명/코칭 문장 삭제, 버튼·칩 2~3단어화, `muted` 서브설명 70% 제거
- [2] **메인 화면 섹션 축소 & 시트화**: 시내 홈(`TravelHome`) 중복 블록 정리, 공항 홈(`AirportHome`) 최적 루트 1개+2D 지도 중심(비교/경고/꿀팁은 시트)
- [3] **Kit 계산기 초간결화**: `TravelKitView` 3줄 체크리스트/긴 경고 제거 → 핵심 추천+가격+1탭 CTA만 노출
- [4] 수정 후 `tsc`, `npm test`, `check:i18n --strict`, `npm run build` 검증 및 360~390px 실화면 점검
## Watch Out
- `lib/food-picks.json`(29곳)은 `tests/food-picks.test.ts` 계약용 유지; 신규 75곳 풀필드 데이터는 `lib/food-picks-db.json`에 분리됨
- `lib/tour-spots.ts`의 `SPOTS`(6종) 순서 보존, `check:i18n --strict` 때문에 `.tsx`/로직 파일에 한글 리터럴 금지
- `npm run build` 뒤 `next dev` 기동 시 `.next` 캐시 정리 필요 (`docs/ai/DECISIONS.md` 2026 팩트 유지)
