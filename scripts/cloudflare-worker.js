/**
 * Cloudflare Worker за защитено изпращане на поръчки към Discord
 *
 * Инструкции за пускане (безплатно в Cloudflare Workers):
 * 1. Влезте в https://dash.cloudflare.com -> Workers & Pages -> Create -> Create Worker.
 * 2. Поставете този код и натиснете Deploy.
 * 3. В Settings -> Variables and Secrets добавете Secret:
 *    - Name: DISCORD_WEBHOOK_URL
 *    - Value: вашият Discord Webhook URL
 * 4. Копирайте адреса на Worker-а (напр. https://onlineshop-orders.yourname.workers.dev)
 *    и го сложете в SHOP_CONFIG.orderWebhookEndpoint в js/app.js, след което изтрийте discordWebhookUrl.
 */

const ALLOWED_ORIGINS = [
  'https://bgkn0x1.github.io',
  'http://localhost:8765',
  'http://127.0.0.1:8765'
];

function corsHeaders(origin) {
  const allowedOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers });
    }

    if (origin && !ALLOWED_ORIGINS.includes(origin)) {
      return new Response('Forbidden Origin', { status: 403, headers });
    }

    if (!env.DISCORD_WEBHOOK_URL) {
      return new Response('Missing DISCORD_WEBHOOK_URL secret', { status: 500, headers });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return new Response('Invalid JSON', { status: 400, headers });
    }

    const order = body && body.order;
    const orderLink = typeof body?.orderLink === 'string' ? body.orderLink : '';

    if (
      !order ||
      typeof order.name !== 'string' || !order.name.trim() ||
      typeof order.phone !== 'string' || !order.phone.trim() ||
      typeof order.city !== 'string' || !order.city.trim() ||
      !Array.isArray(order.items) || order.items.length === 0
    ) {
      return new Response('Invalid order payload', { status: 400, headers });
    }

    const itemsText = order.items
      .slice(0, 20)
      .map((item, idx) => `${idx + 1}. **${String(item.title || '').slice(0, 100)}** — ${Number(item.qty) || 1} бр. × ${Number(item.price || 0).toFixed(2)} €`)
      .join('\n')
      .slice(0, 1000);

    const discordPayload = {
      username: 'Твоят Шанс',
      content: '🛒 **Направена е нова поръчка!**',
      embeds: [
        {
          title: `Поръчка от ${order.name.trim().slice(0, 80)}`,
          url: orderLink || undefined,
          color: 0xff6600,
          fields: [
            { name: '👤 Клиент', value: order.name.trim().slice(0, 80), inline: true },
            { name: '📞 Телефон', value: order.phone.trim().slice(0, 40), inline: true },
            { name: '📍 Град', value: order.city.trim().slice(0, 60), inline: true },
            { name: '📦 Поръчани артикули', value: itemsText || '—', inline: false },
            { name: '💰 Обща сума', value: `**${Number(order.total || 0).toFixed(2)} €**`, inline: true },
            ...(orderLink ? [{ name: '🔗 Директен линк', value: `[Отвори поръчката в сайта](${orderLink})`, inline: true }] : [])
          ],
          timestamp: order.createdAt || new Date().toISOString()
        }
      ]
    };

    const res = await fetch(env.DISCORD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(discordPayload)
    });

    if (!res.ok) {
      return new Response('Upstream Discord error', { status: 502, headers });
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { ...headers, 'Content-Type': 'application/json' }
    });
  }
};
