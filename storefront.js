// These public catalog photos also ship with the storefront as outage backups.
const catalogBackupIds = new Set([
    '11RNqfORlnj0iOuheBaYXLSLCnLSb20v3',
    '19KFAmTagNXheIM00bhcCEUsKcTau7kFv',
    '1TgVw74p-b4rDxWoJEVZhIqlUuaLHrO-U',
    '1XP4WFqBHu_-lQgvop2KnJ5OBRxBSlePa',
    '1hlSEdEnhMLYlYLbJGMlY5xWJyZKhQ1oQ'
]);
const imagePlaceholder = 'images/image-unavailable.svg';

function driveFile(source) {
    const validId = /^[\w-]+$/;
    if (/^[\w-]{20,}$/.test(source)) return { id: source, key: '' };
    let url;
    try {
        if (/^(?:drive\.google\.com|docs\.google\.com|lh3\.googleusercontent\.com)\//i.test(source)) {
            url = new URL('https://' + source);
        } else if (/^\/?(?:uc|open|thumbnail)\?/.test(source)) {
            url = new URL(source, 'https://drive.google.com/');
        } else {
            url = new URL(source, document.baseURI);
        }
    } catch {
        return null;
    }
    if (!['drive.google.com', 'drive.usercontent.google.com', 'docs.google.com',
        'lh3.googleusercontent.com'].includes(url.hostname)) return null;
    const id = url.searchParams.get('id') || url.pathname.match(/\/d\/([\w-]+)(?:[=/]|$)/)?.[1];
    return id && validId.test(id) ? { id, key: url.searchParams.get('resourcekey') || '' } : null;
}

function driveSources({ id, key }) {
    const suffix = key ? '&resourcekey=' + encodeURIComponent(key) : '';
    const thumbnail = 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1200' + suffix;
    const direct = 'https://lh3.googleusercontent.com/d/' + id + '=w1200'
        + (key ? '?resourcekey=' + encodeURIComponent(key) : '');
    const sources = key ? [thumbnail, direct] : [direct, thumbnail];
    if (catalogBackupIds.has(id)) sources.push('images/catalog/' + id + '.webp');
    return sources;
}

function getDriveImageUrl(value) {
    const source = typeof value === 'string' ? value.trim() : '';
    if (!source || /^https?:\/\/via\.placeholder\.com\//i.test(source)) return imagePlaceholder;
    const file = driveFile(source);
    if (file) return driveSources(file)[0];
    if (/^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z\d+/=]+$/i.test(source)) return source;
    try {
        const url = new URL(source, document.baseURI);
        if (['http:', 'https:'].includes(url.protocol) ||
            (location.protocol === 'file:' && url.protocol === 'file:')) return url.href;
    } catch { /* Empty or malformed image field. */ }
    return imagePlaceholder;
}

function catalogCover(row) {
    const firstPhoto = row.slice(6, 16).find(field => field && field.trim());
    return getDriveImageUrl(firstPhoto);
}

function isPublicProduct(row) {
    // Older sheets have no visibility column. The admin writes Yes/No for newer rows.
    return row.length >= 7 && row[3] && !/^(no|false|draft)$/i.test((row[18] || '').trim());
}

// A failed request advances exactly one step. Reusing a gallery image element
// for another file starts that file's own chain automatically.
document.addEventListener('error', event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-store-image')) return;
    const failed = img.src;
    const placeholder = new URL(imagePlaceholder, document.baseURI).href;
    if (failed === placeholder) return;
    const file = driveFile(failed);
    const sources = file ? driveSources(file) : [];
    const index = sources.findIndex(source => new URL(source, document.baseURI).href === failed);
    img.src = sources[index + 1] || placeholder;
}, true);

function escapeStoreText(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;')
        .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;');
}

function updateStoreMetadata(title, description, url) {
    document.title = title;
    document.querySelector('meta[name="description"]').content = description;
    document.querySelector('meta[property="og:title"]').content = title;
    document.querySelector('meta[property="og:description"]').content = description;
    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
        canonical = document.createElement('link');
        canonical.rel = 'canonical';
        document.head.append(canonical);
    }
    canonical.href = url;
    let shareUrl = document.querySelector('meta[property="og:url"]');
    if (!shareUrl) {
        shareUrl = document.createElement('meta');
        shareUrl.setAttribute('property', 'og:url');
        document.head.append(shareUrl);
    }
    shareUrl.content = url;
}

