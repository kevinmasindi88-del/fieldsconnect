import test from "node:test";
import assert from "node:assert/strict";
import { assetLinks, preflight, config } from "./prepare.mjs";

const fingerprint = Array(32).fill("aB").join(":");
test("generates validated Digital Asset Links and deduplicates certificates", () => {
  const links = assetLinks(config.packageName, [fingerprint, fingerprint.toUpperCase()]);
  assert.deepEqual(links, [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: config.packageName,
      sha256_cert_fingerprints: [fingerprint.toUpperCase()] },
  }]);
});
test("rejects missing, malformed and zero signing fingerprints and invalid packages", () => {
  for (const input of [[], ["not-a-certificate"], [Array(32).fill("00").join(":")]]) {
    assert.throws(() => assetLinks(config.packageName, input));
  }
  assert.throws(() => assetLinks("not a package", [fingerprint]));
});
function mockFetch({badIcon=false, offOrigin=false, badManifest=false, redirect=false}={}) {
  return async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.equal(url.origin, config.origin);
    if (redirect) throw new Error("unexpected redirect");
    if (url.pathname === config.manifestPath) {
      return Response.json({
        name: badManifest ? "Wrong app" : "FieldsConnect",
        display: "standalone", start_url: "/",
        icons: [192,512].map(size=>({src:offOrigin ? "https://example.org/icon.png" : `/icons/${size}.png`,sizes:`${size}x${size}`,type:"image/png"}))
      }, {headers:{"content-type":"application/manifest+json"}});
    }
    if (url.pathname.startsWith("/icons/")) {
      const size = Number(url.pathname.match(/(\d+)\.png$/)[1]);
      const bytes = Buffer.alloc(24);
      Buffer.from([137,80,78,71,13,10,26,10]).copy(bytes);
      bytes.write("IHDR",12); bytes.writeUInt32BE(badIcon ? 1 : size,16); bytes.writeUInt32BE(size,20);
      return new Response(bytes,{headers:{"content-type":"image/png"}});
    }
    return new Response("test",{headers:{"content-type":url.pathname==="/sw.js" ? "text/javascript" : "text/html"}});
  };
}
test("checks required public manifest, icon sizes, service worker and privacy resource", async () => {
  const result = await preflight(mockFetch());
  assert.deepEqual(result.icons, ["192x192","512x512"]);
  assert.equal(result.startUrl, config.origin + "/");
});
test("fails closed on incorrect image dimensions", async () => {
  await assert.rejects(preflight(mockFetch({badIcon:true})), /incorrect dimensions/);
});
test("rejects external icon URLs and wrong app manifest", async () => {
  await assert.rejects(preflight(mockFetch({offOrigin:true})), /selected HTTPS origin/);
  await assert.rejects(preflight(mockFetch({badManifest:true})), /Unexpected manifest name/);
});
test("does not follow redirected resources", async () => {
  await assert.rejects(preflight(mockFetch({redirect:true})), /unexpected redirect/);
});
