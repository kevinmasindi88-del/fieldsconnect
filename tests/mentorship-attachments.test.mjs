import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync("components/mentorship/MentorshipWorkspace.tsx", "utf8");
const sql = readFileSync("supabase/migrations/20261211180000_mentorship_update_attachments.sql", "utf8");
test("attachments are size and MIME restricted on client and storage", () => {
 assert.match(source, /5 \* 1024 \* 1024/);
 assert.match(sql, /file_size_limit=5242880/);
 assert.match(sql, /public=false/);
 assert.doesNotMatch(sql, /video\//);
});
test("download uses authenticated private storage", () => {
 assert.match(source, /\.from\("mentorship-attachments"\)\.download\(/);
 assert.doesNotMatch(source, /createSignedUrl\(/);
 assert.match(sql, /public\.is_mentorship_participant\(u\.mentorship_id\)/);
 assert.match(sql, /u\.attachment_path=name/);
});
test("upload is bound to update author and participant", () => {
 assert.match(sql, /u\.author_id=auth\.uid\(\)/);
 assert.match(sql, /u\.id::text=split_part\(name,'\/',2\)/);
 assert.match(source, /\.upload\(path, updateAttachment/);
});
