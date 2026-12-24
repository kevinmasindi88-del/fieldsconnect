// Run against an isolated in-memory Postgres only, never production.
// Set PGLITE_MODULE to the installed @electric-sql/pglite entrypoint if needed.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");

test("junior workspace enforces consent, isolation, adult oversight and revocation", async () => {
  const db = new PGlite();
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12,"0");
  const admin = id(1), junior = id(2), second = id(3), outsider = id(4), otherAdmin = id(5), noConsent = id(6);
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create schema private;
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
      grant usage on schema auth to authenticated, anon;
      grant execute on function auth.uid() to authenticated, anon;
      create table public.profiles(id uuid primary key,is_active boolean not null default true,deleted_at timestamptz,profile_visibility text default 'private');
      grant select on public.profiles to authenticated;
      create table public.fc_guardian_declarations(user_id uuid primary key,approval_declared boolean not null check (approval_declared));
      create table public.platform_roles(user_id uuid primary key,role text not null,revoked_at timestamptz);
      create table public.admin_audit_logs(actor_id uuid,action text,target_type text,target_id uuid);
      create function public.current_platform_role() returns text language sql security definer set search_path='' as
      $$ select coalesce((select role from public.platform_roles where user_id=auth.uid() and revoked_at is null),'user') $$;
      grant execute on function public.current_platform_role() to authenticated;
      insert into public.profiles(id) values ('${admin}'),('${junior}'),('${second}'),('${outsider}'),('${otherAdmin}'),('${noConsent}');
      insert into public.fc_guardian_declarations values ('${junior}',true),('${second}',true);
      insert into public.platform_roles values ('${admin}','admin',null),('${otherAdmin}','admin',null);
    `);
    const source = await readFile(new URL("../supabase/migrations/20261224172206_junior_fc_mod_workspace.sql", import.meta.url),"utf8");
    await db.exec(source);
    const use = async (actor, role="authenticated") => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor]);
      await db.exec("set role " + role);
    };
    const grant = (member, supervisor) => db.query("insert into public.junior_fc_mod_members(user_id,supervisor_id,consent_reviewed) values($1,$2,true)", [member, supervisor]);
    const visible = async (table) => Number((await db.query("select count(*) as count from public."+table)).rows[0].count);
    await use(admin);
    await assert.rejects(grant(noConsent,admin), /guardian declaration/i);
    await assert.rejects(grant(junior,otherAdmin), /supervising administrator/i);
    await grant(junior,admin);
    await use(otherAdmin);
    await grant(second,otherAdmin);
    await use(junior);
    assert.equal(await visible("junior_fc_mod_members"),1);
    await assert.rejects(grant(outsider,junior));
    await db.exec("update public.junior_fc_mod_members set revoked_at=now() where user_id='"+junior+"'");
    assert.equal(await visible("junior_fc_mod_members"),1);
    await db.exec("insert into public.junior_fc_mod_feedback(task_key,outcome,notes) values('ideas','idea','Fictional suggestion')");
    await assert.rejects(db.exec("insert into public.junior_fc_mod_feedback(task_key,outcome,notes) values('live-report','idea','Not allowed')"));
    await assert.rejects(db.exec("insert into public.junior_fc_mod_feedback(user_id,task_key,outcome) values('"+second+"','ideas','idea')"));
    assert.equal(await visible("junior_fc_mod_feedback"),1);
    await use(second); assert.equal(await visible("junior_fc_mod_feedback"),0);
    await use(outsider);
    assert.equal(await visible("junior_fc_mod_members"),0);
    assert.equal(await visible("junior_fc_mod_feedback"),0);
    await assert.rejects(db.exec("insert into public.junior_fc_mod_feedback(task_key,outcome) values('ideas','idea')"));
    await use(otherAdmin); assert.equal(await visible("junior_fc_mod_feedback"),0);
    await use(admin); assert.equal(await visible("junior_fc_mod_feedback"),1);
    await db.exec("update public.junior_fc_mod_members set revoked_at=now() where user_id='"+junior+"'");
    await use(junior);
    assert.equal(await visible("junior_fc_mod_members"),0);
    assert.equal(await visible("junior_fc_mod_feedback"),0);
    await assert.rejects(db.exec("insert into public.junior_fc_mod_feedback(task_key,outcome) values('ideas','idea')"));
    await use("", "anon");
    await assert.rejects(db.exec("select * from public.junior_fc_mod_members"));
    await db.exec("reset role");
    assert.equal(await visible("admin_audit_logs"),3);
    assert.deepEqual((await db.query("select role from public.platform_roles where user_id=$1",[junior])).rows,[]);
    await db.query("delete from public.fc_guardian_declarations where user_id=$1",[second]);
    await use(second); assert.equal(await visible("junior_fc_mod_members"),0);
  } finally { await db.close(); }
});
