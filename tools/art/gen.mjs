import { readFile, writeFile, mkdir, access, appendFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const KEY = process.env.FAL_KEY;
if (!KEY) { console.error('FAL_KEY is not set'); process.exit(1); }

const [jobsPath, outDir = '.', ...only] = process.argv.slice(2);
if (!jobsPath) { console.error('usage: node tools/art/gen.mjs jobs.json outDir [name ...]'); process.exit(1); }

const BASE = 'https://queue.fal.run/';
const MODEL = 'openai/gpt-image-2.6/sunburst/';
const headers = { Authorization: `Key ${KEY}`, 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (p) => access(p).then(() => true, () => false);

async function dataUri(path) {
  const buf = await readFile(path);
  const type = path.endsWith('.jpg') || path.endsWith('.jpeg') ? 'image/jpeg' : 'image/png';
  return `data:${type};base64,${buf.toString('base64')}`;
}

async function run(job, base) {
  const out = join(outDir, `${job.name}.png`);
  if (await exists(out)) { console.log(`skip ${job.name}`); return; }
  const edit = Array.isArray(job.images) && job.images.length > 0;
  const body = {
    prompt: job.prompt,
    image_size: job.size ?? 'square_hd',
    quality: job.quality ?? 'high',
    background: job.background ?? 'opaque',
    output_format: 'png',
    num_images: 1,
  };
  if (edit) body.image_urls = await Promise.all(job.images.map((p) => dataUri(resolve(base, p))));
  const started = Date.now();
  const submit = await fetch(BASE + MODEL + (edit ? 'edit' : 'text-to-image'), { method: 'POST', headers, body: JSON.stringify(body) });
  if (!submit.ok) throw new Error(`${job.name}: submit ${submit.status} ${await submit.text()}`);
  const q = await submit.json();
  for (;;) {
    await sleep(4000);
    const st = await (await fetch(q.status_url, { headers })).json();
    if (st.status === 'COMPLETED') break;
    if (st.status !== 'IN_QUEUE' && st.status !== 'IN_PROGRESS') throw new Error(`${job.name}: ${JSON.stringify(st)}`);
    if (Date.now() - started > 15 * 60 * 1000) throw new Error(`${job.name}: timed out`);
  }
  const res = await (await fetch(q.response_url, { headers })).json();
  const url = res.images?.[0]?.url;
  if (!url) throw new Error(`${job.name}: no image in ${JSON.stringify(res).slice(0, 400)}`);
  const img = Buffer.from(await (await fetch(url)).arrayBuffer());
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, img);
  console.log(`done ${job.name} ${(img.length / 1e6).toFixed(1)} MB ${Math.round((Date.now() - started) / 1000)} s`);
  // Spend ledger beside the jobs file: one line per generated image, so the budget can be audited.
  const line = { name: job.name, endpoint: edit ? 'edit' : 'text-to-image', quality: body.quality, at: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000) };
  await appendFile(join(dirname(resolve(jobsPath)), 'ledger.jsonl'), JSON.stringify(line) + '\n');
}

const file = JSON.parse(await readFile(jobsPath, 'utf8'));
const jobs = file.jobs.filter((j) => only.length === 0 || only.includes(j.name));
const shared = file.shared ?? {};
const fill = (s) => s.replace(/\{(\w+)\}/g, (m, k) => shared[k] ?? m);
const results = await Promise.allSettled(jobs.map((j) => run({ ...j, prompt: fill(j.prompt) }, dirname(resolve(jobsPath)))));
let failed = 0;
for (const r of results) if (r.status === 'rejected') { failed++; console.error(String(r.reason).slice(0, 600)); }
process.exit(failed ? 1 : 0);
