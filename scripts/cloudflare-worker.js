/**
 * Cloudflare Worker за „Твоят Шанс“:
 * 1) POST /            -> Защитено изпращане на поръчки към Discord
 * 2) POST /extract     -> Извличане на заглавие, цена, категория, описание и криптирани снимки от URL (Jobalots и др.)
 * 3) POST /encode-images -> Криптиране на въведени URL адреси на снимки (скрива оригиналния домейн)
 * 4) GET  /img?t=...   -> Декриптиране и проксиране на снимките (без да се вижда jobalots никъде)
 *
 * Настройка в Cloudflare (безплатно):
 * 1. Влезте в https://dash.cloudflare.com -> Workers & Pages -> Create -> Create Worker.
 * 2. Поставете този код и натиснете Deploy.
 * 3. В Settings -> Variables and Secrets добавете Secrets:
 *    - DISCORD_WEBHOOK_URL = вашият Discord Webhook URL
 *    - IMAGE_SECRET        = произволен дълъг таен текст за криптиране на снимките (напр. 32+ символа)
 * 4. Копирайте адреса на Worker-а (напр. https://onlineshop.yourname.workers.dev)
 *    и го сложете в SHOP_CONFIG.workerUrl в js/app.js.
 */

const ALLOWED_ORIGINS = [
  'https://bgkn0x1.github.io',
  'http://localhost:8765',
  'http://127.0.0.1:8765'
];

const SHOP_CATEGORIES = [
  'Облекло',
  'Дрехи',
  'Обувки',
  'За деца',
  'Очила',
  'Електроника',
  'Дом и кухня',
  'Здраве и красота',
  'Играчки и занятия',
  'Спорт и на открито',
  'Автомобилна',
  'Домашни любимци',
  'Инструменти',
  'Градина'
];

function corsHeaders(origin) {
  const allowedOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  };
}

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getAesKey(env) {
  const rawSecret = env.IMAGE_SECRET || env.DISCORD_WEBHOOK_URL || 'tvoyat-shans-secret-fallback';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawSecret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptImageUrl(rawUrl, env, workerOrigin) {
  const key = await getAesKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(rawUrl.trim());
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const combined = new Uint8Array(iv.length + cipherBuf.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(cipherBuf), iv.length);
  return `${workerOrigin}/img?t=${toBase64Url(combined)}`;
}

async function decryptImageUrl(token, env) {
  const combined = fromBase64Url(token);
  if (combined.length < 13) throw new Error('Invalid token');
  const iv = combined.slice(0, 12);
  const cipher = combined.slice(12);
  const key = await getAesKey(env);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
  return new TextDecoder().decode(plainBuf);
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\\u0026/g, '&')
    .trim();
}

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function matchMeta(html, attrName, attrValue) {
  const re1 = new RegExp(`<meta[^>]+${attrName}=["']${attrValue}["'][^>]+content=["']([^"']*)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+${attrName}=["']${attrValue}["']`, 'i');
  const m = html.match(re1) || html.match(re2);
  return m ? decodeHtmlEntities(m[1]) : '';
}

function mapCategory(rawCat) {
  if (!rawCat) return '';
  const clean = rawCat.trim().toLowerCase();
  const direct = SHOP_CATEGORIES.find(c => c.toLowerCase() === clean);
  if (direct) return direct;

  const aliases = {
    'home & kitchen': 'Дом и кухня',
    'home and kitchen': 'Дом и кухня',
    'дом и кухня': 'Дом и кухня',
    'electronics': 'Електроника',
    'електроника': 'Електроника',
    'garden': 'Градина',
    'градина': 'Градина',
    'tools': 'Инструменти',
    'инструменти': 'Инструменти',
    'diy & tools': 'Инструменти',
    'toys & games': 'Играчки и занятия',
    'toys': 'Играчки и занятия',
    'играчки': 'Играчки и занятия',
    'health & beauty': 'Здраве и красота',
    'beauty': 'Здраве и красота',
    'sports & outdoors': 'Спорт и на открито',
    'automotive': 'Автомобилна',
    'pet supplies': 'Домашни любимци',
    'clothing': 'Облекло',
    'apparel': 'Дрехи',
    'shoes': 'Обувки',
    'kids': 'За деца'
  };
  return aliases[clean] || '';
}