function updateProductMetadata(row, images, variants, isAvailable) {
    const name = row[3].trim();
    const url = 'https://misspiumi.com/product-details.html?id=' + encodeURIComponent(row[0]);
    const description = (row[4] || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
        || 'View sizes, prices and ordering details for ' + name + ' from miss piumi.';
    const snippet = description.length <= 160 ? description : description.slice(0, 157).trimEnd() + '…';
    const category = (row[2] || '').trim();
    const title = category && !name.toLowerCase().includes(category.toLowerCase())
        ? name + ' · ' + category : name;
    updateStoreMetadata(title + ' | miss piumi', snippet, url);
    const product = {
        '@context': 'https://schema.org', '@type': 'Product', url, name,
        sku: row[0], category: row[2], description,
        brand: { '@type': 'Brand', name: 'miss piumi' }
    };
    const photos = images.filter(image => image !== imagePlaceholder && /^https?:/.test(image));
    if (photos.length) {
        product.image = photos;
        document.querySelector('meta[property="og:image"]').content = photos[0];
    }
    const offers = [];
    for (const variant of variants) {
        const price = Number(variant.offer_price || variant.price);
        if (!(price > 0 && Number.isFinite(price))) continue;
        offers.push({
            '@type': 'Offer', url, price, priceCurrency: 'LKR', name: variant.qty || name,
            availability: 'https://schema.org/' + (isAvailable ? 'InStock' : 'OutOfStock')
        });
    }
    if (offers.length) product.offers = offers;
    const schema = document.createElement('script');
    schema.type = 'application/ld+json';
    schema.textContent = JSON.stringify(product);
    document.head.append(schema);
}

document.addEventListener('DOMContentLoaded', () => {
    const videos = document.querySelectorAll('video[data-scroll-video]');
    if (!videos.length) return;
    function play(video) {
        const source = video.querySelector('source[data-src]');
        if (source) {
            source.src = source.dataset.src;
            source.removeAttribute('data-src');
            video.load();
        }
        video.play().catch(() => {});
    }
    if (!('IntersectionObserver' in window)) {
        videos.forEach(play);
        return;
    }
    const observer = new IntersectionObserver(entries => {
        for (const { target, isIntersecting } of entries) {
            if (isIntersecting) play(target);
            else target.pause();
        }
    }, { rootMargin: '150px' });
    videos.forEach(video => observer.observe(video));
});

document.addEventListener('DOMContentLoaded', () => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let layer, button, timer;
    let paused = false;
    try { paused = localStorage.getItem('misspiumi_snow_paused') === 'true'; } catch {}

    function refresh() {
        clearTimeout(timer);
        const now = new Date();
        const december = now.getMonth() === 11;
        if (december && !motion.matches) {
            if (!layer) {
                layer = document.createElement('div');
                layer.className = 'december-snow';
                layer.setAttribute('aria-hidden', 'true');
                const count = window.innerWidth < 640 ? 14 : 24;
                for (let i = 0; i < count; i++) {
                    const flake = document.createElement('span');
                    flake.textContent = i % 4 === 0 ? '❄' : '•';
                    flake.style.left = (i + Math.random()) * 100 / count + '%';
                    flake.style.fontSize = (8 + Math.random() * 9) + 'px';
                    flake.style.animationDuration = (9 + Math.random() * 9) + 's';
                    flake.style.animationDelay = -(Math.random() * 18) + 's';
                    layer.append(flake);
                }
                document.body.append(layer);
                button = document.createElement('button');
                button.type = 'button';
                button.className = 'snow-control';
                button.addEventListener('click', () => {
                    paused = !paused;
                    try { localStorage.setItem('misspiumi_snow_paused', String(paused)); } catch {}
                    refresh();
                });
                (document.querySelector('footer') || document.body).append(button);
            }
            layer.hidden = paused || document.hidden;
            button.textContent = paused ? 'Show snowfall' : 'Hide snowfall';
        } else if (layer) {
            layer.remove();
            button.remove();
            layer = button = null;
        }
        // Re-evaluate at local midnight, including on pages left open over New Year.
        const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        timer = setTimeout(refresh, midnight - now + 50);
    }
    motion.addEventListener('change', refresh);
    document.addEventListener('visibilitychange', refresh);
    refresh();
});
