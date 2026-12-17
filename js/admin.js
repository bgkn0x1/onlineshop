/* ==========================================================================
   Твоят Шанс — Админ панел и GitHub синхронизация
   ========================================================================== */

const GITHUB_CONFIG = {
  owner: 'bgkn0x1',
  repo: 'onlineshop',
  path: 'data/products.json'
};

// SHA-256 хеш на паролата за вход (паролата не се съхранява в чист вид)
const ADMIN_PASS_HASH = '189607015f27a6dd27d6c9fd96c95ec76bd9d476838c17166f3be592d8b15b54';

/* --------------------------------------------------------------------------
   Криптография (SHA-256 с fallback за file://) и Base64 UTF-8
   -------------------------------------------------------------------------- */

async function sha256Hex(message) {
  if (window.crypto && window.crypto.subtle) {
    const msgBuffer = new TextEncoder().encode(message);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', msgBuffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256Fallback(message);
}

// Компактна pure-JS SHA-256 реализация за контексти без crypto.subtle
function sha256Fallback(ascii) {
  const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
  const maxWord = Math.pow(2, 32);
  let result = '';
  const words = [];
  const asciiBitLength = ascii.length * 8;
  let hash = sha256Fallback.h = sha256Fallback.h || [];
  let k = sha256Fallback.k = sha256Fallback.k || [];
  let primeCounter = k.length;
  const isComposite = {};

  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  ascii += '\x80';
  while (ascii.length % 64 - 56) ascii += '\x00';
  for (let i = 0; i < ascii.length; i++) {
    const j = ascii.charCodeAt(i);
    if (j >> 8) return '';
    words[i >> 2] |= j << ((3 - i) % 4) * 8;
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length;) {
    const w = words.slice(j, j += 16);
    const oldHash = hash;
    hash = hash.slice(0, 8);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15], w2 = w[i - 2];
      const a = hash[0], e = hash[4];
      const temp1 = hash[7]
        + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
        + ((e & hash[5]) ^ ((~e) & hash[6]))
        + k[i]
        + (w[i] = (i < 16) ? w[i] : (
          w[i - 16]
          + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
          + w[i - 7]
          + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
        ) | 0);
      const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
        + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash = [(temp1 + temp2) | 0].concat(hash);
      hash[4] = (hash[4] + temp1) | 0;
    }
    for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
  }
  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += ((b < 16) ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/* --------------------------------------------------------------------------
   Сесия и вход в Админ панела
   -------------------------------------------------------------------------- */

function restoreAdminSession() {
  try {
    if (sessionStorage.getItem(STORAGE_KEYS.adminSession) === '1') {
      activateAdminUI(false);
    }
  } catch (_) {
    // игнорираме
  }
}

function activateAdminUI(rerender = true) {
  isAdminLoggedIn = true;
  document.getElementById('adminBottomBar').classList.remove('hidden');
  document.getElementById('catalogShipmentFilterWrapper').classList.remove('hidden');
  populateCatalogShipmentFilter();
  if (rerender) {
    renderHomeView();
    applyFiltersAndRender();
  }
}

function openAdminLogin() {
  if (isAdminLoggedIn) {
    openAdminDashboardModal();
    return;
  }
  document.getElementById('adminLoginSection').classList.remove('hidden');
  document.getElementById('adminDashboardSection').classList.add('hidden');
  document.getElementById('adminPasswordInput').value = '';
  document.getElementById('adminLoginError').classList.add('hidden');
  document.getElementById('adminModal').classList.remove('hidden');
  setTimeout(() => document.getElementById('adminPasswordInput').focus(), 60);
}

function openAdminDashboardModal(tab = 'products') {
  document.getElementById('adminLoginSection').classList.add('hidden');
  document.getElementById('adminDashboardSection').classList.remove('hidden');
  updateAdminOrdersBadge();
  renderAdminProductsList();
  renderAdminOrdersList();
  switchAdminTab(tab);
  document.getElementById('adminModal').classList.remove('hidden');
}

function switchAdminTab(tab) {
  const productsTab = document.getElementById('adminProductsTab');
  const ordersTab = document.getElementById('adminOrdersTab');
  const productsBtn = document.getElementById('adminTabProductsBtn');
  const ordersBtn = document.getElementById('adminTabOrdersBtn');
  if (!productsTab || !ordersTab) return;

  const isOrders = tab === 'orders';
  productsTab.classList.toggle('hidden', isOrders);
  ordersTab.classList.toggle('hidden', !isOrders);

  if (productsBtn && ordersBtn) {
    productsBtn.className = `px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center gap-2 ${
      !isOrders ? 'bg-emagBlue text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
    }`;
    ordersBtn.className = `px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition inline-flex items-center gap-2 ${
      isOrders ? 'bg-emagBlue text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
    }`;
  }

  if (isOrders) {
    renderAdminOrdersList();
  }
}

function closeAdminModal() {
  document.getElementById('adminModal').classList.add('hidden');
}

async function verifyAdminPassword() {
  const input = document.getElementById('adminPasswordInput');
  const errorEl = document.getElementById('adminLoginError');
  const pass = input.value;
  const passHash = await sha256Hex(pass);

  if (passHash === ADMIN_PASS_HASH) {
    try {
      sessionStorage.setItem(STORAGE_KEYS.adminSession, '1');
    } catch (_) {}
    errorEl.classList.add('hidden');
    closeAdminModal();
    activateAdminUI(true);
    showToast('Админ режимът е активиран.', 'info');
  } else {
    errorEl.classList.remove('hidden');
  }
}

function adminLogout() {
  if (hasUnsavedChanges && !confirm('Имате незапазени промени! Сигурни ли сте, че искате да излезете без да ги качите в GitHub?')) {
    return;
  }
  isAdminLoggedIn = false;
  try {
    sessionStorage.removeItem(STORAGE_KEYS.adminSession);
  } catch (_) {}
  document.getElementById('adminBottomBar').classList.add('hidden');
  document.getElementById('catalogShipmentFilterWrapper').classList.add('hidden');
  currentShipmentFilter = 'Всички';
  renderHomeView();
  applyFiltersAndRender();
  showToast('Излязохте от админ панела.', 'info');
}

function updateUnsavedStatus() {
  const badge = document.getElementById('unsavedBadge');
  const bottomWarning = document.getElementById('bottomUnsavedWarning');
  if (badge) badge.classList.toggle('hidden', !hasUnsavedChanges);
  if (bottomWarning) bottomWarning.classList.toggle('hidden', !hasUnsavedChanges);
}

/* --------------------------------------------------------------------------
   Управление на GitHub токен (само локално в браузъра)
   -------------------------------------------------------------------------- */

function getStoredGithubToken() {
  try {
    return (localStorage.getItem(STORAGE_KEYS.githubToken) || '').trim();
  } catch (_) {
    return '';
  }
}

function toggleGithubSettingsPanel() {
  const panel = document.getElementById('githubSettingsPanel');
  const input = document.getElementById('adminGithubTokenInput');
  const workerInput = document.getElementById('adminWorkerUrlInput');
  if (!panel) return;
  const isOpening = panel.classList.contains('hidden');
  panel.classList.toggle('hidden');
  if (isOpening) {
    if (input) input.value = getStoredGithubToken();
    if (workerInput && typeof getWorkerBaseUrl === 'function') {
      workerInput.value = getWorkerBaseUrl();
    }
  }
}

function saveAdminWorkerUrl() {
  const input = document.getElementById('adminWorkerUrlInput');
  const url = (input?.value || '').trim().replace(/\/+$/, '');
  if (!url) {
    try {
      localStorage.removeItem(STORAGE_KEYS.workerUrl);
    } catch (_) {}
    showToast('Worker URL беше изчистен.', 'info');
    return;
  }
  try {
    new URL(url);
    localStorage.setItem(STORAGE_KEYS.workerUrl, url);
    showToast('Worker URL е запазен в този браузър.', 'success');
  } catch (_) {
    showToast('Моля, въведете валиден URL адрес (https://...).', 'warning');
  }
}

function saveAdminGithubToken() {
  const input = document.getElementById('adminGithubTokenInput');
  const token = (input.value || '').trim();
  if (!token) {
    showToast('Моля, въведете валиден GitHub токен.', 'warning');
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEYS.githubToken, token);
    document.getElementById('githubSettingsPanel').classList.add('hidden');
    showToast('GitHub токенът е запазен локално в този браузър.', 'success');
  } catch (_) {
    showToast('Браузърът не позволи запис в localStorage.', 'error');
  }
}

