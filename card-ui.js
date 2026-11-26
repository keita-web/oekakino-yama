/* Shared card rendering: categories never tint or distort the original image. */
window.CardUI = (() => {
  const name = card => card.display_name?.trim() || '名前未設定';
  const color = (value, fallback = '#e4e7ef') => /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
  function decorate(el, card) {
    el.querySelector('.card-badges')?.remove();
    el.querySelector('.attribute-badge')?.remove();
    el.classList.add('catalog-card');
    el.style.setProperty('--attribute-color', color(card.attribute_color));
    el.style.setProperty('--attribute-wash', `${color(card.attribute_color, '#ffffff')}30`);
    const badges = document.createElement('div'); badges.className = 'card-badges';
    for (const [name, shade] of [[card.genre_name, card.genre_color], [card.group_name || '未分類', card.group_color || '#757575']]) {
      if (!name) continue;
      const badge = document.createElement('span'); badge.className = 'card-badge';
      badge.textContent = name; badge.style.color = color(shade, '#757575'); badges.append(badge);
    }
    el.append(badges);
    attribute(el, card);
  }
  function attribute(el, card) {
    el.querySelector('.attribute-badge')?.remove();
    if (card.attribute_name) {
      const attribute = document.createElement('span'); attribute.className = 'attribute-badge';
      attribute.textContent = card.attribute_name; attribute.setAttribute('aria-label', `属性：${card.attribute_name}`);
      attribute.style.borderColor = color(card.attribute_color); el.append(attribute);
    }
  }
  function image(card, url) {
    const frame = document.createElement('div'); frame.className = 'card-image-frame';
    const img = document.createElement('img'); img.src = url; img.alt = name(card); img.loading = 'lazy';
    img.addEventListener('load', () => { frame.classList.toggle('landscape', img.naturalWidth > img.naturalHeight); });
    frame.append(img); return frame;
  }
  return { decorate, image, color, name, attribute };
})();
