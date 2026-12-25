# 0003. 가격 검수를 advisory lock과 조건부 UPDATE로 직렬화한다

상태: 채택 · 관련 코드: `src/worker/admin/admin-price-helpers.ts`, `admin-price-review-repository.ts`, `src/worker/services/price-report-rules.ts`

## 맥락
운영자 두 명이 같은 제보를 동시에 승인·반려하거나, 같은 장소·메뉴의 서로 다른 제보를 동시에 승인하면 상태가 두 번 바뀌거나 `verified` 판정이 어긋날 수 있다.

## 결정
- 장소 단위: 가격 제보 검수, 가격 항목 수정, 장소 승인은 트랜잭션의 첫 구문에서 `pg_advisory_xact_lock(hashtextextended(placeId, 0))`을 잡는다. 대표 가격과 검증 수는 장소의 모든 가격 항목으로 계산하기 때문이다.
- 상태 전이는 `UPDATE ... WHERE report_status = 'pending_review' RETURNING`으로 선점한다. 선점에 실패하면 `DomainError(CONFLICT)`다.
- 검증 기준은 서로 다른 제보자 2명 이상(`VERIFICATION_REPORTER_THRESHOLD`)이며 순수 함수로 분리해 단위 테스트한다.
- 공개 제보는 `submission_key`(장소·제보자·라벨·가격·단위의 SHA-256) unique와 `ON CONFLICT DO NOTHING`으로 재전송을 멱등 처리한다. 이미 처리된 제보와 겹치면 그 키를 비우고 새 제보를 저장한다.
- 가격의 기준일은 승인 시각이 아니라 제보 시각이다. 현재 가격보다 오래된 제보는 이력으로만 남긴다.

## 대안과 버린 이유
- **제보·메뉴 단위 잠금(이전 결정)**: 같은 장소의 다른 메뉴를 동시에 승인하면 대표 가격이 둘이 되거나 deadlock이 났다([측정](../06-성능/결과/2026-12-25-1차-버그-수정.md)).
- **`SELECT ... FOR UPDATE`**: 대상 행이 있을 때만 잠글 수 있어 "아직 없는 price_item을 만드는" 그룹 직렬화에는 맞지 않는다.
- **낙관적 락(version 컬럼)**: 충돌 시 재시도 로직이 필요하고, 두 번째 요청을 빨리 실패시키면 되는 이 흐름에는 조건부 UPDATE가 더 단순하다.
- **SERIALIZABLE**: 재시도 처리가 전 구간에 퍼진다.

## 결과와 한계
- 잠금은 트랜잭션이 끝나면 풀리며 `lock_timeout`(2초)이 대기를 제한한다. 시간 초과(`55P03`)는 409로 답하고 운영자가 다시 시도한다. 운영 왕복 지연에서는 승인 한 건이 잠금을 약 5초 잡으므로, 같은 장소를 동시에 승인하면 두 번째는 대개 409가 된다.
- 동시 승인 경합은 통합 테스트(`price-lifecycle.test.ts`, `price-concurrency.test.ts`, `price-lock-timeout.test.ts`)로 고정했다. 해시 충돌 가능성은 64bit라 이 규모에서 무시할 수 있다.