function clearAdminGithubToken() {
  try {
    localStorage.removeItem(STORAGE_KEYS.githubToken);
  } catch (_) {}
  const input = document.getElementById('adminGithubTokenInput');
  if (input) input.value = '';
  showToast('Запазеният GitHub токен е изтрит.', 'info');
}

/* --------------------------------------------------------------------------
   Списък и CRUD операции в админ панела
   -------------------------------------------------------------------------- */

function renderAdminProductsList() {
  const filterSelect = document.getElementById('adminShipmentFilter');
  const statusFilter = document.getElementById('adminStatusFilter')?.value || 'all';
  const query = (document.getElementById('adminSearchInput')?.value || '').toLowerCase().trim();
  const listEl = document.getElementById('adminProductsList');
  const statsEl = document.getElementById('adminStatsSummary');

  if (!listEl || !filterSelect) return;

  // Обобщена статистика
  const totalCount = products.length;
  const availCount = products.filter(p => getStockStatus(p) === 'наличен').length;
  const soldCount = totalCount - availCount;
  const prioCount = products.filter(p => p.priority).length;
  if (statsEl) {
    statsEl.textContent = `Общо: ${totalCount} • Налични: ${availCount} • Продадени: ${soldCount} • Приоритетни: ${prioCount}`;
  }

  // Пратки
  const shipments = getAvailableShipments();
  const prevShipment = filterSelect.value || 'Всички';
  filterSelect.innerHTML = '<option value="Всички">Всички пратки</option>' +
    shipments.map(s => `<option value="${escapeHtml(s)}">Пратка ${escapeHtml(s)}</option>`).join('');
  filterSelect.value = shipments.includes(prevShipment) ? prevShipment : 'Всички';

  const activeShipment = filterSelect.value;
  let filtered = [...products];

  if (activeShipment !== 'Всички') {
    filtered = filtered.filter(p => (p.shipment || '').trim() === activeShipment);
  }
  if (statusFilter === 'available') {
    filtered = filtered.filter(p => getStockStatus(p) === 'наличен');
  } else if (statusFilter === 'sold') {
    filtered = filtered.filter(p => getStockStatus(p) === 'продаден');
  } else if (statusFilter === 'priority') {
    filtered = filtered.filter(p => p.priority === true);
  }
  if (query) {
    filtered = filtered.filter(p =>
      (p.title && p.title.toLowerCase().includes(query)) ||
      (p.itemNumber && p.itemNumber.toLowerCase().includes(query)) ||
      (p.shipment && p.shipment.toLowerCase().includes(query)) ||
      (p.category && p.category.toLowerCase().includes(query))
    );
  }

  if (filtered.length === 0) {
    listEl.innerHTML = '<div class="text-center text-slate-400 text-sm py-8">Няма намерени продукти.</div>';
    return;
  }

  listEl.innerHTML = filtered.map(p => {
    const activePrice = getActivePrice(p);
    const status = getStockStatus(p);
    const img = (p.images && p.images[0]) ? p.images[0] : '';
    const isSold = status === 'продаден';

    return `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white/5 p-3 rounded-xl border ${p.priority ? 'ring-2 ring-amber-400 border-amber-400/50' : 'border-white/10'}">
        <div class="flex items-center gap-3 min-w-0">
          <img src="${escapeHtml(getImageUrl(img))}" class="w-12 h-12 object-contain rounded-lg bg-white/95 p-0.5 flex-shrink-0">
          <div class="min-w-0">
            <div class="font-bold text-sm text-white flex items-center gap-1.5 truncate">
              ${p.priority ? '<i class="fa-solid fa-star text-amber-400 flex-shrink-0"></i>' : ''}
              <span class="truncate">${escapeHtml(p.title)}</span>
            </div>
            <div class="text-xs text-slate-400 flex flex-wrap gap-x-2">
              <span class="text-sky-400">${escapeHtml(p.category)}</span>
              <span>• <b class="text-white">${activePrice.toFixed(2)} €</b></span>
              <span class="${isSold ? 'text-red-400' : 'text-emerald-400'} font-semibold">• ${escapeHtml(status)}</span>
              ${p.shipment ? `<span>• Пратка ${escapeHtml(p.shipment)}</span>` : ''}
              ${p.itemNumber ? `<span>• № ${escapeHtml(p.itemNumber)}</span>` : ''}
            </div>
          </div>
        </div>

        <div class="flex items-center gap-1.5 flex-shrink-0 justify-end">
          <button onclick="copyProductLink(${p.id}, this)" title="Копирай линк" class="p-2 rounded-lg text-xs bg-white/10 text-slate-200 hover:bg-emagBlue hover:text-white transition">
            <i class="fa-solid fa-link"></i>
          </button>
          <button onclick="toggleProductPriority(${p.id})" title="${p.priority ? 'Премахни приоритет' : 'Отбележи приоритетен'}" class="p-2 rounded-lg text-xs transition ${p.priority ? 'bg-amber-400 text-slate-950 hover:bg-amber-500' : 'bg-white/10 text-slate-400 hover:bg-amber-400/20 hover:text-amber-300'}">
            <i class="fa-solid fa-star"></i>
          </button>
          <button onclick="toggleProductStock(${p.id})" class="px-2.5 py-1.5 text-xs rounded-lg font-semibold transition ${!isSold ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 border border-amber-400/30' : 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-400/30'}">
            ${!isSold ? 'Маркирай продаден' : 'Маркирай наличен'}
          </button>
          <button onclick="openEditProductForm(${p.id})" title="Редактирай" class="bg-blue-500/20 text-sky-300 hover:bg-blue-500/30 border border-blue-400/30 p-2 rounded-lg text-xs transition">
            <i class="fa-solid fa-pen"></i>
          </button>
          <button onclick="deleteProduct(${p.id})" title="Изтрий" class="bg-red-500/20 text-red-300 hover:bg-red-500/30 border border-red-400/30 p-2 rounded-lg text-xs transition">
            <i class="fa-solid fa-trash"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function updateSizeFieldVisibility() {
  const cat = document.getElementById('formCategoryInput');
  const wrapper = document.getElementById('formSizeWrapper');
  if (!cat || !wrapper) return;
  const categoriesWithSize = ['Облекло', 'Дрехи', 'Обувки', 'За деца'];
  wrapper.style.display = categoriesWithSize.includes(cat.value) ? '' : 'none';
}

document.addEventListener('DOMContentLoaded', () => {
  const cat = document.getElementById('formCategoryInput');
  if (cat) {
    cat.addEventListener('change', updateSizeFieldVisibility);
    updateSizeFieldVisibility();
  }
});

function openProductForm() {
  document.getElementById('formTitle').textContent = 'Добавяне на нов продукт';
  document.getElementById('productForm').reset();
  document.getElementById('editProductId').value = '';
  document.getElementById('formPriority').checked = false;
  resetImportBox();
  document.getElementById('productFormContainer').classList.remove('hidden');
  updateSizeFieldVisibility();
}

function resetImportBox() {
  const urlInput = document.getElementById('importProductUrlInput');
  const statusEl = document.getElementById('importProductStatus');
  if (urlInput) urlInput.value = '';
  if (statusEl) {
    statusEl.textContent = '';
    statusEl.classList.add('hidden');
  }
}

async function importProductFromUrl() {
  const urlInput = document.getElementById('importProductUrlInput');
  const btn = document.getElementById('importProductBtn');
  const statusEl = document.getElementById('importProductStatus');
  const targetUrl = (urlInput?.value || '').trim();

  if (!targetUrl) {
    showToast('Поставете линк към артикул.', 'warning');
    return;
  }

  const workerBase = typeof getWorkerBaseUrl === 'function' ? getWorkerBaseUrl() : '';
  if (!workerBase) {
    toggleGithubSettingsPanel();
    showToast('Първо въведете вашия Cloudflare Worker URL в настройките горе.', 'warning');
    return;
  }

  const origHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Извличане...';
  }
  if (statusEl) {
    statusEl.className = 'text-[11px] text-sky-300';
    statusEl.textContent = 'Зареждане на данните и кодиране на снимките...';
    statusEl.classList.remove('hidden');
  }

  try {
    const response = await fetch(`${workerBase}/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: targetUrl })
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.ok) {
      throw new Error(data.error || `Грешка при извличане (${response.status})`);
    }

    if (data.title) document.getElementById('formTitleInput').value = data.title;
    if (data.price) document.getElementById('formRegularPrice').value = data.price;
    if (data.description) document.getElementById('formDescription').value = data.description;
    if (data.category) {
      const catSelect = document.getElementById('formCategoryInput');
      if ([...catSelect.options].some(opt => opt.value === data.category)) {
        catSelect.value = data.category;
        updateSizeFieldVisibility();
      }
    }

    const imgs = Array.isArray(data.images) ? data.images : [];
    document.getElementById('formImage1').value = imgs[0] || '';
    document.getElementById('formImage2').value = imgs[1] || '';
    document.getElementById('formImage3').value = imgs[2] || '';

    if (statusEl) {
      statusEl.className = 'text-[11px] text-emerald-300';
      statusEl.textContent = `Готово! Заредени са данните и ${imgs.length} кодирани снимки. Проверете ги и добавете промо цена.`;
    }
    showToast('Данните и кодираните снимки са заредени!', 'success');
  } catch (err) {
    if (statusEl) {
      statusEl.className = 'text-[11px] text-amber-300';
      statusEl.textContent = err.message || 'Неуспешно извличане от този линк.';
    }
    showToast(err.message || 'Неуспешно извличане от този линк.', 'warning');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

async function encodeFormImages() {
  const workerBase = typeof getWorkerBaseUrl === 'function' ? getWorkerBaseUrl() : '';
  if (!workerBase) {
    toggleGithubSettingsPanel();
    showToast('Първо въведете вашия Cloudflare Worker URL в настройките горе.', 'warning');
    return;
  }

  const inputs = [
    document.getElementById('formImage1'),
    document.getElementById('formImage2'),
    document.getElementById('formImage3')
  ];
  const rawUrls = inputs.map(el => (el?.value || '').trim());
  if (!rawUrls.some(Boolean)) {
    showToast('Няма въведени снимки за кодиране.', 'warning');
    return;
  }

  const btn = document.getElementById('encodeImagesBtn');
  const origHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Кодиране...';
  }

  try {
    const response = await fetch(`${workerBase}/encode-images`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ images: rawUrls })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok || !Array.isArray(data.images)) {
      throw new Error('Грешка при кодиране на снимките.');
    }
    data.images.forEach((encodedUrl, i) => {
      if (inputs[i] && encodedUrl) inputs[i].value = encodedUrl;
    });
    showToast('Снимките са кодирани успешно (оригиналният сайт е скрит)!', 'success');
  } catch (err) {
    showToast(err.message || 'Неуспешно кодиране.', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

function openEditProductForm(id) {
  const product = products.find(p => p.id === id);
  if (!product) return;

  document.getElementById('formTitle').textContent = 'Редакция на продукт';
  document.getElementById('editProductId').value = product.id;
  document.getElementById('formTitleInput').value = product.title || '';
  document.getElementById('formCategoryInput').value = product.category || 'Облекло';
  document.getElementById('formRegularPrice').value = product.regularPrice ?? '';
  document.getElementById('formPromoPrice').value = product.promoPrice ?? product.salePrice ?? '';
  document.getElementById('formSize').value = product.size || '';
  document.getElementById('formStockStatus').value = getStockStatus(product);
  document.getElementById('formShipment').value = product.shipment || '';
  document.getElementById('formItemNumber').value = product.itemNumber || '';
  document.getElementById('formPriority').checked = Boolean(product.priority);

  const imgs = product.images || [];
  document.getElementById('formImage1').value = imgs[0] || '';
  document.getElementById('formImage2').value = imgs[1] || '';
  document.getElementById('formImage3').value = imgs[2] || '';

  document.getElementById('formDescription').value = product.description || '';
  document.getElementById('formDetails').value = product.details || '';
  resetImportBox();
  document.getElementById('productFormContainer').classList.remove('hidden');
  updateSizeFieldVisibility();
  document.getElementById('productFormContainer').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function openEditProductFormDirect(id) {
  openAdminDashboardModal();
  openEditProductForm(id);
}

function cancelProductForm() {
  document.getElementById('productFormContainer').classList.add('hidden');
}

function handleProductFormSubmit(e) {
  e.preventDefault();
  const editId = document.getElementById('editProductId').value;

  const img1 = document.getElementById('formImage1').value.trim();
  const img2 = document.getElementById('formImage2').value.trim();
  const img3 = document.getElementById('formImage3').value.trim();
  const imagesArr = [img1, img2, img3].filter(Boolean);

  const promoVal = document.getElementById('formPromoPrice').value;
  const stockStatusVal = document.getElementById('formStockStatus').value;
  const existingProduct = editId ? products.find(p => p.id === parseInt(editId, 10)) : null;

  const productData = {
    ...(existingProduct || {}),
    id: editId ? parseInt(editId, 10) : (products.length > 0 ? Math.max(...products.map(p => Number(p.id) || 0)) + 1 : 1),
    title: document.getElementById('formTitleInput').value.trim(),
    category: document.getElementById('formCategoryInput').value,
    regularPrice: parseFloat(document.getElementById('formRegularPrice').value),
    salePrice: promoVal !== '' ? parseFloat(promoVal) : null,
    size: document.getElementById('formSize').value.trim(),
    stockStatus: stockStatusVal,
    sold: stockStatusVal === 'продаден',
    shipment: document.getElementById('formShipment').value.trim(),
    itemNumber: document.getElementById('formItemNumber').value.trim(),
    priority: document.getElementById('formPriority').checked,
    images: imagesArr.length > 0 ? imagesArr : ['https://via.placeholder.com/400'],
    description: document.getElementById('formDescription').value.trim(),
    details: document.getElementById('formDetails').value.trim()
  };

  if (editId) {
    const idx = products.findIndex(p => p.id === parseInt(editId, 10));
    if (idx !== -1) products[idx] = productData;
  } else {
    products.unshift(productData);
  }

  cancelProductForm();
  refreshAfterAdminChange();
  showToast(editId ? 'Продуктът е обновен.' : 'Новият продукт е добавен.', 'success');
}

function deleteProduct(id) {
  if (!confirm('Сигурни ли сте, че искате да изтриете този продукт?')) return;
  products = products.filter(p => p.id !== id);
  refreshAfterAdminChange();
  showToast('Продуктът е изтрит.', 'info');
}

function toggleProductStock(id) {
  const product = products.find(p => p.id === id);
  if (!product) return;
  const next = getStockStatus(product) === 'наличен' ? 'продаден' : 'наличен';
  product.stockStatus = next;
  product.sold = next === 'продаден';
  refreshAfterAdminChange();
  showToast(`Статусът е променен на "${next}".`, 'info');
}

function toggleProductPriority(id) {
  const product = products.find(p => p.id === id);
  if (!product) return;
  product.priority = !product.priority;
  refreshAfterAdminChange();
}

function refreshAfterAdminChange() {
  populateCatalogShipmentFilter();
  renderAdminProductsList();
  renderHomeView();
  applyFiltersAndRender();
  hasUnsavedChanges = true;
  updateUnsavedStatus();
}

/* --------------------------------------------------------------------------
   Изтегляне на JSON и синхронизация с GitHub
   -------------------------------------------------------------------------- */

function downloadProductsJson() {
  const blob = new Blob([JSON.stringify(products, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'products.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Файлът products.json е изтеглен.', 'success');
}

async function manualSyncGitHub() {
  const token = getStoredGithubToken();
  if (!token) {
    openAdminDashboardModal();
    const panel = document.getElementById('githubSettingsPanel');
    if (panel) panel.classList.remove('hidden');
    showToast('Въведете GitHub токен веднъж в настройките на админ панела (или изтеглете JSON).', 'warning');
    return;
  }

  const btn = document.getElementById('syncGithubBtn');
  const originalText = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Запазване...';
  }

  const success = await syncWithGitHub(token);

  if (btn) {
    btn.disabled = false;
    btn.innerHTML = originalText;
  }

  if (success) {
    hasUnsavedChanges = false;
    updateUnsavedStatus();
    showToast('Промените са качени успешно в GitHub!', 'success');
  } else {
    showToast('Грешка при качване в GitHub. Проверете токена и правата му.', 'error');
  }
}

async function syncWithGitHub(token) {
  const { owner, repo, path } = GITHUB_CONFIG;
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

  try {
    const getResponse = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json'
      }
    });

    let sha = '';
    if (getResponse.ok) {
      const fileData = await getResponse.json();
      sha = fileData.sha;
    }

    const jsonString = JSON.stringify(products, null, 2);
    const contentEncoded = utf8ToBase64(jsonString);

    const putResponse = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: 'Update data/products.json from eShop admin panel',
        content: contentEncoded,
        sha: sha || undefined
      })
    });

    if (!putResponse.ok) {
      const err = await putResponse.json().catch(() => ({}));
      console.error('Грешка при GitHub синхронизация:', err.message || putResponse.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Мрежова грешка при връзка с GitHub API:', error);
    return false;
  }
}

