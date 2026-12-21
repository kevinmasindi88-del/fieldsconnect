import { pathToFileURL } from "node:url";

export const config = Object.freeze({
  origin: "https://fieldsconnect.app",
  manifestPath: "/manifest.webmanifest",
  packageName: "app.fieldsconnect.mobile", // provisional until reserved in Play Console
});

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sameOriginUrl(value, base, origin) {
  assert(typeof value === "string" && value.length > 0, "Missing URL");
  const url = new URL(value, base);
  assert(url.origin === origin && url.protocol === "https:" && !url.username && !url.password,
    "URL must use the selected HTTPS origin");
  return url;
}

export function assetLinks(packageName, fingerprints) {
  assert(typeof packageName === "string" &&
    /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(packageName),
    "Provide a valid Android package name");
  assert(Array.isArray(fingerprints) && fingerprints.length > 0,
    "Provide the actual SHA-256 app signing certificate fingerprint");
  const values = fingerprints.map(value => {
    assert(typeof value === "string" && /^(?:[0-9a-f]{2}:){31}[0-9a-f]{2}$/i.test(value),
      "Expected a 32-byte colon-separated SHA-256 fingerprint");
    assert(!/^(?:00:){31}00$/.test(value), "Placeholder fingerprints are not permitted");
    return value.toUpperCase();
  });
  return [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: packageName,
      sha256_cert_fingerprints: [...new Set(values)] },
  }];
}

async function get(fetchImpl, url, expectedType) {
  const response = await fetchImpl(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { accept: expectedType },
  });
  assert(response.ok, `${url.pathname}: HTTP ${response.status}`);
  const contentType = response.headers.get("content-type") ?? "";
  assert(contentType.toLowerCase().includes(expectedType.toLowerCase()) ||
    (expectedType === "application/json" && contentType.includes("application/manifest+json")) ||
    (expectedType === "javascript" && /(?:application|text)\/javascript/.test(contentType)),
    `${url.pathname}: unexpected content type ${contentType}`);
  return response;
}

function pngSize(bytes) {
  const data = Buffer.from(bytes);
  assert(data.length >= 24 && data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) &&
    data.toString("ascii", 12, 16) === "IHDR", "Icon is not a PNG with an IHDR");
  return [data.readUInt32BE(16), data.readUInt32BE(20)];
}

export async function preflight(fetchImpl = fetch) {
  const origin = config.origin;
  const manifestUrl = new URL(config.manifestPath, origin);
  const manifest = await (await get(fetchImpl, manifestUrl, "application/json")).json();
  assert(manifest.name === "FieldsConnect", "Unexpected manifest name");
  assert(["standalone", "fullscreen"].includes(manifest.display), "Standalone display required");
  const start = sameOriginUrl(manifest.start_url, manifestUrl, origin);
  const scope = sameOriginUrl(manifest.scope ?? "/", manifestUrl, origin);
  assert(start.pathname.startsWith(scope.pathname), "Start URL must remain in app scope");
  assert(Array.isArray(manifest.icons), "Manifest icons are missing");
  const dimensions = [];
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(i => i.type === "image/png" &&
      typeof i.sizes === "string" && i.sizes.split(/\s+/).includes(`${size}x${size}`));
    assert(icon, `Missing ${size}×${size} PNG icon`);
    const url = sameOriginUrl(icon.src, manifestUrl, origin);
    const [width, height] = pngSize(await (await get(fetchImpl, url, "image/png")).arrayBuffer());
    assert(width === size && height === size, `Icon ${url.pathname} has incorrect dimensions`);
    dimensions.push(`${width}x${height}`);
  }
  await get(fetchImpl, new URL("/sw.js", origin), "javascript");
  await get(fetchImpl, new URL("/privacy-policy", origin), "text/html");
  return { manifest: manifestUrl.href, startUrl: start.href, icons: dimensions,
    serviceWorker: "reachable", privacyPolicy: "reachable",
    note: "Public resource checks only; signing, install, security, and store compliance remain separate gates." };
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "preflight" && args.length === 0) {
    console.log(JSON.stringify(await preflight(), null, 2));
  } else if (command === "assetlinks" && args.length >= 2) {
    console.log(JSON.stringify(assetLinks(args[0], args.slice(1)), null, 2));
  } else {
    throw new Error("Usage: node prepare.mjs preflight | assetlinks <confirmed-package> <SHA256> [SHA256...]");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
