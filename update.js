// update.js - Node.js 18+

const TARGET_URL = 'https://lotto.arclink.com.tw/Lottonocheck_m.do?type=9';
const GH_TOKEN = process.env.GH_TOKEN;

const MIRRORS = [
  { owner: '88l88', repo: '888', path: 'ddd.js', token: process.env.GH_TOKEN_88L88 },
  { owner: '88ll88', repo: '888', path: 'ddd.js', token: process.env.GH_TOKEN_88LL88 },
  { owner: '8lll8', repo: '888', path: 'ddd.js', token: process.env.GH_TOKEN_8LLL8 },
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

  const date = match[2];
  const nums = [match[3], match[4], match[5], match[6], match[7]].map(Number);

  if (new Set(nums).size !== 5 || nums.some((n) => Number.isNaN(n) || n < 1 || n > 39)) {
    throw new Error(`號碼異常: ${nums.join(',')}`);
  }

  return {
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
    throw new Error(`讀取失敗 (${target.owner}/${target.repo}): ${res.status}`);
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
    throw new Error(`寫入失敗 (${target.owner}/${target.repo}): ${res.status} ${errText}`);
  }
}

function prependToDdd(oldContent, record) {
  if (oldContent.includes(`'${record.date}'`)) {
    return null;
  }

  const ballsStr = record.balls.map((b) => `'${b}'`).join(',');
  const newLine = `['${record.date}',[${ballsStr}]],`;

  const match = oldContent.match(/var\s+ddd\s*=\s*\[/);
  if (!match) {
    throw new Error('找不到 var ddd=[');
  }

  const nextDate = nextDayYMD(record.date);
  let updated = oldContent;
  if (/var\s+nextDate\s*=\s*['"][^'"]+['"]\s*;/.test(updated)) {
    updated = updated.replace(
      /var\s+nextDate\s*=\s*['"][^'"]+['"]\s*;/,
      `var nextDate = '${nextDate}';`
    );
  }

  const insertPos = match.index + match[0].length;
  return (
    updated.slice(0, insertPos) +
    '\n' +
    newLine +
    updated.slice(insertPos).replace(/^\r?\n/, '')
  );
}

async function syncOneMirror(target, latest, today) {
  const file = await getGitHubFile(target);
  const nextDateMatch = file.content.match(/var\s+nextDate\s*=\s*['"]([^'"]+)['"]\s*;/);

  if (nextDateMatch && nextDateMatch[1] !== today) {
    return `${target.owner}/${target.repo}/${target.path}: 略過 (nextDate=${nextDateMatch[1]})`;
  }

  const updated = prependToDdd(file.content, latest);
  if (!updated) {
    return `${target.owner}/${target.repo}/${target.path}: 已存在 ${latest.date}，略過`;
  }

  await updateGitHubFile(target, file.sha, updated, latest.date);
  return `${target.owner}/${target.repo}/${target.path}: 已更新 ${latest.date}`;
}

async function main() {
  if (!GH_TOKEN && !MIRRORS.some((m) => m.token)) {
    throw new Error('缺少 GH_TOKEN');
  }

  const today = getTodayTaipei();

  // 先用最後一個鏡像（8lll8/888/ddd.js）做日期守門
  const primaryFile = await getGitHubFile(MIRRORS[MIRRORS.length - 1]);
  const primaryNextDate = primaryFile.content.match(/var\s+nextDate\s*=\s*['"]([^'"]+)['"]\s*;/);
  if (primaryNextDate && primaryNextDate[1] !== today) {
    console.log(`Today (${today}) !== nextDate (${primaryNextDate[1]}) 離開。`);
    return;
  }

  const latest = await fetchLatest539();
  console.log('抓到:', latest.date, latest.balls);

  if (latest.date !== today) {
    throw new Error(`來源尚未更新到今日: ${latest.date}`);
  }

  const results = await Promise.allSettled(
    MIRRORS.map((m) => syncOneMirror(m, latest, today))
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
