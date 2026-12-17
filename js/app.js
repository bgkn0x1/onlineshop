/* ==========================================================================
   Твоят Шанс — Основна клиентска логика (Каталог, Количка, Поръчка, Споделяне)
   ========================================================================== */

// Настройки на магазина
const SHOP_CONFIG = {
  brandName: 'Твоят Шанс',
  defaultTitle: 'Твоят Шанс — Онлайн витрина',
  orderEmail: 'onlineshop0001@abv.bg',
  // След като пуснете безплатния Cloudflare Worker (scripts/cloudflare-worker.js),
  // сложете адреса му тук (напр. 'https://onlineshop.xxx.workers.dev'):
  workerUrl: '',
  orderWebhookEndpoint: '',
  discordWebhookUrl: 'https://discord.com/api/webhooks/1579918504864387274/lPYcm8Ra5aLQzxkuWHX-EKsWY_B0Squh4OkGt2vqGi4U4FlvUBaYCkmTwhYEIqkp8DeD',
  itemsPerPage: 16
};

const STORAGE_KEYS = {
  cart: 'onlineshop_cart_v1',
  orders: 'onlineshop_orders_v1',
  adminSession: 'onlineshop_admin_session',
  githubToken: 'onlineshop_gh_token',
  workerUrl: 'onlineshop_worker_url'
};

function getWorkerBaseUrl() {
  let stored = '';
  try {
    stored = localStorage.getItem(STORAGE_KEYS.workerUrl) || '';
  } catch (_) {}
  const raw = SHOP_CONFIG.workerUrl || SHOP_CONFIG.orderWebhookEndpoint || stored || '';
  return raw.trim().replace(/\/+$/, '');
}

// Състояние на приложението
let products = [];
let baseFilteredProducts = [];
let currentFilteredProducts = [];
let currentPage = 1;
let currentCategoryFilter = 'Всички';
let currentSearchQuery = '';
let currentSort = 'default';
let currentShipmentFilter = 'Всички';
let currentSizeFilter = 'Всички';
let onlyAvailable = false;
let isAdminLoggedIn = false;
let hasUnsavedChanges = false;

// Състояние на количка, поръчки и бърза поръчка
let cart = [];
let quickOrderProductId = null;
let lastGeneratedOrderLink = '';
let activeOrderViewData = null;

// Състояние на лайтбокс галерия
let lightboxImages = [];
let lightboxIndex = 0;

const sizeEligibleCategories = ['облекло', 'дрехи', 'обувки', 'за деца'];
const clothingSubcategories = ['облекло', 'дрехи', 'обувки', 'за деца', 'очила'];

const categoriesStructure = [
  {
    name: 'Облекло',
    icon: 'fa-shirt',
    badge: 'Мода & Стил',
    gradient: 'from-blue-600 to-indigo-800',
    subTextColor: 'text-blue-100',
    spanClass: 'col-span-2 sm:col-span-1',
    subcategories: ['Всичко от облекло', 'Дрехи', 'Обувки', 'За деца', 'Очила']
  },
  {
    name: 'Електроника',
    icon: 'fa-laptop',
    badge: 'Техника',
    gradient: 'from-cyan-500 to-blue-600',
    subTextColor: 'text-cyan-100'
  },
  {
    name: 'Дом и кухня',
    icon: 'fa-house-user',
    badge: 'Уют & Уреди',
    gradient: 'from-emerald-500 to-teal-700',
    subTextColor: 'text-emerald-100'
  },
  {
    name: 'Здраве и красота',
    icon: 'fa-heart-pulse',
    badge: 'Грижа',
    gradient: 'from-pink-500 to-rose-600',
    subTextColor: 'text-pink-100'
  },
  {
    name: 'Играчки и занятия',
    icon: 'fa-gamepad',
    badge: 'Забава',
    gradient: 'from-amber-400 to-orange-500',
    subTextColor: 'text-amber-100'
  },
  {
    name: 'Спорт и на открито',
    icon: 'fa-person-biking',
    badge: 'Активност',
    gradient: 'from-teal-500 to-emerald-700',
    subTextColor: 'text-teal-100'
  },
  {
    name: 'Автомобилна',
    icon: 'fa-car',
    badge: 'За колата',
    gradient: 'from-red-600 to-rose-700',
    subTextColor: 'text-red-100'
  },
  {
    name: 'Домашни любимци',
    icon: 'fa-paw',
    badge: 'Любимци',
    gradient: 'from-purple-500 to-indigo-700',
    subTextColor: 'text-purple-100'
  },
  {
    name: 'Инструменти',
    icon: 'fa-screwdriver-wrench',
    badge: 'Майстори',
    gradient: 'from-slate-600 to-slate-800',
    subTextColor: 'text-slate-200'
  },
  {
    name: 'Градина',
    icon: 'fa-leaf',
    badge: 'Двор & Градина',
    gradient: 'from-green-500 to-emerald-700',
    subTextColor: 'text-green-100'
  }
];

/* --------------------------------------------------------------------------
   Помощни функции
   -------------------------------------------------------------------------- */

function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getImageUrl(url) {
  if (!url || typeof url !== 'string' || url.trim() === '') {
    return 'https://via.placeholder.com/400x400?text=%D0%9D%D1%8F%D0%BC%D0%B0+%D1%81%D0%BD%D0%B8%D0%BC%D0%BA%D0%B0';
  }
  const clean = url.trim();
  // Криптираните снимки през Cloudflare Worker (/img?t=...) се зареждат директно без да издават оригинала
  if (clean.includes('/img?t=')) {
    return clean;
  }
  return `https://wsrv.nl/?url=${encodeURIComponent(clean)}`;
}

function getActivePrice(p) {
  const promo = p.promoPrice !== undefined && p.promoPrice !== null && p.promoPrice !== '' ? Number(p.promoPrice) : null;
  if (promo !== null && !Number.isNaN(promo)) return promo;
  const sale = p.salePrice !== undefined && p.salePrice !== null && p.salePrice !== '' ? Number(p.salePrice) : null;
  if (sale !== null && !Number.isNaN(sale)) return sale;
  return Number(p.regularPrice) || 0;
}

function getStockStatus(p) {
  if (p.stockStatus) return p.stockStatus;
  if (p.sold === true) return 'продаден';
  return 'наличен';
}

function getDiscountPercent(p) {
  const activePrice = getActivePrice(p);
  const regular = Number(p.regularPrice) || 0;
  if (regular <= activePrice || regular <= 0) return 0;
  return Math.round(((regular - activePrice) / regular) * 100);
}

function showToast(message, type = 'success') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const colors = {
    success: 'bg-gray-900 text-white border-gray-700',
    info: 'bg-emagBlue text-white border-blue-500',
    warning: 'bg-amber-600 text-white border-amber-500',
    error: 'bg-red-600 text-white border-red-500'
  };

  const icons = {
    success: 'fa-circle-check text-green-400',
    info: 'fa-circle-info text-blue-200',
    warning: 'fa-triangle-exclamation text-amber-200',
    error: 'fa-circle-xmark text-red-200'
  };

  const toast = document.createElement('div');
  toast.className = `toast-item pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl border text-xs sm:text-sm font-semibold ${colors[type] || colors.success}`;
  toast.innerHTML = `<i class="fa-solid ${icons[type] || icons.success}"></i><span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'all 0.2s ease';
    setTimeout(() => toast.remove(), 220);
  }, 2600);
}

async function copyToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      // fallback по-долу
    }
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch (_) {
    return false;
  }
}

/* --------------------------------------------------------------------------
   Директни линкове и споделяне на конкретен артикул
   -------------------------------------------------------------------------- */

function getProductUrl(productId) {
  if (window.location.protocol === 'file:') {
    const base = window.location.href.split('#')[0].split('?')[0];
    return `${base}#product-${productId}`;
  }
  const url = new URL(window.location.href);
  url.searchParams.set('product', String(productId));
  url.hash = '';
  return url.toString();
}

