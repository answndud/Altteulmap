-- 로컬 시드 DB에 합성 데이터를 더한다. 운영 DB에 실행하지 않는다.
-- synthetic scale-up of alt_base. deterministic.
select setseed(0.42);
set synchronous_commit=off;
insert into users(id,email,nickname,created_at) select md5('u'||g)::uuid,'u'||g||'@load.test','사용자'||g, now()-random()*interval '400 days' from generate_series(1,200000) g;
insert into places(id,name,business_name,description,road_address,latitude,longitude,status,representative_price_amount,representative_price_label,verified_price_item_count,last_price_updated_at,created_at,updated_at,slug,note,district,primary_category_slug,like_count,dislike_count,source_provider)
select md5('p'||g)::uuid, b.name||' '||g, b.business_name, b.description, b.road_address, b.latitude+(random()-.5)*.08, b.longitude+(random()-.5)*.08,
 case when g%50=0 then 'pending_review' else 'active' end::place_status, 1000+(random()*15000)::int, b.representative_price_label, b.verified_price_item_count,
 now()-random()*interval '300 days', now()-random()*interval '400 days', now()-random()*interval '300 days','load-'||g,b.note,b.district,b.primary_category_slug,0,0,'load'
from generate_series(1,99000) g join (select *,row_number() over(order by slug)-1 rn from places where latitude is not null) b on b.rn=g%(select count(*) from places where latitude is not null and source_provider<>'load');
insert into place_categories(place_id,category_id,is_primary) select p.id,c.id,true from places p join categories c on c.slug=p.primary_category_slug where p.source_provider='load' on conflict do nothing;
insert into price_items(id,place_id,label,normalized_label,amount,is_representative,verification_status,latest_reported_at,source_provider)
select md5('i'||g||'-'||k)::uuid,md5('p'||g)::uuid,'메뉴'||k,'메뉴'||k,1000+(random()*15000)::int,k=1,'verified',now()-random()*interval '300 days','load' from generate_series(1,99000) g, generate_series(1,2) k;
insert into price_reports(place_id,price_item_id,reporter_visitor_id,label,normalized_label,amount,report_status,created_at,source_provider)
select md5('p'||g)::uuid,md5('i'||g||'-'||(1+k%2))::uuid,md5('v'||(random()*100000)::int),'메뉴'||(1+k%2),'메뉴'||(1+k%2),1000+(random()*15000)::int,(case when k=5 and g%5=0 then 'pending_review' when k=4 and g%7=0 then 'rejected' else 'accepted' end)::price_report_status, now()-random()*interval '400 days','load' from generate_series(1,99000) g, generate_series(1,5) k;
-- hot place = load-1
insert into price_reports(place_id,price_item_id,reporter_visitor_id,label,normalized_label,amount,report_status,created_at,source_provider)
select md5('p1')::uuid,md5('i1-1')::uuid,md5('hv'||g),'메뉴1','메뉴1',5000+(g%7)*100,'accepted',now()-random()*interval '400 days','load' from generate_series(1,20000) g;
insert into comments(place_id,user_id,visitor_id,body,created_at) select md5('p1')::uuid,case when g%2=0 then md5('u'||(1+g%200000))::uuid end,case when g%2=1 then md5('v'||g) end,'가격 그대로고 양도 많아요. 점심에는 줄이 깁니다 '||g,now()-random()*interval '400 days' from generate_series(1,20000) g;
insert into comments(place_id,visitor_id,body,created_at) select md5('p'||(1+(random()*98999)::int))::uuid,md5('v'||g),'좋아요 '||g,now()-random()*interval '400 days' from generate_series(1,200000) g;
insert into place_reactions(user_id,place_id,reaction_type) select md5('u'||g)::uuid,md5('p1')::uuid,(case when g%5=0 then 'dislike' else 'like' end)::place_reaction_type from generate_series(1,100000) g;
insert into place_reactions(visitor_id,place_id,reaction_type) select md5('v'||g),md5('p'||(2+(random()*98990)::int))::uuid,'like' from generate_series(1,200000) g on conflict do nothing;
-- large accounts: demo user gets 2000 bookmarks; u1 100, u2 10000
insert into bookmarks(user_id,place_id,created_at) select (select id from users where email='demo@altteulmap.local'),md5('p'||g)::uuid,now()-g*interval '1 minute' from generate_series(1,2040) g where g%50<>0;
insert into bookmarks(user_id,place_id,created_at) select md5('u1')::uuid,md5('p'||g)::uuid,now()-g*interval '1 minute' from generate_series(1,102) g where g%50<>0;
insert into bookmarks(user_id,place_id,created_at) select md5('u2')::uuid,md5('p'||g)::uuid,now()-g*interval '1 minute' from generate_series(1,10204) g where g%50<>0;
insert into bookmarks(user_id,place_id) select md5('u'||(3+(random()*199000)::int))::uuid,md5('p'||(1+(random()*98999)::int))::uuid from generate_series(1,300000) on conflict do nothing;
insert into auth_sessions(session_token,user_id,expires) select md5('s'||g)||md5('t'||g),md5('u'||(1+g%200000))::uuid,now()+(random()*8-1)*interval '1 day' from generate_series(1,300000) g;
insert into visit_activity(actor_key,visitor_id,route_group,route_path,visit_date,bucket_started_at,hit_count,entry_ref,entry_source)
select 'visitor:'||md5('v'||a),md5('v'||a),'public','/map',(b at time zone 'Asia/Seoul')::date,b,1+(random()*5)::int,case when random()<.05 then 'share' end,case when random()<.05 then 'detail' end
from (select (random()*100000)::int a, to_timestamp(floor(extract(epoch from now()-random()*interval '120 days')/1800)*1800) b from generate_series(1,1500000)) x on conflict do nothing;
insert into public_write_rate_limits(scope,actor_key,bucket_started_at,count,expires_at) select 'comment','visitor:'||md5('v'||g),to_timestamp(floor(extract(epoch from now())/600)*600)-(g%200)*interval '10 min',1,now()+(random()-.7)*interval '2 hours' from generate_series(1,500000) g;
insert into content_reports(target_type,target_id,reason_type,detail,status,created_at) select (array['place','price_item','comment'])[1+g%3]::content_report_target_type,case g%3 when 0 then md5('p'||(1+g%99000))::uuid when 1 then md5('i'||(1+g%99000)||'-1')::uuid else gen_random_uuid() end,'wrong_info','틀림',(array['open','reviewing','resolved','dismissed'])[1+(g/3)%4]::content_report_status,now()-random()*interval '300 days' from generate_series(1,50000) g;
update places set like_count=80000,dislike_count=20000 where slug='load-1';
