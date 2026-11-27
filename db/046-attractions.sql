-- 길찾기 관광지 검색: 서울시 관광 명소 (열린데이터 TbVwAttractions, 비짓서울), one row per place and language, coordinates found once
-- with Kakao by scripts/import-attractions.ts (null = not found: kept, never searched). ~2,600 rows, no index. Re-runnable.
create table if not exists attractions (
  code text not null, lang text not null, -- visitseoul code without its language prefix; ko / en / ja / zh-CN / zh-TW
  name text not null, addr text, use_time text, closed text, subway_info text, tags text, url text,
  lng double precision, lat double precision, -- the same for every language of a place
  primary key (code, lang)
);
