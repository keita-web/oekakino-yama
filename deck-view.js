/* Read-only card and assigned-deck detail dialogs shared by public/admin screens. */
window.DeckView = (() => {
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  };
  function makeDialog(title, className = 'deck-view-dialog') {
    const dialog = el('dialog', undefined, className);
    dialog.setAttribute('aria-label', title);
    const header = el('div', undefined, 'section-head');
    header.append(el('h2', title));
    const close = el('button', '閉じる', 'secondary');
    close.type = 'button';
    close.onclick = () => dialog.close();
    header.append(close);
    dialog.append(header);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    return dialog;
  }
  function showCardDetail(card, imageUrl, races = []) {
    const dialog = makeDialog('カード詳細', 'deck-view-dialog card-catalog-detail');
    const layout = el('div', undefined, 'deck-view-card-layout');
    const visual = el('div', undefined, 'deck-view-card-visual');
    const img = el('img'); img.src = imageUrl; img.alt = CardUI.name(card); img.loading = 'lazy';
    visual.append(img);
    const info = el('div', undefined, 'deck-view-card-info');
    info.append(el('h3', CardUI.name(card)));
    const classifications = [
      `グループ：${card.group_name || '未分類'}`,
      `属性：${card.attribute_name || '未設定'}`,
      `ジャンル：${card.genre_name || '未分類'}`
    ];
    info.append(el('p', classifications.join('／'), 'deck-view-classifications'));
    const raceIds = Array.isArray(card.race_ids) ? card.race_ids : [];
    const raceNames = raceIds.map(id => races.find(race => race.id === id)?.name).filter(Boolean);
    info.append(el('p', `種族：${raceNames.length ? raceNames.join('・') : '未設定'}`, 'deck-view-races'));
    const stats = el('div', undefined, 'deck-view-stats');
    for (const [key, label] of [['duel_at', 'AT'], ['duel_df', 'DF'], ['duel_hp', 'HP']]) {
      const value = Number(card[key] ?? 5);
      stats.append(el('span', `${label} ${value}`, `stat-chip stat-${label.toLowerCase()}`));
    }
    if (stats.childElementCount) info.append(stats);
    const abilityNames = [card.duel_ability, card.duel_ability2, card.duel_ability3, card.duel_ability4].filter(Boolean);
    const abilitySection = el('section', undefined, 'deck-view-description-section');
    abilitySection.append(el('h4', '固有能力'));
    if (abilityNames.length) {
      for (const name of abilityNames) {
        abilitySection.append(el('strong', name));
        const description = window.DuelUI?.abilities?.[name];
        if (description) abilitySection.append(el('p', description));
      }
    } else abilitySection.append(el('p', '固有能力はありません。'));
    info.append(abilitySection);
    const attributeDescription = window.DuelUI?.attributes?.[card.attribute_name];
    if (attributeDescription) {
      const section = el('section', undefined, 'deck-view-description-section');
      section.append(el('h4', `属性能力：${card.attribute_name}`), el('p', attributeDescription));
      info.append(section);
    }
    const description = el('section', undefined, 'deck-view-description-section');
    description.append(el('h4', '説明テキスト'), el('p', card.duel_description || '説明はありません。'));
    info.append(description);
    layout.append(visual, info);
    dialog.append(layout);
    dialog.showModal();
    return dialog;
  }
  function showDeckDetail(deck, cards, quantities, imageUrl, races = []) {
    const rows = cards.map(card => ({ card, quantity: Math.max(1, Number(quantities.get(card.id) || 1)) }));
    const total = rows.reduce((sum, row) => sum + row.quantity, 0);
    const dialog = makeDialog(`デッキ詳細：${deck.name}`, 'deck-view-dialog deck-content-dialog');
    dialog.append(el('p', `収録枚数：${total}枚（カード種類：${rows.length}種）`, 'deck-view-total'));
    const grid = el('div', undefined, 'deck-view-card-grid');
    if (!rows.length) grid.append(el('p', 'このデッキにはカードが登録されていません。', 'muted'));
    for (const { card, quantity } of rows) {
      const tile = el('article', undefined, 'deck-view-card-tile');
      const img = el('img'); img.src = imageUrl(card.storage_path); img.alt = CardUI.name(card); img.loading = 'lazy';
      const name = el('strong', CardUI.name(card));
      const count = el('span', `${quantity}枚`, 'deck-view-quantity');
      const detail = el('button', 'カード詳細', 'secondary'); detail.type = 'button';
      detail.onclick = () => showCardDetail(card, imageUrl(card.storage_path), races);
      tile.append(img, name, count, detail); grid.append(tile);
    }
    dialog.append(grid);
    dialog.showModal();
    return dialog;
  }
  return { showCardDetail, showDeckDetail };
})();
