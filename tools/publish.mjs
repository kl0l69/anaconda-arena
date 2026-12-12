/* Publish the local build to GitHub through the Git Data API.
   Author identity is fixed to the project's noreply address so no personal
   identity appears on the commit. */
import fs from 'node:fs';
import path from 'node:path';

const TOKEN = fs.readFileSync('/home/sandbox/.vault/github-personal-access-token-235203/password', 'utf8').trim();
const OWNER = 'kl0l69';
const REPO = 'anaconda-arena';
const ROOT = path.resolve(process.argv[2] || process.cwd());
const MESSAGE = process.argv[3] || 'Anaconda Arena: 3D arena shooter with WebRTC rooms, offline bots and PWA support';
const AUTHOR = { name: 'kl0l69', email: '170989022+kl0l69@users.noreply.github.com' };

const API = 'https://api.github.com';
const headers = {
  Authorization: `Bearer ${TOKEN}`,
  Accept: 'application/vnd.github+json',
  'Content-Type': 'application/json',
  'User-Agent': 'anaconda-arena-publisher'
};

async function call(method, url, body) {
  const res = await fetch(API + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { json = { raw: text }; }
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${text.slice(0, 300)}`);
  return json;
}

function walk(dir, base = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, rel));
    else out.push({ rel, full });
  }
  return out;
}

const files = walk(ROOT);
console.log('files:', files.length);

// current HEAD of main, if the repo already has one
let parentSha = null;
try {
  const ref = await call('GET', `/repos/${OWNER}/${REPO}/git/ref/heads/main`);
  parentSha = ref.object.sha;
  console.log('existing head:', parentSha);
} catch (e) {
  console.log('no main branch yet');
}

const tree = [];
for (const f of files) {
  const buf = fs.readFileSync(f.full);
  const isBinary = /\.(png|jpg|jpeg|gif|webp|ico|woff2?)$/i.test(f.rel);
  const blob = await call('POST', `/repos/${OWNER}/${REPO}/git/blobs`, {
    content: isBinary ? buf.toString('base64') : buf.toString('utf8'),
    encoding: isBinary ? 'base64' : 'utf-8'
  });
  tree.push({ path: f.rel, mode: '100644', type: 'blob', sha: blob.sha });
  process.stdout.write('.');
}
console.log('\nblobs done');

const newTree = await call('POST', `/repos/${OWNER}/${REPO}/git/trees`, { tree });
const commit = await call('POST', `/repos/${OWNER}/${REPO}/git/commits`, {
  message: MESSAGE,
  tree: newTree.sha,
  parents: parentSha ? [parentSha] : [],
  author: AUTHOR,
  committer: AUTHOR
});
console.log('commit', commit.sha, commit.author.name, commit.author.email);

if (parentSha) {
  await call('PATCH', `/repos/${OWNER}/${REPO}/git/refs/heads/main`, { sha: commit.sha, force: true });
} else {
  await call('POST', `/repos/${OWNER}/${REPO}/git/refs`, { ref: 'refs/heads/main', sha: commit.sha });
}
console.log('ref updated');
console.log(JSON.stringify({ commit: commit.sha, url: commit.html_url, tree: newTree.sha }));
