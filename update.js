// update.js - Node.js 18+ (正式寫入版：四個 lotto.js 同步 + 精準防重複 + 期次同步)

const TARGET_URL = 'https://lotto.arclink.com.tw/Lottonocheck_m.do?type=9';
const GH_TOKEN = process.env.GH_TOKEN;
const DRY_RUN = false;

const TARGETS = [
  { owner: '88l88', repo: '888', path: 'lotto.js', token: GH_TOKEN },
  { owner: '88ll88', repo: '888', path: 'lotto.js', token: GH_TOKEN },
  { owner: '8lll8', repo: '888', path: 'lotto.js', token: GH_TOKEN },
  { owner: '8lll8', repo: '539', path: 'lotto.js', token: GH_TOKEN },
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getTodayTaipei() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const d = parts.find((p) => p.type === 'day').value;
  return `${y}-${m}-${d}`;
}

function nextDayYMD(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return dt.toISOString().slice(0, 10);
}

async function fetchLatest539() {
  const res = await fetch(TARGET_URL, {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      'Cache-Control': 'no-cache',
      'Pragma': 'no-cache',
    },
  });

  if (!res.ok) {
    throw new Error(`HTTP 錯誤: ${res.status}`);
  }

  const buffer = await res.arrayBuffer();
  const html = new TextDecoder('big5').decode(buffer).replace(/●/g, '');

  const rowRegex =
    /<tr[^>]*>\s*<td[^>]*>\s*(\d{6})\s*<\/td>\s*<td[^>]*>\s*(\d{4}-\d{2}-\d{2})\s*<\/td>\s*<td[^>]*>\s*(\d{1,2})\s*<\/td>\s*<td[^>]*>\s*(\d{1,2})\s*<\/td>\s*<td[^>]*>\s*(\d{1,2})\s*<\/td>\s*<td[^>]*>\s*(\d{1,2})\s*<\/td>\s*<td[^>]*>\s*(\d{1,2})\s*<\/td>/i;

  const match = html.match(rowRegex);
  if (!match) {
    throw new Error('找不到開獎資料列');
  }

  const drawNo = match[1];
  const date = match[2];
  const nums = [match[3], match[4], match[5], match[6], match[7]].map(Number);

  if (new Set(nums).size !== 5 || nums.some((n) => Number.isNaN(n) || n < 1 || n > 39)) {
    throw new Error(`號碼異常: ${nums.join(',')}`);
  }

  return {
    drawNo,
    date,
    balls: nums.map(pad2),
  };
}

async function getGitHubFile(target) {
  const token = target.token || GH_TOKEN;
  const url = `https://api.github.com/repos/${target.owner}/${target.repo}/contents/${target.path}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
    },
  });

  if (!res.ok) {
    throw new Error(`讀取失敗 (${target.owner}/${target.repo}/${target.path}): ${res.status}`);
  }

  const data = await res.json();
  return {
    sha: data.sha,
    content: Buffer.from(data.content, 'base64').toString('utf8'),
  };
}

async function updateGitHubFile(target, sha, newContent, date) {
  const token = target.token || GH_TOKEN;
  const url = `https://api.github.com/repos/${target.owner}/${target.repo}/contents/${target.path}`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: `update ${date}`,
      content: Buffer.from(newContent, 'utf8').toString('base64'),
      sha,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`寫入失敗 (${target.owner}/${target.repo}/${target.path}): ${res.status} ${errText}`);
  }
}

function buildUpdatedLotto(oldContent, record) {
  const lottoBlockMatch = oldContent.match(/var\s+lotto\s*=\s*\[([\s\S]*)/);
  if (!lottoBlockMatch) {
    throw new Error('找不到 var lotto=[');
  }

  // 只比對陣列內的開獎紀錄，避免被第 1 行的 var nextDate 誤判
  const entryRegex = new RegExp(`\\[\\s*['"]${record.date}['"]\\s*,`);
  if (entryRegex.test(lottoBlockMatch[1])) {
    return { status: 'exists', content: null };
  }

  let updated = oldContent;

  const idxMatch = updated.match(/var\s+nextIndex\s*=\s*(\d+)\s*;/);
  if (idxMatch) {
    updated = updated.replace(
      /var\s+nextIndex\s*=\s*(\d+)\s*;/,
      `var nextIndex = ${Number(idxMatch[1]) + 1};`
    );
  }

  // 若檔案有期次變數，順便 +1
  for (const varName of ['nextDraw', 'drawNo', 'period']) {
    const re = new RegExp(`(var\\s+${varName}\\s*=\\s*['"]?)(\\d+)(['"]?\\s*;)`);
    const m = updated.match(re);
    if (m) {
      const nextVal = String(Number(m[2]) + 1).padStart(m[2].length, '0');
      updated = updated.replace(re, `${m[1]}${nextVal}${m[3]}`);
    }
  }

  const nextDate = nextDayYMD(record.date);
  if (/var\s+nextDate\s*=\s*['"][^'"]+['"]\s*;/.test(updated)) {
    updated = updated.replace(
      /var\s+nextDate\s*=\s*['"][^'"]+['"]\s*;/,
      `var nextDate = '${nextDate}';`
    );
  }

  const ballsStr = record.balls.map((b) => `'${b}'`).join(',');
  const newLine = `['${record.date}',[${ballsStr}]],`;
  const m2 = updated.match(/var\s+lotto\s*=\s*\[/);
  const pos = m2.index + m2[0].length;

  updated =
    updated.slice(0, pos) +
    '\n' +
    newLine +
    updated.slice(pos).replace(/^\r?\n/, '');

  return { status: 'ready', content: updated, nextDate };
}

async function syncOneTarget(target, latest) {
  const label = `${target.owner}/${target.repo}/${target.path}`;
  const file = await getGitHubFile(target);
  const built = buildUpdatedLotto(file.content, latest);

  if (built.status === 'exists') {
    return `${label}: 已存在 ${latest.date}，略過`;
  }

  if (DRY_RUN) {
    return `${label}: [DRY_RUN] 可寫入 ${latest.date} (nextDate -> ${built.nextDate})`;
  }

  await updateGitHubFile(target, file.sha, built.content, latest.date);
  return `${label}: 已更新 ${latest.date} (期次 ${latest.drawNo})`;
}

async function main() {
  if (!GH_TOKEN) {
    throw new Error('缺少 GH_TOKEN');
  }

  const today = getTodayTaipei();
  const latest = await fetchLatest539();
  console.log(
    `模式: ${DRY_RUN ? 'DRY_RUN (只讀不寫)' : 'LIVE (會寫入)'} | 抓到: ${latest.date} (期次 ${latest.drawNo})`,
    latest.balls
  );

  if (latest.date !== today) {
    throw new Error(`來源尚未更新到今日: ${latest.date}`);
  }

  const results = await Promise.allSettled(
    TARGETS.map((t) => syncOneTarget(t, latest))
  );

  let failed = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') {
      console.log('OK:', r.value);
    } else {
      failed++;
      console.error('ERR:', r.reason?.message || r.reason);
    }
  }

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
