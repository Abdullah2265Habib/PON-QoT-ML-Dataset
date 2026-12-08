// Turns Parcel + html-inline output (bundle.html) into artifact.html for publishing:
// moves <title> and the viewport-fit meta to the top (only the first 8 KB is scanned
// for a title) and drops the document wrapper, which the publisher adds itself.
import { readFileSync, writeFileSync } from "node:fs"

let html = readFileSync("bundle.html", "utf8")
const title = html.match(/<title>[^<]*<\/title>/)?.[0] ?? "<title>PON ML-DBA Simulator</title>"
html = html
  .replace(/<title>[^<]*<\/title>/, "")
  .replace(/<meta[^>]*claude:viewport-fit-sides[^>]*>/, "")
  .replace(/<meta[^>]*(charset|name=["']?viewport)[^>]*>/g, "")
  .replace(/<!doctype html>/i, "")
  .replace(/<\/?(html|head|body)\b[^>]*>/g, "")
const head = `${title}\n<meta name="claude:viewport-fit-sides" content="cover">\n`
writeFileSync("artifact.html", head + html.trim() + "\n")
console.log("artifact.html", (head.length + html.length) / 1024 | 0, "KB")