function extractJobalotsData(html) {
  // Next.js RSC payload има екранирани кавички \"key\":\"value\"
  const unescaped = html.replace(/\\"/g, '"').replace(/\\\\/g, '\\');

  let title = '';
  const bgMatch = unescaped.match(/"bg"\s*:\s*"([^"]{3,300})"/);
  const resultTitleMatch = unescaped.match(/"result"\s*:\s*\{[\s\S]{0,600}?"title"\s*:\s*"([^"]+)"/);
  if (bgMatch) {
    title = decodeHtmlEntities(bgMatch[1]);
  } else if (resultTitleMatch) {
    title = decodeHtmlEntities(resultTitleMatch[1]);
  }

  let price = '';
  const rrpMatch = unescaped.match(/"rrp"\s*:\s*"([\d.]+)"/);
  if (rrpMatch) {
    price = rrpMatch[1];
  }

  let category = '';
  const catInfoMatch = unescaped.match(/"category_info"\s*:\s*\{[\s\S]{0,500}?"title"\s*:\s*"([^"]+)"/);
  const catRawMatch = unescaped.match(/"category"\s*:\s*"([^"]+)"/);
  if (catInfoMatch) {
    category = mapCategory(catInfoMatch[1]);
  } else if (catRawMatch) {
    category = mapCategory(catRawMatch[1]);
  }

  let description = '';
  const descMatch = unescaped.match(/"manifest_description"\s*:\s*"([^"]+)"/);
  if (descMatch && descMatch[1] !== 'null') {
    description = stripTags(descMatch[1]);
  }

  // Извличаме всички уникални продуктови снимки от Jobalots
  const images = [];
  const seen = new Set();
  const s3Regex = /https:\/\/jobalots-production-bucket\.s3\.eu-west-2\.amazonaws\.com\/product_image\/[A-Za-z0-9._-]+/g;
  const assetRegex = /https:\/\/assets\.jobalots\.com\/product_image\/[A-Za-z0-9._-]+/g;
  for (const re of [s3Regex, assetRegex]) {
    const matches = unescaped.match(re) || [];
    for (const u of matches) {
      if (!seen.has(u)) {
        seen.add(u);
        images.push(u);
      }
    }
  }

  return { title, price, category, description, images };
}

function extractGenericData(html, pageUrl) {
  let title = matchMeta(html, 'property', 'og:title') || matchMeta(html, 'name', 'twitter:title');
  if (!title) {
    const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (t) title = stripTags(t[1]);
  }

  let description = matchMeta(html, 'property', 'og:description') || matchMeta(html, 'name', 'description');
  let price = matchMeta(html, 'property', 'product:price:amount') || matchMeta(html, 'property', 'og:price:amount');
  let category = '';
  const images = [];
  const seen = new Set();

  const addImg = (u) => {
    if (!u || u.startsWith('data:')) return;
    try {
      const abs = new URL(u, pageUrl).toString();
      if (!seen.has(abs)) {
        seen.add(abs);
        images.push(abs);
      }
    } catch (_) {}
  };

  addImg(matchMeta(html, 'property', 'og:image'));
  addImg(matchMeta(html, 'name', 'twitter:image'));

  // Проверка за JSON-LD Product schema
  const ldMatches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1]);
      const list = Array.isArray(parsed) ? parsed : (parsed['@graph'] || [parsed]);
      for (const item of list) {
        if (item && (item['@type'] === 'Product' || (Array.isArray(item['@type']) && item['@type'].includes('Product')))) {
          if (item.name && !title) title = decodeHtmlEntities(item.name);
          if (item.description && !description) description = stripTags(item.description);
          if (item.category && !category) category = mapCategory(item.category);
          if (item.image) {
            const imgs = Array.isArray(item.image) ? item.image : [item.image];
            imgs.forEach(im => addImg(typeof im === 'string' ? im : im?.url));
          }
          const offers = Array.isArray(item.offers) ? item.offers[0] : item.offers;
          if (offers && offers.price && !price) price = String(offers.price);
        }
      }
    } catch (_) {}
  }

  return { title, price, category, description, images };
}

