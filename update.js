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

async function getNextDate() {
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

function updateContent(oldContent, latest, nextDate, hasNday) {
  if (new RegExp(`\\[\\s*['"]${latest.date}['"]\\s*,`).test(oldContent)) {
    return null;
  }
  const m = oldContent.match(/var\s+lotto\s*=\s*\[/);
  if (!m) throw new Error('找不到 var lotto = [');
  const newRow = `['${latest.date}',[${latest.balls.map((b) => `'${b}'`).join(',')}]],`;
  const pos = m.index + m[0].length;
  let updated = oldContent.slice(0, pos) + '\n' + newRow + oldContent.slice(pos).replace(/^\r?\n/, '');
  if (hasNday && nextDate && /var\s+Nday\s*=\s*['"][^'"]*['"]/.test(updated)) {
    updated = updated.replace(/(var\s+Nday\s*=\s*)['"][^'"]*['"]/, `$1'${nextDate}'`);
  }
  return updated;
}

async function syncTarget(target, latest, nday) {
  const url = `https://api.github.com/repos/${target.owner}/${target.repo}/contents/${target.path}`;
  const getRes = await fetch(url, {
    headers: { Authorization: `Bearer ${GH_TOKEN}`, Accept: 'application/vnd.github+json' },
  });
  const data = await getRes.json();
  const oldContent = Buffer.from(data.content, 'base64').toString('utf8');
  const newContent = updateContent(oldContent, latest, nday, target.hasNday);
  if (!newContent) return `${target.owner}/${target.repo}: 已有 ${latest.date}，跳過`;
  await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: `update ${latest.date}`,
      content: Buffer.from(newContent, 'utf8').toString('base64'),
      sha: data.sha,
    }),
  });
  return `${target.owner}/${target.repo}: 已更新 ${latest.date}`;
}

async function main() {
  if (!GH_TOKEN) throw new Error('缺少 GH_TOKEN');
  const today = getTodayTaipei();
  const latest = await fetchLatest539();

  if (!latest || latest.date !== today) {
    console.log(`還沒開出 ${today}，等下次排程繼續找`);
    return;
  }

  const nday = await getNextDate();
  const results = await Promise.all(TARGETS.map((t) => syncTarget(t, latest, nday)));
  console.log(results.join('\n'));
}

async function main() {
  if (!GH_TOKEN) throw new Error('缺少 GH_TOKEN');
  const today = getTodayTaipei();
  const latest = await fetchLatest539();

  if (!latest || latest.date !== today) {
    console.log(`還沒開出 ${today}，等下次排程繼續找`);
    return;
  }

  const nextDate = await getNextDate();
  const results = await Promise.all(TARGETS.map((t) => syncTarget(t, latest, nextDate)));
  console.log(results.join('\n'));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
