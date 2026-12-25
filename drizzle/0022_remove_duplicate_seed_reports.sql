-- 예전 seed는 최신 가격을 이력과 최신 가격 양쪽으로 넣어, 상세 화면의 가격 이력에 같은 줄이 두 번 나왔다.
-- 장소, 품목, 금액, 날짜가 모두 같은 "최신 가격" 행이 있을 때만 "이력" 쪽 행을 지운다. 사용자 제보는 건드리지 않는다.
DELETE FROM "price_reports" AS history
USING "price_reports" AS latest
WHERE history."comment" = '이력 시드 데이터'
  AND latest."comment" = '최신 가격 시드 데이터'
  AND history."place_id" = latest."place_id"
  AND history."normalized_label" = latest."normalized_label"
  AND history."amount" = latest."amount"
  AND history."created_at" = latest."created_at"
  AND history."reporter_user_id" IS NOT DISTINCT FROM latest."reporter_user_id";