/* --------------------------------------------------------------------------
   Управление на поръчките в Админ панела
   -------------------------------------------------------------------------- */

function updateAdminOrdersBadge() {
  const badge = document.getElementById('adminOrdersCountBadge');
  if (!badge) return;
  const orders = loadLocalOrders();
  badge.textContent = String(orders.length);
}

function renderAdminOrdersList() {
  const listEl = document.getElementById('adminOrdersList');
  if (!listEl) return;

  const orders = loadLocalOrders();
  updateAdminOrdersBadge();

  if (orders.length === 0) {
    listEl.innerHTML = `
      <div class="text-center text-slate-400 text-sm py-10 bg-white/5 rounded-xl border border-dashed border-white/15">
        <i class="fa-solid fa-bag-shopping text-3xl text-slate-500 mb-2 block"></i>
        Няма записани поръчки в този браузър.
      </div>
    `;
    return;
  }

  listEl.innerHTML = orders.map(order => {
    const dateStr = order.createdAt ? new Date(order.createdAt).toLocaleString('bg-BG') : '';
    const isDone = order.status === 'изпълнена';
    const itemsHtml = (order.items || []).map(item => `
      <div class="text-xs text-slate-200 flex items-center justify-between gap-2">
        <span class="truncate">• <b>${item.qty} ×</b> ${escapeHtml(item.title)}${item.itemNumber ? ` <span class="text-slate-400">(№ ${escapeHtml(item.itemNumber)})</span>` : ''}</span>
        <span class="font-bold flex-shrink-0 text-white">${(Number(item.price) * item.qty).toFixed(2)} €</span>
      </div>
    `).join('');

    return `
      <div class="bg-white/5 border border-white/10 rounded-xl p-4 space-y-3 ${isDone ? 'opacity-70' : ''}">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <div>
            <div class="font-black text-sm text-white flex items-center gap-2">
              <span>${escapeHtml(order.name)}</span>
              <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${isDone ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30' : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'}">
                ${isDone ? 'Изпълнена' : 'Нова'}
              </span>
            </div>
            <div class="text-xs text-slate-400 mt-0.5 flex flex-wrap gap-x-3">
              <span><i class="fa-solid fa-phone mr-1 text-sky-400"></i>${escapeHtml(order.phone)}</span>
              <span><i class="fa-solid fa-location-dot mr-1 text-sky-400"></i>${escapeHtml(order.city)}</span>
              ${dateStr ? `<span><i class="fa-regular fa-clock mr-1 text-slate-500"></i>${escapeHtml(dateStr)}</span>` : ''}
            </div>
          </div>
          <div class="text-base font-black text-emagOrange">
            ${Number(order.total || 0).toFixed(2)} €
          </div>
        </div>

        <div class="space-y-1 bg-slate-950/50 rounded-lg p-2.5 border border-white/5">
          ${itemsHtml}
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2">
          <button onclick="viewAdminOrder(${order.id})" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-emagBlue hover:bg-blue-600 text-white transition inline-flex items-center gap-1">
            <i class="fa-solid fa-eye"></i> Отвори
          </button>
          <button onclick="copyAdminOrder(${order.id})" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-white/10 hover:bg-white/20 text-slate-200 transition inline-flex items-center gap-1">
            <i class="fa-regular fa-copy"></i> Копирай
          </button>
          <button onclick="toggleAdminOrderStatus(${order.id})" class="px-3 py-1.5 rounded-lg text-xs font-bold ${isDone ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30' : 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'} transition">
            ${isDone ? 'Маркирай нова' : 'Маркирай изпълнена'}
          </button>
          <button onclick="deleteAdminOrder(${order.id})" class="p-1.5 rounded-lg text-xs bg-red-500/20 text-red-300 hover:bg-red-500/30 transition" title="Изтрий">
            <i class="fa-solid fa-trash"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function viewAdminOrder(orderId) {
  const order = loadLocalOrders().find(o => o.id === orderId);
  if (!order) return;
  closeAdminModal();
  openOrderViewModal(order, true);
}

async function copyAdminOrder(orderId) {
  const order = loadLocalOrders().find(o => o.id === orderId);
  if (!order) return;
  const link = getOrderUrl(order);
  const txt = buildOrderSummaryText(order, link);
  const ok = await copyToClipboard(txt);
  if (ok) showToast('Поръчката е копирана!', 'success');
}

function toggleAdminOrderStatus(orderId) {
  const orders = loadLocalOrders();
  const order = orders.find(o => o.id === orderId);
  if (!order) return;
  order.status = order.status === 'изпълнена' ? 'нова' : 'изпълнена';
  try {
    localStorage.setItem(STORAGE_KEYS.orders, JSON.stringify(orders));
  } catch (_) {}
  renderAdminOrdersList();
}

function deleteAdminOrder(orderId) {
  if (!confirm('Сигурни ли сте, че искате да изтриете тази поръчка?')) return;
  const orders = loadLocalOrders().filter(o => o.id !== orderId);
  try {
    localStorage.setItem(STORAGE_KEYS.orders, JSON.stringify(orders));
  } catch (_) {}
  renderAdminOrdersList();
  showToast('Поръчката е изтрита.', 'info');
}

function clearAdminOrders() {
  if (!confirm('Да се изчистят ли всички локално записани поръчки?')) return;
  try {
    localStorage.removeItem(STORAGE_KEYS.orders);
  } catch (_) {}
  renderAdminOrdersList();
  showToast('Списъкът с поръчки е изчистен.', 'info');
}
