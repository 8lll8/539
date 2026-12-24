// 目前更新8lll8/539/lotto
// Nday = 下期開獎日期; PILIO_URL = 'https://www.pilio.idv.tw/lto539/list.asp';
// balls = 落球×5; TARGET_URL = 'https://lotto.arclink.com.tw/Lottonocheck_m.do?type=9';
// 同步更新：
// 88l88/888/lotto
// 88ll88/888/lotto
// 8lll8/888/lotto

const TARGET_URL = 'https://lotto.arclink.com.tw/Lottonocheck_m.do?type=9';
const PILIO_URL = 'https://www.pilio.idv.tw/lto539/list.asp';
const GH_TOKEN = process.env.GH_TOKEN;

const TARGETS = [
  { owner: '88l88', repo: '888', path: 'lotto.js', hasNday: false },
  { owner: '88ll88', repo: '888', path: 'lotto.js', hasNday: false },
  { owner: '8lll8', repo: '888', path: 'lotto.js', hasNday: false },
  { owner: '8lll8', repo: '539', path: 'lotto.js', hasNday: true },
];

function getTodayTaipei() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
}

async function getNday() {
  const res = await fetch(PILIO_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const text = await res.text();
  const m = text.match(/Tday\s*=\s*new\s+Date\(["'](\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

async function fetchLatest539() {
  const res = await fetch(TARGET_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const html = new TextDecoder('big5').decode(await res.arrayBuffer());
  const m = html.match(/<td[^>]*>\s*\d{6}\s*<\/td>\s*<td[^>]*>\s*(\d{4}-\d{2}-\d{2})\s*<\/td>\s*<td[^>]*>\s*(\d{1,2})\s*<\/td>\s*<td[^>]*>\s*(\d{1,2})\s*<\/td>\s*<td[^>]*>\s*(\d{1,2})\s*<\/td>\s*<td[^>]*>\s*(\d{1,2})\s*<\/td>\s*<td[^>]*>\s*(\d{1,2})\s*<\/td>/i);
  if (!m) return null;
  const balls = [m[2], m[3], m[4], m[5], m[6]].map((n) => String(n).padStart(2, '0'));
  return { date: m[1], balls };
}

function updateContent(oldContent, latest, nday, hasNday) {
  let updated = oldContent;
  let changed = false;

  const hasLatest = latest && new RegExp(`\\[\\s*['"]${latest.date}['"]\\s*,`).test(updated);
  if (latest && !hasLatest) {
    const m = updated.match(/var\s+lotto\s*=\s*\[/);
    if (!m) throw new Error('找不到 var lotto = [');
    const newRow = `['${latest.date}',[${latest.balls.map((b) => `'${b}'`).join(',')}]],`;
    const pos = m.index + m[0].length;
    updated = updated.slice(0, pos) + '\n' + newRow + '\n' + updated.slice(pos).replace(/^\r?\n/, '');
    changed = true;
  }

  if (hasNday && nday) {
    const ndayRe = /(var\s+Nday\s*=\s*)['"][^'"]*['"]/;
    if (ndayRe.test(updated)) {
      const next = updated.replace(ndayRe, `$1'${nday}'`);
      if (next !== updated) {
        updated = next;
        changed = true;
      }
    }
  }

  return changed ? updated : null;
}

async function syncTarget(target, latest, nday) {
  const url = `https://api.github.com/repos/${target.owner}/${target.repo}/contents/${target.path}`;
  const getRes = await fetch(url, {
    headers: { Authorization: `Bearer ${GH_TOKEN}`, Accept: 'application/vnd.github+json' },
  });
  const data = await getRes.json();
  if (!getRes.ok || !data.content) {
    throw new Error(`${target.owner}/${target.repo} 讀取失敗 (HTTP ${getRes.status}): ${data.message || '無 content'}`);
  }
  const oldContent = Buffer.from(data.content, 'base64').toString('utf8');
  const newContent = updateContent(oldContent, latest, nday, target.hasNday);
  if (!newContent) return `${target.owner}/${target.repo}: 無需更新，跳過`;
  const putRes = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: `update ${latest ? latest.date : nday}`,
      content: Buffer.from(newContent, 'utf8').toString('base64'),
      sha: data.sha,
    }),
  });
  if (!putRes.ok) {
    const errBody = await putRes.json().catch(() => ({}));
    throw new Error(`${target.owner}/${target.repo} 寫入失敗 (HTTP ${putRes.status}): ${errBody.message || ''}`);
  }
  return `${target.owner}/${target.repo}: 已更新`;
}
async function main() {
  if (!GH_TOKEN) throw new Error('缺少 GH_TOKEN');
  const today = getTodayTaipei();
  const fetched = await fetchLatest539();
  const latest = fetched && fetched.date === today ? fetched : null;
  const nday = await getNday();

  console.log(`today=${today}, latest=${latest ? latest.date : '尚未開出'}, nday=${nday || '(空值)'}`);
  if (!latest && !nday) return;

  const results = await Promise.all(TARGETS.map((t) => syncTarget(t, latest, nday)));
  console.log(results.join('\n'));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
