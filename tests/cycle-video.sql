-- Run in a disposable PostgreSQL database, after loading the migration against
-- a mock mentorships(id,mentor_id,mentee_id,status,start_date,expected_end_date).
begin;
do $$
declare
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid();
 x jsonb; y jsonb;
begin
 insert into mentorships(id,mentor_id,mentee_id,status) values(c,a,b,'active'),(d,a,b,'paused');
 assert cycle_video_state(c,gen_random_uuid(),'start','test')->>'state'='denied';
 assert cycle_video_state(d,a,'start','test')->>'state'='denied';
 assert cycle_video_state(c,b,'status','test')->>'state'='free';
 x:=cycle_video_state(c,a,'start','test');
 y:=cycle_video_state(c,b,'start','test');
 assert x=y and x->>'state'='active' and x->>'paid'='false';
 assert (select expires-started=interval '30 minutes' from cycle_video_sessions where cycle=c);
 update cycle_video_sessions set issued=true,started=started-interval '1 hour',expires=expires-interval '1 hour' where cycle=c;
 assert cycle_video_state(c,b,'start','test')->>'state'='payment';
 insert into cycle_video_orders(reference,cycle,payer,cents,mode) values('ref',c,b,1000,'test');
 begin
 insert into cycle_video_orders(reference,cycle,payer,cents,mode) values('ref2',c,a,1000,'test');
 raise exception 'duplicate checkout';
 exception when unique_violation then null; end;
 assert cycle_video_state(c,a,'redeem','test')->>'state'='payment';
 update cycle_video_orders set paid_at=now(),pending=false where reference='ref';
 assert cycle_video_state(c,a,'redeem','live')->>'state'='payment';
 assert cycle_video_state(c,b,'status','test')->>'state'='credit';
 x:=cycle_video_state(c,a,'redeem','test');
 update cycle_video_sessions set started=started-interval '2 minutes',expires=expires-interval '2 minutes' where not issued;
 assert cycle_video_state(c,b,'status','test')->>'state'='credit';
 x:=cycle_video_state(c,a,'redeem','test');
 assert x->>'paid'='true' and x=cycle_video_state(c,b,'start','test');
 update cycle_video_sessions set issued=true,started=started-interval '1 hour',expires=expires-interval '1 hour' where cycle=c;
 assert cycle_video_state(c,a,'redeem','test')->>'state'='payment';
 update cycle_video_sessions set issued=true,started=started-interval '8 days',expires=expires-interval '8 days' where cycle=c;
 assert cycle_video_state(c,b,'status','test')->>'state'='free';
 delete from cycle_video_sessions;
 insert into cycle_video_sessions(cycle,started,expires)
 select d,now(),now()+interval '30 minutes' from generate_series(1,149);
 assert cycle_video_state(c,a,'start','test')->>'state'='active';
 insert into mentorships(id,mentor_id,mentee_id,status) values(a,a,b,'active');
 assert cycle_video_state(a,b,'start','test')->>'state'='payment';
 assert cycle_video_usage()->>'reserved'='9000';
 assert not has_function_privilege('authenticated','cycle_video_state(uuid,uuid,text,text)','execute');
 assert not has_table_privilege('anon','cycle_video_orders','select');
end $$;
rollback;
