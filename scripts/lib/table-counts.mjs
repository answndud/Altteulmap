// 테이블별 행 수를 읽는다. 테이블이 하나라도 없으면 쿼리가 실패한다.
export function readTableCounts(sql) {
  return sql`
    select table_name, row_count
    from (
      select 'admin_actions' as table_name, count(*)::int as row_count from admin_actions
      union all select 'auth_accounts', count(*)::int from auth_accounts
      union all select 'auth_sessions', count(*)::int from auth_sessions
      union all select 'bookmarks', count(*)::int from bookmarks
      union all select 'categories', count(*)::int from categories
      union all select 'comments', count(*)::int from comments
      union all select 'content_reports', count(*)::int from content_reports
      union all select 'moderation_suggestions', count(*)::int from moderation_suggestions
      union all select 'place_categories', count(*)::int from place_categories
      union all select 'place_reactions', count(*)::int from place_reactions
      union all select 'places', count(*)::int from places
      union all select 'price_items', count(*)::int from price_items
      union all select 'price_reports', count(*)::int from price_reports
      union all select 'users', count(*)::int from users
      union all select 'visit_activity', count(*)::int from visit_activity
    ) counts
    order by table_name asc
  `;
}
