// Walter Salgados — servidor de numeração diária de comandas
function dayInSaoPaulo(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
});
export async function onRequestPost({ request, env }) {
  if (!env.WALTER_ORDERS) return json({ error: 'O serviço de numeração está indisponível.' }, 503);
  if (!(request.headers.get('content-type') || '').includes('application/json')) return json({ error: 'Formato inválido.' }, 415);
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'Origem inválida.' }, 403);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 16000) return json({ error: 'Comanda acima do tamanho permitido.' }, 413);
    body = JSON.parse(raw);
  } catch (_) { return json({ error: 'Dados inválidos.' }, 400); }
  const requestId = String(body?.requestId || '');
  if (!/^[a-zA-Z0-9-]{8,100}$/.test(requestId) || !Array.isArray(body?.items) || !body.items.length || body.items.length > 30) {
    return json({ error: 'Comanda inválida.' }, 400);
  }
  const day = dayInSaoPaulo();
  const db = env.WALTER_ORDERS;
  try {
    const existing = await db.prepare('SELECT day, number FROM order_requests WHERE request_id = ?').bind(requestId).first();
    if (existing) return json({ day: existing.day, number: String(existing.number).padStart(4, '0') });
    const result = await db.batch([
      db.prepare('INSERT OR IGNORE INTO order_sequences (day, last_number) VALUES (?, 0)').bind(day),
      db.prepare('UPDATE order_sequences SET last_number = last_number + 1 WHERE day = ? RETURNING last_number').bind(day),
      db.prepare('INSERT INTO order_requests (request_id, day, number, created_at) VALUES (?, ?, (SELECT last_number FROM order_sequences WHERE day = ?), ?)').bind(requestId, day, day, new Date().toISOString())
    ]);
    const seq = Number(result?.[1]?.results?.[0]?.last_number);
    if (!Number.isInteger(seq) || seq < 1) throw new Error('Invalid sequence');
    return json({ day, number: String(seq).padStart(4, '0') });
  } catch (e) {
    const existing = await db.prepare('SELECT day, number FROM order_requests WHERE request_id = ?').bind(requestId).first();
    if (existing) return json({ day: existing.day, number: String(existing.number).padStart(4, '0') });
    return json({ error: 'Não foi possível gerar o número da comanda. Tente novamente.' }, 503);
  }
}
export function onRequestGet() { return json({ error: 'Método não permitido.' }, 405); }
