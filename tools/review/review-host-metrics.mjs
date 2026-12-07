// Diagnóstico de concurrencia de «Hoy» (2026-12-07): lectura ÚNICA (GET) del endpoint de métricas del proyecto de REVISIÓN
// (memoria, swap, presión PSI, CPU). Nunca producción. No imprime claves (with-review-keys filtra además la salida).
// Contadores acumulados desde el arranque de la instancia: dos lecturas separadas dan la tasa del intervalo.
//   node tools/review/with-review-keys.mjs --with-secret tools/review/review-host-metrics.mjs values
const REF = 'tmavvpogmyhecocmhrtz';
const mode = process.argv[2] ?? 'families';
const url = `https://${REF}.supabase.co/customer/v1/privileged/metrics`;
const candidates = [['secret', process.env.GENESIS_REVIEW_SECRET_KEY], ['admin', process.env.GENESIS_REVIEW_ADMIN_KEY]].filter(([, k]) => k);
let text = null;
for (const [name, key] of candidates) {
  const r = await fetch(url, { headers: { Authorization: `Basic ${Buffer.from(`service_role:${key}`).toString('base64')}` } });
  console.log(`auth ${name}: HTTP ${r.status}`);
  if (r.ok) { text = await r.text(); break; }
}
if (!text) process.exit(1);
const lines = text.split('\n');
if (mode === 'families') {
  const fams = new Set(lines.filter((l) => l.startsWith('# TYPE')).map((l) => l.split(' ').slice(2, 4).join(' ')));
  console.log([...fams].filter((f) => /^(node_(memory_(MemTotal|MemAvailable|Swap|Cached|Committed)|vmstat|pressure|cpu_seconds|load|boot_time|time_seconds|procs|disk_(io_time|read|writ))|pg_|supabase|db_|realtime|physical|process_)/.test(f)).join('\n'));
} else {
  const want = /^(node_memory_(MemTotal|MemAvailable|MemFree|SwapTotal|SwapFree|Cached|Committed_AS)_bytes|node_vmstat_(pswpin|pswpout|pgmajfault)|node_pressure_[a-z_]+|node_cpu_seconds_total|node_load(1|5|15)|node_boot_time_seconds|node_time_seconds|node_procs_(running|blocked))\b/;
  const cpu = {};
  for (const l of lines) {
    if (!want.test(l)) continue;
    const m = l.match(/^node_cpu_seconds_total\{.*mode="([a-z]+)".*\}\s+([0-9.e+]+)/);
    if (m) { cpu[m[1]] = (cpu[m[1]] ?? 0) + Number(m[2]); continue; }
    console.log(l.replace(/\{[^}]*service_type[^}]*\}/, ''));
  }
  console.log('node_cpu_seconds_total by mode (sum over CPUs):', JSON.stringify(Object.fromEntries(Object.entries(cpu).map(([k, v]) => [k, Math.round(v)]))));
  console.log('cpus:', new Set(lines.filter((l) => l.startsWith('node_cpu_seconds_total{')).map((l) => l.match(/cpu="(\d+)"/)?.[1])).size);
}
