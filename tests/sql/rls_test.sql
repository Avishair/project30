-- Two users. User 1 stores data; user 2 and anonymous try to read, change, delete or overwrite it.
\set ON_ERROR_STOP off
\pset tuples_only on
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.vaults(data) values ('{"v":1}');
select 'u1 push', (select string_agg(x->>'status', ',') from jsonb_array_elements(public.push_records('[{"id":"transactions:t1","collection":"transactions","iv":"AAAAAAAAAAAAAAAA","ct":"Y2lwaGVydGV4dGNpcGhlcnRleHQ=","deleted":false,"base_rev":0}]'::jsonb)) x);
reset role;

set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'RESULT u2 sees u1 records: ' || count(*) from public.records;
select 'RESULT u2 sees u1 vault: ' || count(*) from public.vaults;
update public.records set ct = 'aGFja2VkaGFja2VkaGFja2VkaGE=' where id = 'transactions:t1';
select 'RESULT u2 push over u1 id: ' || (select string_agg(x->>'status', ',') from jsonb_array_elements(public.push_records('[{"id":"transactions:t1","collection":"transactions","iv":"BBBBBBBBBBBBBBBB","ct":"aGFja2VkaGFja2VkaGFja2VkaGE=","deleted":false,"base_rev":1}]'::jsonb)) x);
insert into public.records(user_id, id, collection, iv, ct) values ('11111111-1111-1111-1111-111111111111', 'transactions:t9', 'transactions', 'BBBBBBBBBBBBBBBB', 'aGFja2VkaGFja2VkaGFja2VkaGE=');
insert into public.vaults(user_id, data) values ('11111111-1111-1111-1111-111111111111', '{"evil":1}');
delete from public.records;
reset role;

set role anon; set request.jwt.claim.sub = '';
select 'RESULT anon read' , count(*) from public.records;
select public.push_records('[]'::jsonb);
reset role;

-- user 1 deleting is not possible either (deletions are encrypted tombstones)
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
delete from public.records where id = 'transactions:t1';
reset role;

select 'RESULT final u1 record ct: ' || ct || ' rev ' || rev from public.records where id = 'transactions:t1';
select 'RESULT rows owned by u2: ' || count(*) from public.records where user_id = '22222222-2222-2222-2222-222222222222';
select 'RESULT u1 vault: ' || data::text from public.vaults where user_id = '11111111-1111-1111-1111-111111111111';
select 'RESULT rls on: ' || string_agg(relname || '=' || relrowsecurity || '/' || relforcerowsecurity, ' ') from pg_class where relname in ('records','vaults');