function getProductIdFromLocation() {
  const params = new URLSearchParams(window.location.search);
  const queryId = params.get('product');
  if (queryId && !Number.isNaN(Number(queryId))) {
    return Number(queryId);
  }
  const hashMatch = window.location.hash.match(/^#product-(\d+)$/);
  if (hashMatch) {
    return Number(hashMatch[1]);
  }
  return null;
}

function updateUrlForProduct(productId, push = true) {
  if (window.location.protocol === 'file:') {
    window.location.hash = `product-${productId}`;
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.set('product', String(productId));
  url.hash = '';
  if (push) {
    history.pushState({ productId }, '', url.toString());
  } else {
    history.replaceState({ productId }, '', url.toString());
  }
}

function clearProductFromUrl() {
  document.title = SHOP_CONFIG.defaultTitle;
  if (window.location.protocol === 'file:') {
    if (window.location.hash.startsWith('#product-')) {
      history.replaceState({}, '', window.location.href.split('#')[0]);
    }
    return;
  }
  const url = new URL(window.location.href);
  if (url.searchParams.has('product')) {
    url.searchParams.delete('product');
    history.replaceState({}, '', url.toString());
  }
}

async function copyProductLink(productId, btnElement = null) {
  const url = getProductUrl(productId);
  const ok = await copyToClipboard(url);
  if (ok) {
    showToast('Линкът към артикула е копиран!', 'success');
    if (btnElement) {
      const originalHtml = btnElement.innerHTML;
      btnElement.innerHTML = '<i class="fa-solid fa-check text-green-500"></i>' + (btnElement.dataset.label ? ' <span>Копирано!</span>' : '');
      setTimeout(() => {
        btnElement.innerHTML = originalHtml;
      }, 1800);
    }
  } else {
    showToast('Неуспешно копиране. Моля, копирайте адреса от браузъра.', 'warning');
  }
}

async function shareProductNative(productId) {
  const product = products.find(p => p.id === productId);
  if (!product) return;
  const url = getProductUrl(productId);
  const activePrice = getActivePrice(product).toFixed(2);

  if (navigator.share) {
    try {
      await navigator.share({
        title: product.title,
        text: `${product.title} — ${activePrice} €`,
        url
      });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  await copyProductLink(productId);
}

/* --------------------------------------------------------------------------
   Зареждане и инициализация
   -------------------------------------------------------------------------- */

window.addEventListener('DOMContentLoaded', async () => {
  loadCart();
  renderCategoryDropdownMenu();
  if (typeof restoreAdminSession === 'function') {
    restoreAdminSession();
  }
  if (typeof updateAdminOrdersBadge === 'function') {
    updateAdminOrdersBadge();
  }
  await loadProducts();
  openSharedProductIfPresent();
  openSharedOrderIfPresent();

  const lbModal = document.getElementById('lightboxModal');
  if (lbModal) {
    attachSwipeHandler(lbModal, () => stepLightbox(1), () => stepLightbox(-1));
  }
});

window.addEventListener('popstate', () => {
  const orderData = getOrderDataFromLocation();
  if (orderData) {
    openOrderViewModal(orderData, false);
  } else {
    const orderModal = document.getElementById('orderViewModal');
    if (orderModal) orderModal.classList.add('hidden');
  }

  const productId = getProductIdFromLocation();
  if (productId && products.some(p => p.id === productId)) {
    openProductModal(productId, false);
  } else {
    const modal = document.getElementById('productModal');
    if (modal) modal.classList.add('hidden');
    if (!orderData) {
      document.title = SHOP_CONFIG.defaultTitle;
    }
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!document.getElementById('lightboxModal').classList.contains('hidden')) {
      closeLightbox();
    } else if (!document.getElementById('orderViewModal').classList.contains('hidden')) {
      closeOrderViewModal();
    } else if (!document.getElementById('checkoutModal').classList.contains('hidden')) {
      closeCheckoutModal();
    } else if (!document.getElementById('cartDrawer').classList.contains('hidden')) {
      closeCartDrawer();
    } else if (!document.getElementById('productModal').classList.contains('hidden')) {
      closeProductModal();
    } else if (!document.getElementById('adminModal').classList.contains('hidden')) {
      closeAdminModal();
    }
  } else if (!document.getElementById('lightboxModal').classList.contains('hidden')) {
    if (e.key === 'ArrowLeft') stepLightbox(-1);
    if (e.key === 'ArrowRight') stepLightbox(1);
  }
});

window.addEventListener('beforeunload', (e) => {
  if (hasUnsavedChanges) {
    e.preventDefault();
    e.returnValue = '';
  }
});

async function loadProducts() {
  try {
    const cacheBuster = `?t=${Date.now()}`;
    let response = await fetch('data/products.json' + cacheBuster, { cache: 'no-store' });
    if (!response.ok) {
      response = await fetch('products.json' + cacheBuster, { cache: 'no-store' });
    }
    if (!response.ok) throw new Error('Неуспешно зареждане на каталога');
    products = await response.json();
  } catch (error) {
    console.warn('Грешка при зареждане на products.json:', error);
    products = [];
    showToast('Неуспешно зареждане на продуктите. Опитайте да презаредите.', 'warning');
  }

  renderHomeView();
  applyFiltersAndRender();
}

function openSharedProductIfPresent() {
  const sharedId = getProductIdFromLocation();
  if (!sharedId) return;

  const found = products.find(p => p.id === sharedId);
  if (found) {
    showCatalogView();
    openProductModal(sharedId, false);
  } else {
    showToast('Споделеният артикул не беше намерен или вече е премахнат.', 'warning');
  }
}

/* --------------------------------------------------------------------------
   Навигация и начален изглед
   -------------------------------------------------------------------------- */

function showCatalogView() {
  switchView('catalog');
}

function switchView(view) {
  const homeView = document.getElementById('homeView');
  const catalogView = document.getElementById('catalogView');
  if (view === 'home') {
    homeView.classList.remove('hidden');
    catalogView.classList.add('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else {
    homeView.classList.add('hidden');
    catalogView.classList.remove('hidden');
  }
}

function getCategoryCount(categoryName) {
  if (categoryName === 'Облекло') {
    return products.filter(p => p.category && clothingSubcategories.includes(p.category.trim().toLowerCase())).length;
  }
  const target = categoryName.trim().toLowerCase();
  return products.filter(p => p.category && p.category.trim().toLowerCase() === target).length;
}

function getCategoryPreviewImage(categoryName) {
  const isClothing = categoryName === 'Облекло';
  const target = categoryName.trim().toLowerCase();
  const match = products.find(p => {
    if (!p.category || !p.images || !p.images[0]) return false;
    const catLower = p.category.trim().toLowerCase();
    const inCat = isClothing ? clothingSubcategories.includes(catLower) : catLower === target;
    return inCat && getStockStatus(p) === 'наличен';
  }) || products.find(p => {
    if (!p.category || !p.images || !p.images[0]) return false;
    const catLower = p.category.trim().toLowerCase();
    return isClothing ? clothingSubcategories.includes(catLower) : catLower === target;
  });

  return match ? getImageUrl(match.images[0]) : '';
}

function renderHomeView() {
  const availableCount = products.filter(p => getStockStatus(p) === 'наличен').length;
  const heroCounter = document.getElementById('heroAvailableCount');
  if (heroCounter) {
    heroCounter.textContent = `${availableCount} налични артикула`;
  }

  renderHeroShowcase();
  renderFeaturedProducts();
  renderHomeCategories();
}

function renderHeroShowcase() {
  const container = document.getElementById('heroVisualShowcase');
  if (!container) return;

  const available = products.filter(p => getStockStatus(p) === 'наличен' && p.images && p.images[0]);
  const topDeals = [...available]
    .sort((a, b) => {
      const pDiff = (b.priority ? 1 : 0) - (a.priority ? 1 : 0);
      if (pDiff !== 0) return pDiff;
      return getDiscountPercent(b) - getDiscountPercent(a);
    })
    .slice(0, 3);

  if (topDeals.length === 0) {
    container.innerHTML = '';
    return;
  }

  const main = topDeals[0];
  const rest = topDeals.slice(1);
  const mainDisc = getDiscountPercent(main);

  container.innerHTML = `
    <div onclick="openProductModal(${main.id})" class="group relative rounded-2xl overflow-hidden border border-white/15 bg-white/5 cursor-pointer h-56 sm:h-64 flex flex-col justify-end shadow-xl">
      <div class="absolute inset-0 bg-white/95 p-3 flex items-center justify-center">
        <img src="${escapeHtml(getImageUrl(main.images[0]))}" alt="${escapeHtml(main.title)}" class="object-contain h-full w-full group-hover:scale-105 transition duration-300">
      </div>
      <div class="absolute inset-0 category-photo-overlay"></div>
      ${mainDisc > 0 ? `<span class="absolute top-2.5 left-2.5 bg-emagOrange text-white text-[11px] font-black px-2 py-0.5 rounded-md shadow">-${mainDisc}%</span>` : ''}
      <div class="relative z-10 p-3 space-y-0.5">
        <div class="text-[11px] font-semibold text-sky-300 truncate">${escapeHtml(main.category)}</div>
        <div class="text-xs font-bold text-white line-clamp-2 leading-snug">${escapeHtml(main.title)}</div>
        <div class="text-sm font-black text-emagOrange pt-0.5">${getActivePrice(main).toFixed(2)} €</div>
      </div>
    </div>

    <div class="grid grid-cols-1 gap-3">
      ${rest.map(item => {
        const disc = getDiscountPercent(item);
        return `
          <div onclick="openProductModal(${item.id})" class="group relative rounded-2xl overflow-hidden border border-white/15 bg-white/5 cursor-pointer h-[106px] sm:h-[122px] flex items-center gap-3 p-2.5 hover:border-sky-400/50 transition">
            <div class="relative w-20 h-full rounded-xl bg-white/95 p-1.5 flex items-center justify-center flex-shrink-0 overflow-hidden">
              <img src="${escapeHtml(getImageUrl(item.images[0]))}" alt="${escapeHtml(item.title)}" class="object-contain h-full w-full group-hover:scale-105 transition duration-300">
              ${disc > 0 ? `<span class="absolute top-1 left-1 bg-emagOrange text-white text-[10px] font-black px-1.5 py-0.5 rounded">-${disc}%</span>` : ''}
            </div>
            <div class="min-w-0 flex-1 space-y-1">
              <div class="text-[10px] font-semibold text-sky-400 truncate">${escapeHtml(item.category)}</div>
              <div class="text-xs font-bold text-white line-clamp-2 leading-snug">${escapeHtml(item.title)}</div>
              <div class="text-xs font-black text-emagOrange">${getActivePrice(item).toFixed(2)} €</div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderFeaturedProducts() {
  const grid = document.getElementById('featuredProductsGrid');
  const section = document.getElementById('featuredSection');
  if (!grid || !section) return;

  const available = products.filter(p => getStockStatus(p) === 'наличен');
  const featured = [...available]
    .sort((a, b) => {
      const pDiff = (b.priority ? 1 : 0) - (a.priority ? 1 : 0);
      if (pDiff !== 0) return pDiff;
      return getDiscountPercent(b) - getDiscountPercent(a);
    })
    .slice(0, 4);

  if (featured.length === 0) {
    section.classList.add('hidden');
    return;
  }

  section.classList.remove('hidden');
  grid.innerHTML = featured.map(renderProductCardHtml).join('');
}

function renderHomeCategories() {
  const grid = document.getElementById('homeCategoriesGrid');
  if (!grid) return;

  grid.innerHTML = categoriesStructure.map(cat => {
    const count = getCategoryCount(cat.name);
    const previewImg = getCategoryPreviewImage(cat.name);
    const hasSubs = cat.subcategories && cat.subcategories.length > 0;
    const subChips = hasSubs
      ? `<div class="flex flex-wrap gap-1 pt-1">
           ${cat.subcategories.filter(s => !s.startsWith('Всичко')).map(sub => `
             <span onclick="event.stopPropagation(); showCatalogView(); filterByCategory('${escapeHtml(sub)}');" class="bg-white/15 hover:bg-emagOrange text-white transition px-2 py-0.5 rounded-md text-[10px] font-semibold backdrop-blur-sm">
               ${escapeHtml(sub)}
             </span>
           `).join('')}
         </div>`
      : `<p class="text-[11px] text-sky-300 mt-1 flex items-center gap-1 group-hover:underline">
           ${count} артикула <i class="fa-solid fa-chevron-right text-[9px]"></i>
         </p>`;

    return `
      <div onclick="showCatalogView(); filterByCategory('${escapeHtml(cat.name)}');" class="category-photo-card group p-4 sm:p-5 h-48 sm:h-52 flex flex-col justify-between cursor-pointer ${cat.spanClass || ''}">
        ${previewImg
          ? `<div class="absolute inset-0 bg-white/95"><img src="${escapeHtml(previewImg)}" alt="${escapeHtml(cat.name)}" loading="lazy" class="w-full h-full object-cover"></div>`
          : `<div class="absolute inset-0 bg-gradient-to-br ${cat.gradient}"></div>`
        }
        <div class="category-photo-overlay absolute inset-0"></div>

        <div class="flex items-center justify-between gap-2 relative z-10">
          <span class="bg-black/55 backdrop-blur-md text-white px-2.5 py-0.5 rounded-full text-[10px] font-bold border border-white/15 inline-flex items-center gap-1.5">
            <i class="fa-solid ${cat.icon} text-emagOrange"></i> ${escapeHtml(cat.badge)}
          </span>
          <span class="text-[10px] font-bold bg-black/55 backdrop-blur-md text-sky-200 px-2 py-0.5 rounded-full border border-white/15">${count}</span>
        </div>

        <div class="relative z-10 space-y-1">
          <h3 class="text-lg sm:text-xl font-black text-white leading-tight drop-shadow">${escapeHtml(cat.name)}</h3>
          ${subChips}
        </div>
      </div>
    `;
  }).join('');
}

function renderCategoryDropdownMenu() {
  const container = document.getElementById('categoryDropdownItems');
  if (!container) return;

  let html = `
    <a href="javascript:void(0)" onclick="filterByCategory('Всички'); closeCategoryDropdown();" class="block px-4 py-2.5 text-sm text-white hover:bg-white/10 font-semibold transition border-b border-white/10">
      <i class="fa-solid fa-house mr-2 text-emagOrange"></i> Всички продукти
    </a>
  `;

  categoriesStructure.forEach((cat, index) => {
    const hasSubs = cat.subcategories && cat.subcategories.length > 0;
    if (hasSubs) {
      html += `
        <div class="border-b border-white/5 last:border-b-0">
          <div onclick="toggleSubmenu(event, 'sub-${index}')" class="flex items-center justify-between px-4 py-2.5 text-sm hover:bg-white/10 cursor-pointer transition select-none font-medium text-slate-200">
            <div class="flex items-center gap-2">
              <i class="fa-solid ${cat.icon} text-sky-400 w-5"></i>
              <span>${escapeHtml(cat.name)}</span>
            </div>
            <i id="arrow-${index}" class="fa-solid fa-chevron-right text-xs text-slate-400 transition-transform duration-200"></i>
          </div>
          <div id="sub-${index}" class="hidden bg-slate-950/60 py-1 pl-8 pr-2 space-y-1">
            ${cat.subcategories.map(sub => {
              const target = sub.startsWith('Всичко от') ? cat.name : sub;
              return `
                <a href="javascript:void(0)" onclick="filterByCategory('${escapeHtml(target)}'); closeCategoryDropdown();" class="block py-1.5 px-2 text-xs text-slate-300 hover:text-white hover:bg-white/10 rounded transition font-medium">
                  ${escapeHtml(sub)}
                </a>
              `;
            }).join('')}
          </div>
        </div>
      `;
    } else {
      html += `
        <div class="border-b border-white/5 last:border-b-0">
          <a href="javascript:void(0)" onclick="filterByCategory('${escapeHtml(cat.name)}'); closeCategoryDropdown();" class="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-white/10 transition text-slate-200 font-medium">
            <i class="fa-solid ${cat.icon} text-sky-400 w-5"></i>
            <span>${escapeHtml(cat.name)}</span>
          </a>
        </div>
      `;
    }
  });

  container.innerHTML = html;
}

function toggleSubmenu(event, subId) {
  event.stopPropagation();
  const submenu = document.getElementById(subId);
  const arrowIndex = subId.split('-')[1];
  const arrow = document.getElementById('arrow-' + arrowIndex);
  if (!submenu) return;

  const isHidden = submenu.classList.contains('hidden');
  submenu.classList.toggle('hidden', !isHidden);
  if (arrow) {
    arrow.classList.toggle('fa-chevron-right', !isHidden);
    arrow.classList.toggle('fa-chevron-down', isHidden);
  }
}

function toggleCategoryDropdown(event) {
  event.stopPropagation();
  document.getElementById('categoryDropdownMenu').classList.toggle('hidden');
}

function closeCategoryDropdown() {
  document.getElementById('categoryDropdownMenu').classList.add('hidden');
}

window.addEventListener('click', (e) => {
  const menu = document.getElementById('categoryDropdownMenu');
  const btn = document.getElementById('categoryDropdownBtn');
  if (menu && btn && !menu.contains(e.target) && !btn.contains(e.target)) {
    menu.classList.add('hidden');
  }
});

/* --------------------------------------------------------------------------
   Филтри, търсене, сортиране и странициране
   -------------------------------------------------------------------------- */

function getAvailableShipments() {
  return [...new Set(
    products.map(p => (p.shipment || '').trim()).filter(Boolean)
  )].sort((a, b) => a.localeCompare(b, 'bg', { numeric: true }));
}

function populateCatalogShipmentFilter() {
  const select = document.getElementById('catalogShipmentFilter');
  if (!select) return;
  const shipments = getAvailableShipments();
  const prev = select.value || 'Всички';
  select.innerHTML = '<option value="Всички">Всички</option>' +
    shipments.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
  select.value = shipments.includes(prev) ? prev : 'Всички';
  currentShipmentFilter = select.value;
}

function filterByShipmentCatalog(value) {
  currentShipmentFilter = value;
  currentPage = 1;
  applyFiltersAndRender();
}

function isSizeEligibleCategory(categoryName) {
  if (!categoryName) return false;
  return sizeEligibleCategories.includes(categoryName.toString().trim().toLowerCase());
}

function populateCatalogSizeFilter(baseList) {
  const wrapper = document.getElementById('catalogSizeFilterWrapper');
  const select = document.getElementById('catalogSizeFilter');
  if (!wrapper || !select) return;

  const showSizeFilter = !currentSearchQuery && (currentCategoryFilter === 'Облекло' || isSizeEligibleCategory(currentCategoryFilter));
  if (!showSizeFilter) {
    wrapper.classList.add('hidden');
    currentSizeFilter = 'Всички';
    return;
  }

  const sizes = [...new Set(baseList.map(p => (p.size || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'bg', { numeric: true }));

  const prev = select.value || 'Всички';
  select.innerHTML = '<option value="Всички">Всички</option>' +
    sizes.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
  select.value = sizes.includes(prev) ? prev : 'Всички';
  currentSizeFilter = select.value;

  wrapper.classList.toggle('hidden', sizes.length === 0);
  if (sizes.length === 0) currentSizeFilter = 'Всички';
}

function filterBySizeCatalog(value) {
  currentSizeFilter = value;
  currentPage = 1;
  applyFiltersAndRender();
}

function toggleOnlyAvailable(checked) {
  onlyAvailable = checked;
  currentPage = 1;
  applyFiltersAndRender();
}

function filterByCategory(categoryName) {
  currentCategoryFilter = categoryName;
  currentSearchQuery = '';
  syncSearchInputs('');
  currentPage = 1;
  applyFiltersAndRender();
  switchView('catalog');
}

function handleSearch(query) {
  currentSearchQuery = query.toLowerCase().trim();
  syncSearchInputs(query);
  currentPage = 1;
  applyFiltersAndRender();
  if (currentSearchQuery !== '') {
    switchView('catalog');
  }
}

function clearSearch() {
  currentSearchQuery = '';
  syncSearchInputs('');
  currentPage = 1;
  applyFiltersAndRender();
}

function syncSearchInputs(val) {
  const desktop = document.getElementById('searchInputDesktop');
  const mobile = document.getElementById('searchInputMobile');
  const clearD = document.getElementById('clearSearchDesktopBtn');
  const clearM = document.getElementById('clearSearchMobileBtn');
  if (desktop && desktop.value !== val) desktop.value = val;
  if (mobile && mobile.value !== val) mobile.value = val;
  if (clearD) clearD.classList.toggle('hidden', !val);
  if (clearM) clearM.classList.toggle('hidden', !val);
}

function resetAllFilters() {
  currentCategoryFilter = 'Всички';
  currentSearchQuery = '';
  currentShipmentFilter = 'Всички';
  currentSizeFilter = 'Всички';
  onlyAvailable = false;
  currentSort = 'default';
  syncSearchInputs('');

  const availToggle = document.getElementById('onlyAvailableToggle');
  if (availToggle) availToggle.checked = false;
  const sortSelect = document.getElementById('sortSelect');
  if (sortSelect) sortSelect.value = 'default';
  const shipSelect = document.getElementById('catalogShipmentFilter');
  if (shipSelect) shipSelect.value = 'Всички';

  currentPage = 1;
  applyFiltersAndRender();
}

function applyFiltersAndRender() {
  let list = [...products];
  const titleElem = document.getElementById('catalogTitle');

  if (currentSearchQuery) {
    list = list.filter(p =>
      (p.title && p.title.toLowerCase().includes(currentSearchQuery)) ||
      (p.description && p.description.toLowerCase().includes(currentSearchQuery)) ||
      (p.details && p.details.toLowerCase().includes(currentSearchQuery)) ||
      (p.category && p.category.toLowerCase().includes(currentSearchQuery)) ||
      (isAdminLoggedIn && p.itemNumber && p.itemNumber.toLowerCase().includes(currentSearchQuery))
    );
    if (titleElem) titleElem.textContent = `Търсене: "${currentSearchQuery}"`;
  } else if (currentCategoryFilter === 'Всички') {
    if (titleElem) titleElem.textContent = 'Всички продукти';
  } else if (currentCategoryFilter === 'Облекло') {
    list = list.filter(p => p.category && clothingSubcategories.includes(p.category.trim().toLowerCase()));
    if (titleElem) titleElem.textContent = 'Категория: Облекло';
  } else {
    const target = currentCategoryFilter.trim().toLowerCase();
    list = list.filter(p => p.category && p.category.trim().toLowerCase() === target);
    if (titleElem) titleElem.textContent = `Категория: ${currentCategoryFilter}`;
  }

  if (currentShipmentFilter && currentShipmentFilter !== 'Всички') {
    list = list.filter(p => (p.shipment || '').trim() === currentShipmentFilter);
  }

  populateCatalogSizeFilter(list);
  if (currentSizeFilter && currentSizeFilter !== 'Всички') {
    list = list.filter(p => (p.size || '').trim() === currentSizeFilter);
  }

  if (onlyAvailable) {
    list = list.filter(p => getStockStatus(p) === 'наличен');
  }

  baseFilteredProducts = [...list];
  renderCategoryChips();
  sortProducts(currentSort);
}

function renderCategoryChips() {
  const container = document.getElementById('catalogCategoryChips');
  if (!container) return;

  const chipNames = ['Всички', ...categoriesStructure.map(c => c.name)];
  container.innerHTML = chipNames.map(name => {
    const active = !currentSearchQuery && currentCategoryFilter === name;
    return `
      <button onclick="filterByCategory('${escapeHtml(name)}')" class="flex-shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition border ${
        active
          ? 'bg-emagBlue text-white border-emagBlue shadow-md'
          : 'bg-white/5 text-slate-300 border-white/15 hover:bg-white/15 hover:text-white'
      }">
        ${escapeHtml(name)}
      </button>
    `;
  }).join('');
}

function sortProducts(sortType) {
  currentSort = sortType;
  let sorted = [...baseFilteredProducts];

  if (sortType === 'newest') {
    sorted.sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
  } else if (sortType === 'price-asc') {
    sorted.sort((a, b) => getActivePrice(a) - getActivePrice(b));
  } else if (sortType === 'price-desc') {
    sorted.sort((a, b) => getActivePrice(b) - getActivePrice(a));
  } else if (sortType === 'discount') {
    sorted.sort((a, b) => getDiscountPercent(b) - getDiscountPercent(a));
  }

  // Приоритетни напред, изчерпани най-отзад (стабилно сортиране)
  sorted.sort((a, b) => {
    const aSold = getStockStatus(a) === 'продаден' ? 1 : 0;
    const bSold = getStockStatus(b) === 'продаден' ? 1 : 0;
    if (aSold !== bSold) return aSold - bSold;

    const aPrio = a.priority ? 1 : 0;
    const bPrio = b.priority ? 1 : 0;
    return bPrio - aPrio;
  });

  currentFilteredProducts = sorted;
  renderCatalog();
}

/* --------------------------------------------------------------------------
   Рендериране на каталога и картите
   -------------------------------------------------------------------------- */

function renderProductCardHtml(p) {
  const activePrice = getActivePrice(p);
  const regularPrice = Number(p.regularPrice) || 0;
  const discountPercent = getDiscountPercent(p);
  const hasDiscount = discountPercent > 0;
  const status = getStockStatus(p);
  const isSoldOut = status === 'продаден';
  const mainImage = p.images && p.images[0] ? p.images[0] : '';
  const displayImg = getImageUrl(mainImage);

  return `
    <div onclick="openProductModal(${p.id})" class="product-card rounded-2xl p-3 sm:p-4 flex flex-col justify-between relative group cursor-pointer">
      <!-- Горни баджове -->
      <div class="absolute top-2.5 left-2.5 z-10 flex flex-col gap-1 pointer-events-none">
        ${p.priority && isAdminLoggedIn ? `<span class="bg-amber-400 text-slate-950 text-[10px] font-black px-2 py-0.5 rounded-md flex items-center gap-1 shadow-sm"><i class="fa-solid fa-star"></i> Приоритетен</span>` : ''}
        ${hasDiscount ? `<span class="bg-emagOrange text-white text-[10px] sm:text-xs font-black px-2 py-0.5 rounded-md shadow-sm">-${discountPercent}%</span>` : ''}
        ${isSoldOut
          ? `<span class="bg-slate-900/90 text-slate-200 text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-md border border-white/10">Изчерпан</span>`
          : `<span class="bg-emerald-600 text-white text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-md shadow-sm">Наличен</span>`
        }
      </div>

      <!-- Бързи бутони горе вдясно -->
      <div class="absolute top-2.5 right-2.5 z-10 flex items-center gap-1">
        ${isAdminLoggedIn ? `
          <button onclick="event.stopPropagation(); toggleProductPriority(${p.id})" title="${p.priority ? 'Премахни приоритет' : 'Отбележи приоритетен'}" class="${p.priority ? 'bg-amber-400 hover:bg-amber-500 text-slate-950' : 'bg-slate-700 hover:bg-slate-600 text-white'} w-7 h-7 rounded-full flex items-center justify-center text-xs shadow transition">
            <i class="fa-solid fa-star"></i>
          </button>
          <button onclick="event.stopPropagation(); openEditProductFormDirect(${p.id})" title="Редактирай" class="bg-blue-600 hover:bg-blue-700 text-white w-7 h-7 rounded-full flex items-center justify-center text-xs shadow transition">
            <i class="fa-solid fa-pen"></i>
          </button>
        ` : ''}
        <button onclick="event.stopPropagation(); copyProductLink(${p.id}, this)" title="Копирай директен линк" class="bg-slate-900/85 hover:bg-emagBlue text-white w-7 h-7 rounded-full flex items-center justify-center text-xs shadow border border-white/20 transition">
          <i class="fa-solid fa-link"></i>
        </button>
      </div>

      <!-- Снимка -->
      <div class="relative w-full h-40 sm:h-48 mb-3 overflow-hidden rounded-xl flex items-center justify-center bg-white/95 p-2">
        <img src="${escapeHtml(displayImg)}" alt="${escapeHtml(p.title)}" loading="lazy" onerror="this.src='https://via.placeholder.com/400x400?text=%D0%91%D0%B5%D0%B7+%D1%81%D0%BD%D0%B8%D0%BC%D0%BA%D0%B0'" class="object-contain h-full w-full group-hover:scale-105 transition duration-300 ${isSoldOut ? 'grayscale opacity-60' : ''}">
        ${isAdminLoggedIn && (p.shipment || p.itemNumber) ? `
          <div class="absolute bottom-2 left-2 right-2 flex justify-center pointer-events-none">
            <div class="bg-black/80 text-white text-[10px] px-2 py-1 rounded-lg text-center backdrop-blur-sm">
              ${p.shipment ? `<span>Пратка: <b>${escapeHtml(p.shipment)}</b></span>` : ''}
              ${p.shipment && p.itemNumber ? ' • ' : ''}
              ${p.itemNumber ? `<span>№: <b>${escapeHtml(p.itemNumber)}</b></span>` : ''}
            </div>
          </div>
        ` : ''}
      </div>

      <!-- Информация -->
      <div class="space-y-1.5 mb-3 flex-grow ${isSoldOut ? 'opacity-65' : ''}">
        <div class="flex items-center justify-between gap-1 text-[10px] sm:text-xs">
          <span class="truncate font-semibold text-sky-400">${escapeHtml(p.category || '')}</span>
          ${p.size ? `<span class="bg-white/10 text-slate-200 px-1.5 py-0.5 rounded font-semibold flex-shrink-0">Размер: ${escapeHtml(p.size)}</span>` : ''}
        </div>
        <h3 class="font-bold text-white text-xs sm:text-sm line-clamp-2 leading-snug">${escapeHtml(p.title)}</h3>
        ${p.description ? `<p class="text-[11px] text-slate-400 line-clamp-2">${escapeHtml(p.description)}</p>` : ''}
      </div>

      <!-- Цена и действие -->
      <div class="border-t border-white/10 pt-2.5 mt-auto flex items-end justify-between gap-2">
        <div class="${isSoldOut ? 'opacity-60' : ''}">
          ${hasDiscount ? `<div class="text-[10px] sm:text-xs text-slate-400 line-through">${regularPrice.toFixed(2)} €</div>` : '<div class="h-3.5"></div>'}
          <div class="text-base sm:text-xl font-black text-white">${activePrice.toFixed(2)} €</div>
        </div>
        ${isSoldOut ? `
          <span class="text-[11px] font-bold text-slate-400 px-2.5 py-1.5 bg-white/5 border border-white/10 rounded-xl">Продаден</span>
        ` : `
          <button onclick="event.stopPropagation(); addToCart(${p.id})" title="Добави в количката" class="bg-emagBlue hover:bg-blue-600 text-white px-3 py-2 rounded-xl text-xs font-bold shadow-md transition inline-flex items-center gap-1.5">
            <i class="fa-solid fa-cart-plus"></i>
            <span class="hidden sm:inline">Купи</span>
          </button>
        `}
      </div>
    </div>
  `;
}

function renderCatalog() {
  const grid = document.getElementById('productsGrid');
  const countElem = document.getElementById('catalogCount');
  if (!grid) return;

  if (countElem) {
    countElem.textContent = `Показани ${currentFilteredProducts.length} артикула`;
  }

  const startIndex = (currentPage - 1) * SHOP_CONFIG.itemsPerPage;
  const paginatedItems = currentFilteredProducts.slice(startIndex, startIndex + SHOP_CONFIG.itemsPerPage);

  if (paginatedItems.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full glass-panel rounded-2xl p-10 text-center space-y-3">
        <i class="fa-solid fa-box-open text-4xl text-slate-500"></i>
        <p class="text-slate-300 font-semibold">Няма намерени продукти по тези критерии.</p>
        <button onclick="resetAllFilters()" class="inline-flex items-center gap-1.5 bg-emagBlue text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-blue-600 transition">
          <i class="fa-solid fa-rotate-left"></i> Изчисти филтрите
        </button>
      </div>
    `;
    const paginationContainer = document.getElementById('paginationContainer');
    if (paginationContainer) paginationContainer.innerHTML = '';
    return;
  }

  grid.innerHTML = paginatedItems.map(renderProductCardHtml).join('');
  renderPagination();
}

function renderPagination() {
  const container = document.getElementById('paginationContainer');
  if (!container) return;
  const totalPages = Math.ceil(currentFilteredProducts.length / SHOP_CONFIG.itemsPerPage);

  if (totalPages <= 1) {
    container.innerHTML = '';
    return;
  }

  let html = '';
  for (let i = 1; i <= totalPages; i++) {
    html += `
      <button onclick="changePage(${i})" class="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition ${
        i === currentPage
          ? 'bg-emagBlue text-white shadow-md'
          : 'bg-white/5 border border-white/15 text-slate-300 hover:bg-white/15 hover:text-white'
      }">
        ${i}
      </button>
    `;
  }
  container.innerHTML = html;
}

function changePage(page) {
  currentPage = page;
  renderCatalog();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* --------------------------------------------------------------------------
   Модал на продукт и Lightbox
   -------------------------------------------------------------------------- */

function openProductModal(productId, updateUrl = true) {
  const product = products.find(p => p.id === productId);
  if (!product) return;

  const modalContent = document.getElementById('modalContent');
  const activePrice = getActivePrice(product);
  const regularPrice = Number(product.regularPrice) || 0;
  const discountPercent = getDiscountPercent(product);
  const hasDiscount = discountPercent > 0;
  const savings = hasDiscount ? (regularPrice - activePrice).toFixed(2) : null;
  const status = getStockStatus(product);
  const isSold = status === 'продаден';
  const rawImages = (product.images && product.images.length > 0) ? product.images : [''];
  const proxyImages = rawImages.map(getImageUrl);

  const similarProducts = products
    .filter(p => p.category === product.category && p.id !== product.id)
    .slice(0, 4);

  const thumbnailsHTML = proxyImages.map((proxyImg, idx) => `
    <img src="${escapeHtml(proxyImg)}" onclick="selectModalImage(${idx})" data-thumb-idx="${idx}" class="modal-thumb w-16 h-16 object-cover rounded-xl cursor-pointer border-2 bg-white/95 ${idx === 0 ? 'border-emagBlue' : 'border-white/15'} hover:border-emagBlue transition flex-shrink-0">
  `).join('');

  let descriptionHTML = '';
  if (product.description) {
    descriptionHTML += `<div class="text-sm text-slate-300 mt-3 leading-relaxed">${escapeHtml(product.description)}</div>`;
  }
  if (product.details && product.details.trim() !== '') {
    descriptionHTML += `
      <div class="mt-4 pt-3 border-t border-white/10">
        <h4 class="font-bold text-white text-sm mb-1.5">Подробно описание:</h4>
        <p class="text-sm text-slate-300 leading-relaxed whitespace-pre-line">${escapeHtml(product.details)}</p>
      </div>
    `;
  }
  if (!descriptionHTML) {
    descriptionHTML = '<div class="text-sm text-slate-500 mt-3 italic">Няма въведено описание.</div>';
  }

  const similarHTML = similarProducts.length > 0 ? `
    <div class="mt-4 pt-6 border-t border-white/10 w-full">
      <h4 class="font-bold text-white text-base mb-3">Сходни артикули</h4>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        ${similarProducts.map(sim => {
          const simImg = sim.images && sim.images[0] ? sim.images[0] : '';
          return `
            <div onclick="openProductModal(${sim.id})" class="bg-white/5 p-2.5 rounded-xl border border-white/10 hover:border-sky-400/50 transition cursor-pointer flex flex-col justify-between">
              <div class="bg-white/95 rounded-lg p-1 mb-2"><img src="${escapeHtml(getImageUrl(simImg))}" class="w-full h-24 object-contain rounded"></div>
              <div class="text-xs font-semibold text-white line-clamp-1">${escapeHtml(sim.title)}</div>
              <div class="text-xs font-black text-emagOrange mt-1">${getActivePrice(sim).toFixed(2)} €</div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  ` : '';

  lightboxImages = proxyImages;
  lightboxIndex = 0;

  const hasMultipleImgs = proxyImages.length > 1;
  modalContent.innerHTML = `
    <div class="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
      <!-- Галерия -->
      <div class="space-y-3">
        <div id="modalImageStage" class="relative h-72 sm:h-80 bg-white/95 rounded-2xl overflow-hidden flex items-center justify-center border border-white/15 cursor-zoom-in select-none" onclick="openLightbox(lightboxIndex)">
          <img id="mainModalImg" src="${escapeHtml(proxyImages[0])}" alt="${escapeHtml(product.title)}" class="object-contain h-full w-full p-2 ${isSold ? 'grayscale opacity-60' : ''}">
          ${hasDiscount ? `<span class="absolute top-3 left-3 bg-emagOrange text-white text-xs font-black px-2.5 py-1 rounded-lg shadow">-${discountPercent}%</span>` : ''}
          ${hasMultipleImgs ? `
            <button type="button" onclick="event.stopPropagation(); stepModalImage(-1)" aria-label="Предишна снимка" class="absolute left-2 top-1/2 -translate-y-1/2 bg-slate-900/80 hover:bg-slate-900 text-white w-8 h-8 rounded-full shadow flex items-center justify-center text-xs transition">
              <i class="fa-solid fa-chevron-left"></i>
            </button>
            <button type="button" onclick="event.stopPropagation(); stepModalImage(1)" aria-label="Следваща снимка" class="absolute right-2 top-1/2 -translate-y-1/2 bg-slate-900/80 hover:bg-slate-900 text-white w-8 h-8 rounded-full shadow flex items-center justify-center text-xs transition">
              <i class="fa-solid fa-chevron-right"></i>
            </button>
            <span id="modalImageCounter" class="absolute bottom-2.5 right-2.5 bg-slate-900/80 text-white text-[11px] font-bold px-2.5 py-0.5 rounded-full">1 / ${proxyImages.length}</span>
          ` : ''}
          ${isAdminLoggedIn && (product.shipment || product.itemNumber) ? `
            <div class="absolute bottom-3 left-3 bg-black/80 text-white text-xs px-3 py-1.5 rounded-lg backdrop-blur-sm">
              ${product.shipment ? `<span>Пратка: <b>${escapeHtml(product.shipment)}</b></span>` : ''}
              ${product.shipment && product.itemNumber ? ' • ' : ''}
              ${product.itemNumber ? `<span>№: <b>${escapeHtml(product.itemNumber)}</b></span>` : ''}
            </div>
          ` : ''}
        </div>
        <div class="flex gap-2 overflow-x-auto pb-1">
          ${thumbnailsHTML}
        </div>
      </div>

      <!-- Детайли и действия -->
      <div class="flex flex-col justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs bg-blue-500/20 text-sky-300 border border-blue-400/30 px-3 py-1 rounded-full font-bold">${escapeHtml(product.category)}</span>
            <span class="text-xs px-3 py-1 rounded-full font-bold ${isSold ? 'bg-red-500/20 text-red-300 border border-red-400/30' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'}">
              ${isSold ? 'Изчерпан' : 'Наличен'}
            </span>
          </div>

          <h2 class="text-xl sm:text-2xl font-black text-white mt-3 leading-snug">${escapeHtml(product.title)}</h2>
          ${product.size ? `<div class="text-sm text-slate-400 mt-1.5">Размер: <span class="font-bold text-white">${escapeHtml(product.size)}</span></div>` : ''}

          ${descriptionHTML}
        </div>

        <div class="space-y-3 pt-2">
          <!-- Ценова кутия -->
          <div class="bg-white/5 p-4 rounded-2xl border border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0">
              ${hasDiscount ? `<div class="text-xs text-slate-400 line-through whitespace-nowrap">${regularPrice.toFixed(2)} €</div>` : ''}
              <div class="text-2xl sm:text-3xl font-black text-white whitespace-nowrap">${activePrice.toFixed(2)} €</div>
              ${savings ? `<div class="text-xs font-bold text-emerald-400">Спестявате ${savings} €</div>` : ''}
            </div>

            ${!isSold ? `
              <div class="flex flex-wrap gap-2 w-full sm:w-auto">
                <button onclick="addToCart(${product.id})" class="flex-1 sm:flex-initial bg-emagBlue hover:bg-blue-600 text-white px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold shadow transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                  <i class="fa-solid fa-cart-plus"></i> В количката
                </button>
                <button onclick="quickOrderProduct(${product.id})" class="flex-1 sm:flex-initial bg-emagOrange hover:bg-orange-600 text-white px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold shadow transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                  <i class="fa-solid fa-bolt"></i> Поръчай
                </button>
              </div>
            ` : `
              <span class="px-4 py-2 rounded-xl bg-white/10 text-slate-300 text-xs font-bold">Артикулът е продаден</span>
            `}
          </div>

          <!-- Панел за копиране на линк към артикула -->
          <div class="bg-blue-950/50 border border-blue-400/25 rounded-2xl p-3 space-y-2">
            <div class="text-xs font-bold text-sky-200 flex items-center gap-1.5">
              <i class="fa-solid fa-link text-sky-400"></i> Изпрати този артикул на приятел:
            </div>
            <button onclick="copyProductLink(${product.id}, this)" data-label="true" class="w-full bg-white/10 hover:bg-emagBlue text-white border border-white/15 px-3 py-2.5 rounded-xl text-xs font-bold transition inline-flex items-center justify-center gap-1.5">
              <i class="fa-regular fa-copy"></i> <span>Копирай линк към артикула</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    ${similarHTML}
  `;

  document.getElementById('productModal').classList.remove('hidden');
  document.title = `${product.title} — ${SHOP_CONFIG.brandName}`;

  const stage = document.getElementById('modalImageStage');
  if (stage && proxyImages.length > 1) {
    attachSwipeHandler(stage, () => stepModalImage(1), () => stepModalImage(-1));
  }

  if (updateUrl) {
    updateUrlForProduct(productId, true);
  }
}

function attachSwipeHandler(element, onSwipeLeft, onSwipeRight) {
  let startX = 0;
  let startY = 0;
  element.addEventListener('touchstart', (e) => {
    if (!e.changedTouches || !e.changedTouches.length) return;
    startX = e.changedTouches[0].clientX;
    startY = e.changedTouches[0].clientY;
  }, { passive: true });

  element.addEventListener('touchend', (e) => {
    if (!e.changedTouches || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        onSwipeLeft();
      } else {
        onSwipeRight();
      }
    }
  }, { passive: true });
}

function stepModalImage(delta) {
  if (lightboxImages.length <= 1) return;
  const nextIndex = (lightboxIndex + delta + lightboxImages.length) % lightboxImages.length;
  selectModalImage(nextIndex);
}

function selectModalImage(index) {
  if (!lightboxImages[index]) return;
  lightboxIndex = index;
  const mainImg = document.getElementById('mainModalImg');
  if (mainImg) mainImg.src = lightboxImages[index];

  const counter = document.getElementById('modalImageCounter');
  if (counter) counter.textContent = `${index + 1} / ${lightboxImages.length}`;

  document.querySelectorAll('.modal-thumb').forEach((el, i) => {
    el.classList.toggle('border-emagBlue', i === index);
    el.classList.toggle('border-white/15', i !== index);
  });
}

function closeProductModal() {
  document.getElementById('productModal').classList.add('hidden');
  clearProductFromUrl();
}

function openLightbox(index = 0) {
  if (!lightboxImages.length) return;
  lightboxIndex = index;
  const img = document.getElementById('lightboxImg');
  img.src = lightboxImages[lightboxIndex];

  const hasMultiple = lightboxImages.length > 1;
  document.getElementById('lightboxPrevBtn').classList.toggle('hidden', !hasMultiple);
  document.getElementById('lightboxNextBtn').classList.toggle('hidden', !hasMultiple);
  const counter = document.getElementById('lightboxCounter');
  if (counter) {
    counter.classList.toggle('hidden', !hasMultiple);
    counter.textContent = `${lightboxIndex + 1} / ${lightboxImages.length}`;
  }
  document.getElementById('lightboxModal').classList.remove('hidden');
}

function stepLightbox(delta) {
  if (lightboxImages.length <= 1) return;
  lightboxIndex = (lightboxIndex + delta + lightboxImages.length) % lightboxImages.length;
  document.getElementById('lightboxImg').src = lightboxImages[lightboxIndex];
  const counter = document.getElementById('lightboxCounter');
  if (counter) counter.textContent = `${lightboxIndex + 1} / ${lightboxImages.length}`;
}

function closeLightbox() {
  document.getElementById('lightboxModal').classList.add('hidden');
}

/* --------------------------------------------------------------------------
   Количка и Поръчка
   -------------------------------------------------------------------------- */

function loadCart() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.cart);
    cart = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(cart)) cart = [];
  } catch (_) {
    cart = [];
  }
  updateCartUI();
}

function saveCart() {
  try {
    localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(cart));
  } catch (_) {
    // игнорираме при забранен storage
  }
  updateCartUI();
}

function addToCart(productId) {
  const product = products.find(p => p.id === productId);
  if (!product) return;
  if (getStockStatus(product) === 'продаден') {
    showToast('Този артикул вече е изчерпан.', 'warning');
    return;
  }

  const existing = cart.find(item => item.id === productId);
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({ id: productId, qty: 1 });
  }
  saveCart();
  showToast(`Добавено в количката: ${product.title}`, 'success');
}

function updateCartQty(productId, delta) {
  const item = cart.find(i => i.id === productId);
  if (!item) return;
  item.qty += delta;
  if (item.qty <= 0) {
    cart = cart.filter(i => i.id !== productId);
  }
  saveCart();
}

function removeFromCart(productId) {
  cart = cart.filter(i => i.id !== productId);
  saveCart();
}

function clearCart() {
  cart = [];
  saveCart();
}

function getCartDetailedItems() {
  return cart
    .map(entry => {
      const product = products.find(p => p.id === entry.id);
      if (!product) return null;
      return { product, qty: entry.qty };
    })
    .filter(Boolean);
}

function updateCartUI() {
  const totalQty = cart.reduce((sum, item) => sum + item.qty, 0);
  const badge = document.getElementById('cartCountBadge');
  if (badge) badge.textContent = String(totalQty);

  const container = document.getElementById('cartItemsContainer');
  const footer = document.getElementById('cartFooter');
  if (!container || !footer) return;

  const items = getCartDetailedItems();
  if (items.length === 0) {
    footer.classList.add('hidden');
    container.innerHTML = `
      <div class="h-full flex flex-col items-center justify-center text-center py-12 text-slate-400 space-y-3">
        <i class="fa-solid fa-cart-shopping text-5xl text-slate-600"></i>
        <p class="text-sm font-semibold text-slate-200">Количката е празна</p>
        <p class="text-xs text-slate-400 max-w-xs">Разгледайте каталога и добавете артикулите, които ви харесват.</p>
      </div>
    `;
    return;
  }

  let total = 0;
  let totalSavings = 0;

  container.innerHTML = items.map(({ product, qty }) => {
    const active = getActivePrice(product);
    const regular = Number(product.regularPrice) || active;
    total += active * qty;
    if (regular > active) {
      totalSavings += (regular - active) * qty;
    }
    const img = product.images && product.images[0] ? getImageUrl(product.images[0]) : '';

    return `
      <div class="flex gap-3 bg-white/5 border border-white/10 p-3 rounded-xl">
        <img src="${escapeHtml(img)}" onclick="closeCartDrawer(); openProductModal(${product.id})" class="w-16 h-16 object-contain rounded-lg cursor-pointer bg-white/95 p-1 flex-shrink-0">
        <div class="flex-1 min-w-0">
          <h4 onclick="closeCartDrawer(); openProductModal(${product.id})" class="text-xs font-bold text-white line-clamp-2 cursor-pointer hover:text-sky-300">${escapeHtml(product.title)}</h4>
          <div class="text-xs font-black text-emagOrange mt-1">${active.toFixed(2)} €</div>
          <div class="flex items-center justify-between mt-2">
            <div class="inline-flex items-center border border-white/15 rounded-lg bg-white/5 text-white">
              <button onclick="updateCartQty(${product.id}, -1)" class="px-2 py-0.5 text-xs font-bold hover:bg-white/15 rounded-l-lg">-</button>
              <span class="px-2.5 text-xs font-bold">${qty}</span>
              <button onclick="updateCartQty(${product.id}, 1)" class="px-2 py-0.5 text-xs font-bold hover:bg-white/15 rounded-r-lg">+</button>
            </div>
            <button onclick="removeFromCart(${product.id})" class="text-xs text-red-400 hover:text-red-300 p-1" title="Премахни">
              <i class="fa-solid fa-trash"></i>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('cartTotalValue').textContent = `${total.toFixed(2)} €`;
  document.getElementById('cartSavingsValue').textContent = `${totalSavings.toFixed(2)} €`;
  footer.classList.remove('hidden');
}

function openCartDrawer() {
  updateCartUI();
  document.getElementById('cartDrawer').classList.remove('hidden');
}

function closeCartDrawer() {
  document.getElementById('cartDrawer').classList.add('hidden');
}

function quickOrderProduct(productId) {
  quickOrderProductId = productId;
  closeProductModal();
  openCheckoutModal(true);
}

function openCheckoutModal(isQuickOrder = false) {
  if (!isQuickOrder) {
    quickOrderProductId = null;
  }
  closeCartDrawer();

  const orderItems = getActiveOrderItems();
  if (orderItems.length === 0) {
    showToast('Няма избрани артикули за поръчка.', 'warning');
    return;
  }

  let total = 0;
  const summaryEl = document.getElementById('checkoutSummaryItems');
  summaryEl.innerHTML = orderItems.map(({ product, qty }) => {
    const linePrice = getActivePrice(product) * qty;
    total += linePrice;
    return `
      <div class="flex items-center justify-between gap-2">
        <span class="truncate font-semibold text-slate-200">${qty} × ${escapeHtml(product.title)}</span>
        <span class="font-bold text-white flex-shrink-0">${linePrice.toFixed(2)} €</span>
      </div>
    `;
  }).join('') + `
    <div class="border-t border-white/10 pt-2 mt-2 flex justify-between font-black text-sm text-white">
      <span>Обща сума:</span>
      <span class="text-emagOrange">${total.toFixed(2)} €</span>
    </div>
  `;

  document.getElementById('checkoutResult').classList.add('hidden');
  document.getElementById('checkoutModal').classList.remove('hidden');
}

function closeCheckoutModal() {
  document.getElementById('checkoutModal').classList.add('hidden');
}

function getActiveOrderItems() {
  if (quickOrderProductId !== null) {
    const p = products.find(item => item.id === quickOrderProductId);
    return p ? [{ product: p, qty: 1 }] : [];
  }
  return getCartDetailedItems();
}

async function handleCheckoutSubmit(e) {
  e.preventDefault();
  const orderItems = getActiveOrderItems();
  if (orderItems.length === 0) return;

  const name = document.getElementById('orderName').value.trim();
  const phone = document.getElementById('orderPhone').value.trim();
  const city = document.getElementById('orderCity').value.trim();

  const submitBtn = document.getElementById('checkoutSubmitBtn');
  const origBtnHtml = submitBtn ? submitBtn.innerHTML : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Изпращане на поръчката...';
  }

  let total = 0;
  const serializedItems = orderItems.map(({ product, qty }) => {
    const unit = getActivePrice(product);
    total += unit * qty;
    return {
      id: product.id,
      title: product.title,
      qty,
      price: Number(unit.toFixed(2)),
      itemNumber: product.itemNumber || ''
    };
  });

  const orderRecord = {
    id: Date.now(),
    createdAt: new Date().toISOString(),
    name,
    phone,
    city,
    status: 'нова',
    total: Number(total.toFixed(2)),
    items: serializedItems
  };

  const orderLink = getOrderUrl(orderRecord);
  lastGeneratedOrderLink = orderLink;

  // Записваме поръчката локално в сайта (вижда се в Админ панел -> Поръчки)
  saveLocalOrder(orderRecord);

  const summaryText = buildOrderSummaryText(orderRecord, orderLink);
  document.getElementById('generatedOrderText').value = summaryText;

  // Изпращаме поръчката директно в Discord
  const discordSent = await sendOrderToDiscord(orderRecord, orderLink);

  const statusBox = document.getElementById('checkoutEmailStatus');
  if (statusBox) {
    if (discordSent) {
      statusBox.className = 'bg-green-50 border border-green-200 text-green-800 rounded-xl p-3 text-xs font-semibold flex items-center gap-2';
      statusBox.innerHTML = '<i class="fa-solid fa-circle-check text-green-600 text-base"></i><span>Поръчката е записана и изпратена! Можете да я копирате по-долу:</span>';
    } else {
      statusBox.className = 'bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-3 text-xs font-semibold flex items-center gap-2';
      statusBox.innerHTML = '<i class="fa-solid fa-triangle-exclamation text-amber-600 text-base"></i><span>Поръчката е записана, но не можа да се изпрати автоматично. Копирайте я с бутона по-долу.</span>';
    }
  }

  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.innerHTML = origBtnHtml;
  }

  // Изчистваме количката, ако поръчката е от нея
  if (quickOrderProductId === null) {
    clearCart();
  }

  document.getElementById('checkoutResult').classList.remove('hidden');
  showToast(discordSent ? 'Поръчката е изпратена успешно!' : 'Поръчката е генерирана!', discordSent ? 'success' : 'warning');
}

async function sendOrderToDiscord(order, orderLink) {
  const workerBase = getWorkerBaseUrl();
  // Вариант 1 (защитен): през Cloudflare Worker (без видим Discord Webhook в кода)
  if (workerBase) {
    try {
      const response = await fetch(`${workerBase}/order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order, orderLink })
      });
      return response.ok;
    } catch (err) {
      console.warn('Грешка при връзка с Cloudflare Worker:', err);
      return false;
    }
  }

  // Вариант 2 (резервен): директен Discord Webhook
  if (!SHOP_CONFIG.discordWebhookUrl) return false;
  try {
    const itemsText = order.items
      .map((item, idx) => `${idx + 1}. **${item.title}** — ${item.qty} бр. × ${Number(item.price).toFixed(2)} €`)
      .join('\n')
      .slice(0, 1000);

    const payload = {
      username: SHOP_CONFIG.brandName,
      content: `🛒 **Направена е нова поръчка!**`,
      embeds: [
        {
          title: `Поръчка от ${order.name}`,
          url: orderLink,
          color: 0xff6600,
          fields: [
            { name: '👤 Клиент', value: order.name, inline: true },
            { name: '📞 Телефон', value: order.phone, inline: true },
            { name: '📍 Град', value: order.city, inline: true },
            { name: '📦 Поръчани артикули', value: itemsText || '—', inline: false },
            { name: '💰 Обща сума', value: `**${Number(order.total).toFixed(2)} €**`, inline: true },
            { name: '🔗 Директен линк', value: `[Отвори поръчката в сайта](${orderLink})`, inline: true }
          ],
          timestamp: order.createdAt
        }
      ]
    };

    const response = await fetch(SHOP_CONFIG.discordWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return response.ok;
  } catch (err) {
    console.warn('Грешка при изпращане към Discord:', err);
    return false;
  }
}

