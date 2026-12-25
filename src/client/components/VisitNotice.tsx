/** 방문 기록으로 무엇을 얼마나 보관하는지 알린다. */
export function VisitNotice() {
  return (
    <details
      data-testid="visit-notice"
      className="text-xs leading-5 text-[var(--altteul-text-secondary)]"
    >
      <summary className="w-fit cursor-pointer py-2.5 underline underline-offset-2">
        방문 기록 안내
      </summary>
      <p className="max-w-2xl break-keep pb-3">
        이용 통계를 위해 방문한 화면 경로, 공유 링크로 들어왔는지와 어떤 공유
        버튼이었는지, 방문 시각과 횟수, 임의로 만든 방문자 식별값(로그인한 경우
        계정 식별값)을 120일간 보관합니다. 검색어는 저장하지 않습니다. 비로그인
        방문자 식별값은 브라우저 쿠키에 담기며 마지막 방문부터 1년간 유지됩니다.
      </p>
    </details>
  );
}
