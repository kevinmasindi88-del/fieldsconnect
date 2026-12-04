import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
function files(dir) {
  return readdirSync(dir, {withFileTypes:true}).flatMap(entry => entry.isDirectory() ? files(join(dir,entry.name)) : /\.(tsx?|js|mjs)$/.test(entry.name) ? [join(dir,entry.name)] : []);
}
test("private app media is never opened or rendered via a signed Storage URL", () => {
  const sources = ["app","components","lib"].flatMap(files);
  const violations = sources.filter(path => /\bcreateSignedUrls?\s*\(|\bgetPublicUrl\s*\(/.test(readFileSync(path,"utf8")));
  assert.deepEqual(violations, []);
});
test("all Library entry points use the common authenticated download", () => {
  for (const file of ["components/library/LibraryWorkflow.tsx","components/profile/PublicProfileView.tsx","components/moderation/ModerationReview.tsx"]) {
    assert.match(readFileSync(file,"utf8"), /await downloadLibraryFile\(/);
  }
});