async function handleOrderPost(request, env, headers) {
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

async function handleExtractPost(request, env, headers, workerOrigin) {
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Невалидна заявка' }), { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } });
  }

  const targetUrl = typeof body?.url === 'string' ? body.url.trim() : '';
  let parsedUrl;
  try {
    parsedUrl = new URL(targetUrl);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('Invalid protocol');
  } catch {
    return new Response(JSON.stringify({ error: 'Невалиден URL адрес' }), { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } });
  }

  const pageRes = await fetch(parsedUrl.toString(), {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'bg-BG,bg;q=0.9,en;q=0.8'
    }
  });

  if (!pageRes.ok) {
    return new Response(JSON.stringify({ error: `Сайтът върна грешка (${pageRes.status}) или блокира автоматичното четене.` }), {
      status: 502,
      headers: { ...headers, 'Content-Type': 'application/json' }
    });
  }

  const html = await pageRes.text();
  if (/cf-turnstile|captcha|verify you are human/i.test(html) && html.length < 30000) {
    return new Response(JSON.stringify({ error: 'Целевият сайт има анти-бот / CAPTCHA защита и не позволява автоматично извличане.' }), {
      status: 403,
      headers: { ...headers, 'Content-Type': 'application/json' }
    });
  }

  const isJobalots = parsedUrl.hostname.includes('jobalots.com');
  const generic = extractGenericData(html, parsedUrl.toString());
  const extracted = isJobalots ? extractJobalotsData(html) : generic;

  const title = extracted.title || generic.title || '';
  const price = extracted.price || generic.price || '';
  const category = extracted.category || generic.category || '';
  const description = extracted.description || (isJobalots ? '' : generic.description) || '';
  const rawImages = (extracted.images && extracted.images.length > 0 ? extracted.images : generic.images).slice(0, 3);

  // Криптираме всички снимки, за да не се вижда никъде оригиналният сайт (jobalots и др.)
  const encryptedImages = await Promise.all(
    rawImages.map(imgUrl => encryptImageUrl(imgUrl, env, workerOrigin))
  );

  return new Response(JSON.stringify({
    ok: true,
    title,
    price,
    category,
    description,
    images: encryptedImages
  }), {
    status: 200,
    headers: { ...headers, 'Content-Type': 'application/json' }
  });
}

async function handleEncodeImagesPost(request, env, headers, workerOrigin) {
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Невалидна заявка' }), { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } });
  }

  const urls = Array.isArray(body?.images) ? body.images.slice(0, 10) : [];
  const encoded = await Promise.all(
    urls.map(async (u) => {
      const clean = typeof u === 'string' ? u.trim() : '';
      if (!clean) return '';
      if (clean.startsWith(`${workerOrigin}/img?t=`)) return clean;
      try {
        new URL(clean);
        return await encryptImageUrl(clean, env, workerOrigin);
      } catch {
        return clean;
      }
    })
  );

  return new Response(JSON.stringify({ ok: true, images: encoded }), {
    status: 200,
    headers: { ...headers, 'Content-Type': 'application/json' }
  });
}

async function handleImageProxy(requestUrl, env) {
  const token = requestUrl.searchParams.get('t') || '';
  if (!token) {
    return new Response('Missing image token', { status: 400 });
  }

  let targetUrl;
  try {
    targetUrl = await decryptImageUrl(token, env);
    const parsed = new URL(targetUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Invalid scheme');
  } catch {
    return new Response('Invalid image token', { status: 400 });
  }

  const imgRes = await fetch(targetUrl, {
    cf: { cacheTtl: 86400, cacheEverything: true }
  });

  if (!imgRes.ok) {
    return new Response('Image unavailable', { status: 502 });
  }

  const contentType = imgRes.headers.get('Content-Type') || 'image/jpeg';
  return new Response(imgRes.body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=86400, immutable',
      'X-Robots-Tag': 'noindex'
    }
  });
}

export default {
  async fetch(request, env) {
    const reqUrl = new URL(request.url);
    const workerOrigin = reqUrl.origin;

    // Проксиране на криптирани снимки (вика се от <img> таговете в браузъра)
    if (request.method === 'GET' && reqUrl.pathname === '/img') {
      return handleImageProxy(reqUrl, env);
    }

    const origin = request.headers.get('Origin') || '';
    const headers = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (origin && !ALLOWED_ORIGINS.includes(origin)) {
      return new Response('Forbidden Origin', { status: 403, headers });
    }

    if (request.method === 'POST' && (reqUrl.pathname === '/' || reqUrl.pathname === '/order')) {
      return handleOrderPost(request, env, headers);
    }

    if (request.method === 'POST' && reqUrl.pathname === '/extract') {
      return handleExtractPost(request, env, headers, workerOrigin);
    }

    if (request.method === 'POST' && reqUrl.pathname === '/encode-images') {
      return handleEncodeImagesPost(request, env, headers, workerOrigin);
    }

    return new Response('Not Found', { status: 404, headers });
  }
};
