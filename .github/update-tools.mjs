// Profil README'lerindeki "Araçlar" tablosunu GitHub'daki herkese açık repolardan üretir.
// Sıra ve özel adlar .github/tools.json'dan gelir; listede olmayan yeni repolar sona eklenir.
// Kullanım: GITHUB_TOKEN=... node .github/update-tools.mjs [--dry]
import { readFile, writeFile } from "node:fs/promises"

const OWNER = "balyiyen"
const START = "<!-- TOOLS:START -->"
const END = "<!-- TOOLS:END -->"
const dry = process.argv.includes("--dry")

const config = JSON.parse(await readFile(new URL("./tools.json", import.meta.url), "utf8"))
const exclude = new Set([...(config.exclude ?? []), OWNER.toLowerCase()])
const known = new Map((config.repos ?? []).map((r) => [r.repo.toLowerCase(), r]))

async function publicRepos() {
  const token = process.env.GITHUB_TOKEN
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "profile-tools-updater" }
  if (token) headers.Authorization = `Bearer ${token}`
  const all = []
  for (let page = 1; ; page++) {
    const res = await fetch(`https://api.github.com/users/${OWNER}/repos?per_page=100&page=${page}&sort=created&direction=asc`, { headers })
    if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`)
    const batch = await res.json()
    all.push(...batch)
    if (batch.length < 100) break
  }
  return all
    .filter((r) => !r.private && !r.fork && !r.archived && !r.disabled)
    .filter((r) => !exclude.has(r.name.toLowerCase()))
}

const repos = await publicRepos()
const byName = new Map(repos.map((r) => [r.name.toLowerCase(), r]))
const ordered = []
const seen = new Set()

for (const entry of config.repos ?? []) {
  const repo = byName.get(entry.repo.toLowerCase())
  if (!repo) continue
  ordered.push({ repo, entry })
  seen.add(repo.name.toLowerCase())
}
for (const repo of repos) {
  if (seen.has(repo.name.toLowerCase())) continue
  ordered.push({ repo, entry: null })
}

function cell(text) {
  return String(text ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim() || "—"
}

function table(lang) {
  const rows = ordered.map(({ repo, entry }) => {
    const custom = entry?.[lang]
    const name = custom?.name || repo.name
    const desc = custom?.desc || repo.description || ""
    return `| **[${cell(name)}](${repo.html_url})** | ${cell(desc)} |`
  })
  return [`${START}`, `| | |`, `|---|---|`, ...rows, `${END}`].join("\n")
}

let changed = 0
for (const [file, lang] of [
  ["README.md", "tr"],
  ["README.en.md", "en"],
]) {
  const path = new URL(`../${file}`, import.meta.url)
  const src = await readFile(path, "utf8")
  const from = src.indexOf(START)
  const to = src.indexOf(END)
  if (from === -1 || to === -1) {
    console.error(`${file}: ${START}/${END} işaretçileri bulunamadı — atlandı.`)
    continue
  }
  const out = src.slice(0, from) + table(lang) + src.slice(to + END.length)
  if (out === src) {
    console.log(`${file}: değişiklik yok`)
    continue
  }
  changed++
  if (dry) {
    console.log(`${file}: güncellenecek (--dry)`)
    continue
  }
  await writeFile(path, out, "utf8")
  console.log(`${file}: güncellendi`)
}

console.log(`Tabloda ${ordered.length} repo var.`)
if (!dry && changed === 0) process.exitCode = 0
