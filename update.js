
const TARGET_URL = 'https://lotto.arclink.com.tw/Lottonocheck_m.do?type=9';
const PILIO_URL = 'https://www.pilio.idv.tw/lto539/list.asp';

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

async function main() {
  const latest = await fetchLatest539();
  const nextDate = await getNextDate();
  console.log('latest =', latest);
  console.log('nextDate =', nextDate);
  if (latest) {
    console.log(`['${latest.date}',[${latest.balls.map((b) => `'${b}'`).join(',')}]],`);
  }
}

main().catch((err) => console.error(err.message));
