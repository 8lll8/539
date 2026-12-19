// update.js - Node.js 18+ (四個 lotto.js 同步 + 抓 pilio Tday 更新 nextDate)

const TARGET_URL = 'https://lotto.arclink.com.tw/Lottonocheck_m.do?type=9';
const PILIO_URL = 'https://www.pilio.idv.tw/lto539/list.asp';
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

async function fetchWithRetry(url, options = {}, retries = 3, delayMs = 1500) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        ...options,
        headers: {
          'User-Agent': 'Mozilla/5.0',
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache',
          ...(options.headers || {}),
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (i < retries - 1) {
        await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
      }
    }
  }
  throw lastErr;
}

async function getNextDate() {
  const res = await fetchWithRetry(PILIO_URL);
  const pilioText = await res.text();
  const m = pilioText.match(/Tday\s*=\s*new\s+Date\(["'](\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

async function fetchLatest539() {
  const res = await fetchWithRetry(TARGET_URL);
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

async function getGitHubFile(target) {
  const token = target.token || GH_TOKEN;
  const url = `https://api.github.com/repos/${target.owner}/${target.repo}/contents/${target.path}`;
  const res = await fetchWithRetry(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
    },
  });

  const data = await res.json();
  return {
    sha: data.sha,
    content: Buffer.from(data.content, 'base64').toString('utf8'),
  };
}

async function updateGitHubFile(target, sha, newContent, date) {
  const token = target.token || GH_TOKEN;
  const url = `https://api.github.com/repos/${target.owner}/${target.repo}/contents/${target.path}`;
  const res = await fetchWithRetry(url, {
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

  return res.json();
}

function buildUpdatedLotto(oldContent, record, nextDate) {
  const lottoBlockMatch = oldContent.match(/var\s+lotto\s*=\s*\[([\s\S]*)/);
  if (!lottoBlockMatch) {
    throw new Error('找不到 var lotto=[');
  }

  const entryRegex = new RegExp(`\\[\\s*['"]${record.date}['"]\\s*,`);
  if (entryRegex.test(lottoBlockMatch[1])) {
    return { status: 'exists', content: null };
  }

  let updated = oldContent;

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

async function syncOneTarget(target, latest, nextDate) {
  const label = `${target.owner}/${target.repo}/${target.path}`;
  const file = await getGitHubFile(target);
  const built = buildUpdatedLotto(file.content, latest, nextDate);

  if (built.status === 'exists') {
    return `${label}: 已存在 ${latest.date}，略過`;
  }

  if (DRY_RUN) {
    return `${label}: [DRY_RUN] 可寫入 ${latest.date} (nextDate -> ${built.nextDate})`;
  }

  await updateGitHubFile(target, file.sha, built.content, latest.date);
  return `${label}: 已更新 ${latest.date} (nextDate -> ${built.nextDate})`;
}

async function main() {
  if (!GH_TOKEN) {
    throw new Error('缺少 GH_TOKEN');
  }

  const today = getTodayTaipei();
  const latest = await fetchLatest539();
  const nextDate = await getNextDate();

  console.log('nextDate =', JSON.stringify(nextDate));
  if (!nextDate) {
    throw new Error('抓不到 pilio Tday，先停止寫入避免蓋壞 nextDate');
  }

  console.log(
    `模式: ${DRY_RUN ? 'DRY_RUN (只讀不寫)' : 'LIVE (會寫入)'} | 抓到: ${latest.date}`,
    latest.balls,
    `| nextDate: ${nextDate}`
  );

  if (latest.date !== today) {
    throw new Error(`來源尚未更新到今日: ${latest.date}`);
  }

  const results = await Promise.allSettled(
    TARGETS.map((t) => syncOneTarget(t, latest, nextDate))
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