function buildOrderSummaryText(order, orderLink) {
  const lines = order.items.map((item, idx) => {
    return `${idx + 1}. ${item.title} — ${item.qty} бр. × ${Number(item.price).toFixed(2)} €`;
  });

  return [
    `Направена е нова поръчка: ${orderLink}`,
    '',
    'Поръчани артикули:',
    ...lines,
    `Общо: ${Number(order.total).toFixed(2)} €`,
    '',
    'Информация за клиента:',
    `Име и фамилия: ${order.name}`,
    `Телефон: ${order.phone}`,
    `Град: ${order.city}`
  ].join('\n');
}

async function sendOrderByEmail(order, orderLink, summaryText) {
  if (window.location.protocol === 'file:') {
    return false;
  }

  const fields = {
    _subject: `Нова поръчка от ${order.name} (${order.total.toFixed(2)} €) — ${SHOP_CONFIG.brandName}`,
    _template: 'box',
    _captcha: 'false',
    'Линк към поръчката': orderLink,
    'Поръчани артикули': order.items.map(i => `${i.qty} x ${i.title} (${Number(i.price).toFixed(2)} €)`).join(' | '),
    'Обща сума': `${order.total.toFixed(2)} €`,
    'Име и фамилия': order.name,
    'Телефон': order.phone,
    'Град': order.city,
    'Пълен текст': summaryText
  };

  try {
    const formData = new FormData();
    Object.entries(fields).forEach(([k, v]) => formData.append(k, v));

    const response = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(SHOP_CONFIG.orderEmail)}`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: formData
    });
    if (response.ok) {
      const data = await response.json().catch(() => ({}));
      if (data.success === true || data.success === 'true') {
        return true;
      }
    }
  } catch (err) {
    console.warn('AJAX изпращането не успя, преминаване към стандартен POST:', err);
  }

  // Резервен вариант без CORS: скрита форма към скрит iframe
  try {
    let iframe = document.getElementById('formsubmitHiddenFrame');
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = 'formsubmitHiddenFrame';
      iframe.name = 'formsubmitHiddenFrame';
      iframe.style.display = 'none';
      document.body.appendChild(iframe);
    }

    const form = document.createElement('form');
    form.method = 'POST';
    form.action = `https://formsubmit.co/${encodeURIComponent(SHOP_CONFIG.orderEmail)}`;
    form.target = 'formsubmitHiddenFrame';
    form.style.display = 'none';

    Object.entries(fields).forEach(([k, v]) => {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = k;
      input.value = v;
      form.appendChild(input);
    });

    document.body.appendChild(form);
    form.submit();
    setTimeout(() => form.remove(), 2000);
    return true;
  } catch (err) {
    console.warn('Грешка при резервното изпращане:', err);
    return false;
  }
}

