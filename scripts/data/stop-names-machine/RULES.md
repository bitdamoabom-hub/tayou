# Seoul bus stop name translation rules (ko → en / zh-Hans / ja)

These names are shown to foreign riders next to the Korean name on a bus app, so they must match what riders see on
signs and hear in announcements. Translate the NAME only; never add explanations.

## Output
For each input chunk `in/NNN.json` (a JSON array of Korean names) write `out/NNN.json`: one JSON object whose keys are
**every input name, copied exactly** (same characters, same order), each value `{"en": "...", "zh": "...", "ja": "..."}`.
No other keys, no comments, valid UTF-8 JSON. Never leave Hangul in en/zh/ja.

## Style
- Parts joined by `.` in Korean → en `", "`, zh `"·"`, ja `"、"`. Example: `광진구청.구의역3번출구` →
  `Gwangjin-gu Office, Guui Station Exit 3` / `广津区厅·九宜站3号出口` / `クァンジン区庁、クイ駅3番出口`.
- en: Revised Romanization for Korean proper names, Title Case, hyphen before admin units (`Gaebong 1-dong`, `Jongno-gu`,
  `Jongno 2-ga`, `Sinsa-ro`). Use the well-known official English for brands, universities, hospitals, companies,
  palaces and landmarks (Lotte, Hyundai, KT, Xi, Sungkyunkwan University, Gyeongbokgung Palace, COEX).
- zh: use the Hanja of Korean place names when known (江南, 钟路, 往十里) in simplified characters; generic words
  translated; brand names in their usual Chinese or kept in Latin letters (Xi公寓, KT广场). Pure-Korean names with no
  Hanja: translate the meaning if obvious (싸리고개 → 胡枝岭), else transliterate with common characters.
- ja: proper nouns in katakana by Korean pronunciation (カンナム, ワンシムニ); generic words in Japanese kanji/kana.
  Admin units: 洞 → `ドン` after the katakana name (`ケボン1ドン`), 区 → `区`, 街 → `ガ`.
- Subway: `역` Station / 站 / 駅; `N번출구` `Exit N` / `N号出口` / `N番出口`; `2호선교대역` → `Line 2 Gyodae Station` /
  `2号线教大站` / `2号線キョデ駅`. Use the official station names (e.g. 교대 Seoul Nat'l Univ. of Education → `Gyodae`).

## Glossary (en / zh / ja)
| Korean | en | zh | ja |
|---|---|---|---|
| 사거리 | Sageori | 十字路口 | 十字路 |
| 삼거리 | Samgeori | 三岔路口 | 三叉路 |
| 오거리 | Ogeori | 五岔路口 | 五叉路 |
| 교차로 | Intersection | 交叉路口 | 交差点 |
| 입구 | Entrance | 入口 | 入口 |
| 앞 / 정문 / 후문 | (drop "앞") / Main Gate / Back Gate | 前 / 正门 / 后门 | 前 / 正門 / 裏門 |
| 종점 / 차고지 | Terminal / Garage | 终点站 / 车库 | 終点 / 車庫 |
| (임시) / (구) | (Temporary) / (Former) | (临时) / (旧) | (臨時) / (旧) |
| 아파트 | Apt. | 公寓 | アパート |
| N단지 | Complex N | N区 | N団地 |
| N동 (building) | Bldg. N | N栋 | N棟 |
| 주민센터 / 동주민센터 | Community Service Center | 居民中心 | 住民センター |
| 구청 / 시청 | Gu Office / City Hall | 区厅 / 市厅 | 区庁 / 市庁 |
| 우체국 / 경찰서 / 소방서 | Post Office / Police Station / Fire Station | 邮局 / 警察署 / 消防署 | 郵便局 / 警察署 / 消防署 |
| 초등학교 / 중학교 / 고등학교 / 대학교 | Elementary School / Middle School / High School / University | 小学 / 初中 / 高中 / 大学 | 小学校 / 中学校 / 高等学校 / 大学 |
| 병원 / 의원 | Hospital / Clinic | 医院 / 诊所 | 病院 / 医院 |
| 시장 | Market | 市场 | 市場 |
| 교회 / 성당 / 사 (temple) | Church / Catholic Church / Temple | 教会 / 天主教堂 / 寺 | 教会 / カトリック教会 / 寺 |
| 공원 / 체육관 / 도서관 | Park / Gymnasium / Library | 公园 / 体育馆 / 图书馆 | 公園 / 体育館 / 図書館 |
| 다리 / 교 (bridge) | Bridge (`Mokdonggyo Bridge`) | 桥 | 橋 |
| 고개 / 터널 | Pass / Tunnel | 岭 / 隧道 | 峠 / トンネル |
| 상가 / 오피스텔 | Shopping Center / Officetel | 商业街 / 商住两用楼 | 商店街 / オフィステル |
| 마을 | Village | 村 | 村 |

## Official examples (follow this style)
See `examples.json` (60 official Seoul translations, cleaned).
