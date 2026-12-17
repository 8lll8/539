// update.js - Node.js 18+

const TARGET_URL = 'https://lotto.arclink.com.tw/Lottonocheck_m.do?type=9';
const GH_TOKEN = process.env.GH_TOKEN;

const TARGET = {
  owner: '8lll8',
  repo: '539',
  path: 'ddd.js',
};

function pad2(n) {
  return String(n).padStart(2, '0');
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
  const html = new TextDecoder('big5').decode(buffer);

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

async function getGitHubFile() {
  const url = `https://api.github.com/repos/${TARGET.owner}/${TARGET.repo}/contents/${TARGET.path}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
    },
  });

  if (!res.ok) {
    throw new Error(`讀取失敗: ${res.status}`);
  }

  const data = await res.json();
  return {
    sha: data.sha,
    content: Buffer.from(data.content, 'base64').toString('utf8'),
  };
}

async function updateGitHubFile(sha, newContent, date) {
  const url = `https://api.github.com/repos/${TARGET.owner}/${TARGET.repo}/contents/${TARGET.path}`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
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
    throw new Error(`寫入失敗: ${res.status} ${errText}`);
  }
}

function prependToDdd(oldContent, record) {
  if (oldContent.includes(record.date)) {
    return null;
  }

  const ballsStr = record.balls.map((b) => `'${b}'`).join(',');
  const newLine = `['${record.date}',[${ballsStr}]],\n`;

  const match = oldContent.match(/var\s+ddd\s*=\s*\[/);
  if (!match) {
    throw new Error('找不到 var ddd=[');
  }

  const insertPos = match.index + match[0].length;
  return (
    oldContent.slice(0, insertPos) +
    '\n' +
    newLine +
    oldContent.slice(insertPos).replace(/^\r?\n/, '')
  );
}

async function main() {
  if (!GH_TOKEN) {
    throw new Error('缺少 GH_TOKEN');
  }

  const latest = await fetchLatest539();
  console.log('抓到:', latest.date, latest.balls);

  const file = await getGitHubFile();
  const updated = prependToDdd(file.content, latest);

  if (!updated) {
    console.log('已存在，略過:', latest.date);
    return;
  }

  await updateGitHubFile(file.sha, updated, latest.date);
  console.log('已更新 8lll8/539/ddd.js');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