async function copyOrderText() {
  const txt = document.getElementById('generatedOrderText').value;
  const ok = await copyToClipboard(txt);
  if (ok) {
    showToast('Поръчката е копирана!', 'success');
  }
}

async function copyOrderLink() {
  if (!lastGeneratedOrderLink) return;
  const ok = await copyToClipboard(lastGeneratedOrderLink);
  if (ok) {
    showToast('Линкът към поръчката е копиран!', 'success');
  }
}

/* --------------------------------------------------------------------------
   Кодиране, записване и преглед на поръчките в сайта (?order=...)
   -------------------------------------------------------------------------- */

function encodeOrderPayload(order) {
  const compact = {
    v: 1,
    id: order.id,
    t: order.createdAt,
    n: order.name,
    p: order.phone,
    c: order.city,
    i: order.items.map(item => [item.id, item.qty, item.price, item.title])
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeOrderPayload(encoded) {
  try {
    let b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const data = JSON.parse(json);
    if (!data || !Array.isArray(data.i)) return null;

    const items = data.i.map(entry => {
      const prodId = Number(entry[0]);
      const qty = Number(entry[1]) || 1;
      const savedPrice = Number(entry[2]) || 0;
      const savedTitle = entry[3] || '';
      const product = products.find(p => p.id === prodId);
      return {
        id: prodId,
        qty,
        price: savedPrice || (product ? getActivePrice(product) : 0),
        title: (product && product.title) || savedTitle || `Артикул #${prodId}`,
        itemNumber: product ? (product.itemNumber || '') : ''
      };
    });

    const total = items.reduce((sum, it) => sum + it.price * it.qty, 0);
    return {
      id: data.id || Date.now(),
      createdAt: data.t || new Date().toISOString(),
      name: data.n || '',
      phone: data.p || '',
      city: data.c || '',
      total: Number(total.toFixed(2)),
      items
    };
  } catch (err) {
    console.warn('Невалиден код за поръчка:', err);
    return null;
  }
}

function getOrderUrl(order) {
  const token = encodeOrderPayload(order);
  if (window.location.protocol === 'file:') {
    const base = window.location.href.split('#')[0].split('?')[0];
    return `${base}#order=${token}`;
  }
  const url = new URL(window.location.href);
  url.search = '';
  url.searchParams.set('order', token);
  url.hash = '';
  return url.toString();
}

function getOrderDataFromLocation() {
  const params = new URLSearchParams(window.location.search);
  const queryOrder = params.get('order');
  if (queryOrder) {
    return decodeOrderPayload(queryOrder);
  }
  const hashMatch = window.location.hash.match(/^#order=([A-Za-z0-9\-_]+)$/);
  if (hashMatch) {
    return decodeOrderPayload(hashMatch[1]);
  }
  return null;
}

function openSharedOrderIfPresent() {
  const orderData = getOrderDataFromLocation();
  if (orderData) {
    openOrderViewModal(orderData, false);
  }
}

function loadLocalOrders() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.orders);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveLocalOrder(order) {
  const orders = loadLocalOrders();
  orders.unshift(order);
  try {
    localStorage.setItem(STORAGE_KEYS.orders, JSON.stringify(orders));
  } catch (_) {}
  if (typeof updateAdminOrdersBadge === 'function') {
    updateAdminOrdersBadge();
  }
  if (typeof renderAdminOrdersList === 'function' && isAdminLoggedIn) {
    renderAdminOrdersList();
  }
}

function openOrderViewModal(order, updateUrl = false) {
  if (!order) return;
  activeOrderViewData = order;

  const dateEl = document.getElementById('orderViewDate');
  const itemsEl = document.getElementById('orderViewItems');
  const customerEl = document.getElementById('orderViewCustomer');

  const formattedDate = order.createdAt
    ? new Date(order.createdAt).toLocaleString('bg-BG')
    : '';
  if (dateEl) dateEl.textContent = formattedDate ? `Дата: ${formattedDate}` : '';

  let total = 0;
  itemsEl.innerHTML = order.items.map(item => {
    const product = products.find(p => p.id === item.id);
    const img = product && product.images && product.images[0] ? getImageUrl(product.images[0]) : '';
    const lineTotal = item.price * item.qty;
    total += lineTotal;

    return `
      <div class="flex items-center gap-3 bg-white/5 border border-white/10 rounded-xl p-3">
        ${img
          ? `<img src="${escapeHtml(img)}" onclick="closeOrderViewModal(); openProductModal(${item.id})" class="w-16 h-16 object-contain rounded-lg cursor-pointer bg-white/95 p-1 flex-shrink-0">`
          : `<div class="w-16 h-16 rounded-lg bg-white/10 flex items-center justify-center text-slate-400 flex-shrink-0"><i class="fa-solid fa-box"></i></div>`
        }
        <div class="flex-1 min-w-0">
          <div ${product ? `onclick="closeOrderViewModal(); openProductModal(${item.id})"` : ''} class="font-bold text-sm text-white ${product ? 'cursor-pointer hover:text-sky-300' : ''}">
            ${escapeHtml(item.title)}
          </div>
          <div class="text-xs text-slate-400 mt-0.5 flex flex-wrap gap-x-3">
            <span>Количество: <b class="text-slate-200">${item.qty}</b></span>
            <span>Цена: <b class="text-slate-200">${Number(item.price).toFixed(2)} €</b></span>
            ${isAdminLoggedIn && (item.itemNumber || (product && product.itemNumber))
              ? `<span>№: <b class="text-amber-300">${escapeHtml(item.itemNumber || product.itemNumber)}</b></span>`
              : ''
            }
          </div>
        </div>
        <div class="text-right font-black text-sm text-emagOrange flex-shrink-0">
          ${lineTotal.toFixed(2)} €
        </div>
      </div>
    `;
  }).join('') + `
    <div class="bg-emagBlue/25 border border-blue-400/30 text-white rounded-xl px-4 py-3 flex items-center justify-between font-black text-base">
      <span>Обща сума на поръчката:</span>
      <span>${total.toFixed(2)} €</span>
    </div>
  `;

  customerEl.innerHTML = `
    <div class="bg-white/5 border border-white/10 rounded-xl p-3">
      <div class="text-[11px] text-slate-400 font-semibold">Име и фамилия</div>
      <div class="font-bold text-white mt-0.5">${escapeHtml(order.name)}</div>
    </div>
    <div class="bg-white/5 border border-white/10 rounded-xl p-3">
      <div class="text-[11px] text-slate-400 font-semibold">Телефон</div>
      <a href="tel:${escapeHtml(order.phone)}" class="font-bold text-sky-400 hover:underline mt-0.5 block">${escapeHtml(order.phone)}</a>
    </div>
    <div class="bg-white/5 border border-white/10 rounded-xl p-3">
      <div class="text-[11px] text-slate-400 font-semibold">Град</div>
      <div class="font-bold text-white mt-0.5">${escapeHtml(order.city)}</div>
    </div>
  `;

  const markSoldBtn = document.getElementById('orderViewMarkSoldBtn');
  if (markSoldBtn) {
    const hasUnsold = order.items.some(item => {
      const p = products.find(pr => pr.id === item.id);
      return p && getStockStatus(p) !== 'продаден';
    });
    markSoldBtn.classList.toggle('hidden', !isAdminLoggedIn || !hasUnsold);
  }

  document.getElementById('orderViewModal').classList.remove('hidden');
  document.title = `Поръчка от ${order.name} — ${SHOP_CONFIG.brandName}`;

  if (updateUrl && window.location.protocol !== 'file:') {
    history.pushState({ orderView: true }, '', getOrderUrl(order));
  }
}

async function markActiveOrderAsSold() {
  if (!isAdminLoggedIn || !activeOrderViewData) return;

  let changedCount = 0;
  activeOrderViewData.items.forEach(item => {
    const product = products.find(p => p.id === item.id);
    if (product && getStockStatus(product) !== 'продаден') {
      product.stockStatus = 'продаден';
      product.sold = true;
      changedCount += 1;
    }
  });

  // Отбелязваме и локалната поръчка като изпълнена, ако съществува
  const localOrders = loadLocalOrders();
  const matching = localOrders.find(o => o.id === activeOrderViewData.id);
  if (matching) {
    matching.status = 'изпълнена';
    try {
      localStorage.setItem(STORAGE_KEYS.orders, JSON.stringify(localOrders));
    } catch (_) {}
  }

  if (changedCount === 0) {
    showToast('Всички артикули от поръчката вече са маркирани като продадени.', 'info');
    return;
  }

  if (typeof refreshAfterAdminChange === 'function') {
    refreshAfterAdminChange();
  }
  openOrderViewModal(activeOrderViewData, false);
  showToast(`Маркирани са ${changedCount} артикула като продадени!`, 'success');

  if (typeof getStoredGithubToken === 'function' && getStoredGithubToken() && typeof manualSyncGitHub === 'function') {
    if (confirm(`Маркирани са ${changedCount} артикула като продадени. Искате ли веднага да ги качите в GitHub?`)) {
      await manualSyncGitHub();
    }
  }
}

function closeOrderViewModal() {
  document.getElementById('orderViewModal').classList.add('hidden');
  document.title = SHOP_CONFIG.defaultTitle;
  if (window.location.protocol === 'file:') {
    if (window.location.hash.startsWith('#order=')) {
      history.replaceState({}, '', window.location.href.split('#')[0]);
    }
    return;
  }
  const url = new URL(window.location.href);
  if (url.searchParams.has('order')) {
    url.searchParams.delete('order');
    history.replaceState({}, '', url.toString());
  }
}

async function copyCurrentOrderView() {
  if (!activeOrderViewData) return;
  const link = getOrderUrl(activeOrderViewData);
  const txt = buildOrderSummaryText(activeOrderViewData, link);
  const ok = await copyToClipboard(txt);
  if (ok) {
    showToast('Поръчката е копирана!', 'success');
  }
}
