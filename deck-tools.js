/* Shared deck ordering and live category totals. Never sorts gameplay hands. */
window.DeckTools = (() => {
  const labels = { group: 'グループ', attribute: '属性', genre: 'ジャンル' };
  const compareText = (a, b) => String(a || '').localeCompare(String(b || ''), 'ja', { numeric: true });
  const abilityOrder=['加護','根性','反撃','貫通','魅了','祝福','追撃','吸血','祝詞','手品','いたずら','渾身の一撃','速攻','護衛','逆流','帰宅','総大将','毒','解毒','スレイヤー','崩壊','起死回生','ワイドレンジ','爆弾','猪突猛進','被虐','抹消','蘇生','バリア','同族嫌悪', '下剋上', '敵討ち', '模倣','最終兵器','結界','挑発','呪子','超再生','回避','アイドルマスター'];
  function order(items, mode = 'group:asc') {
    const [raw,direction='asc']=mode.split(':');const kind=raw==='newest'||raw==='oldest'?'created':raw;const sign=raw==='newest'||direction==='desc'?-1:1;
    const time=c=>Date.parse(c.created_at)||0;const fallback=(a,b)=>time(a)-time(b)||compareText(a.id,b.id);
    const category=kind.replace('_count','');const abilityNames=c=>[c.duel_ability,c.duel_ability2,c.duel_ability3,c.duel_ability4].filter(Boolean);const key=c=>category==='ability'?(abilityNames(c)[0]||''):c[`${category}_id`]||c[`${category}_name`]||'';
    const counts=new Map();for(const c of items){if(category==='ability'){for(const name of abilityNames(c))counts.set(name,(counts.get(name)||0)+1);}else counts.set(key(c),(counts.get(key(c))||0)+1);}
    const originalIndex=new Map(items.map((item,index)=>[item.id,index]));
    return [...items].sort((a,b)=>{let d=0;if(kind==='attack')d=(Number(b.duel_at??b.attack??5)-Number(a.duel_at??a.attack??5));else if(kind==='defense')d=(Number(b.duel_df??b.defense??5)-Number(a.duel_df??a.defense??5));else if(kind==='hp')d=(Number(b.duel_hp??b.hp??5)-Number(a.duel_hp??a.hp??5));else if(kind.endsWith('_count'))d=counts.get(key(a))-counts.get(key(b))||compareText(key(a),key(b));else if(kind==='group')d=(a.group_order??10)-(b.group_order??10);else if(kind==='attribute'||kind==='genre')d=compareText(a[`${kind}_name`],b[`${kind}_name`]);else if(kind==='ability')d=(abilityOrder.indexOf(key(a))<0?999:abilityOrder.indexOf(key(a)))-(abilityOrder.indexOf(key(b))<0?999:abilityOrder.indexOf(key(b)));else d=time(a)-time(b);return (kind==='attack'||kind==='defense'||kind==='hp')?(d||originalIndex.get(a.id)-originalIndex.get(b.id)):(sign*d||fallback(a,b));});
  }
  function totals(items, taxonomy = {}) {
    const result = {};
    for (const kind of Object.keys(labels)) {
      const noneId = kind === 'group' ? 'unclassified' : '';
      const noneName = kind === 'attribute' ? '属性なし' : '未分類';
      const rows = new Map((taxonomy[kind] || []).map(t => [t.id, { id: t.id, name: t.name, count: 0 }]));
      if (!rows.has(noneId)) rows.set(noneId, { id: noneId, name: noneName, count: 0 });
      for (const card of items) {
        const id = card[`${kind}_id`] || noneId;
        if (!rows.has(id)) rows.set(id, { id, name: card[`${kind}_name`] || noneName, count: 0 });
        rows.get(id).count++;
      }
      result[kind] = [...rows.values()];
    }
    const abilities = new Map(abilityOrder.map(name => [name, { id: name, name, count: 0 }]));
    const unset = { id: '', name: '固有能力なし', count: 0 };
    for (const card of items) {
      const names = [card.duel_ability, card.duel_ability2, card.duel_ability3, card.duel_ability4].filter(Boolean);
      if (!names.length) unset.count++;
      for (const name of names) {
        if (!abilities.has(name)) abilities.set(name, { id: name, name, count: 0 });
        abilities.get(name).count++;
      }
    }
    result.ability = [...abilities.values(), unset];
    return result;
  }
  function mount(container, getItems, getTaxonomy, onSort) {
    let mode = 'group:asc';
    const buttons = [];
    container.className = 'deck-toolbar';
    const count = document.createElement('button'); count.className = 'secondary'; count.textContent = '分類ごとの枚数';
    container.append(count);
    const sortButton=document.createElement('button');sortButton.className='secondary';sortButton.textContent='並べ替え：グループ順・昇順';container.append(sortButton);
    const sortDialog=document.createElement('dialog');sortDialog.className='counts-dialog sort-dialog';sortDialog.setAttribute('aria-label','並べ替え');
    const h=document.createElement('h2');h.textContent='並べ替え';const sort=document.createElement('select');sort.setAttribute('aria-label','並べ替え項目');
    for(const [value,label] of [['created','登録日時'],['group','グループ順'],['attribute','属性順'],['attribute_count','属性の枚数順'],['genre','ジャンル順'],['genre_count','ジャンルの枚数順'],['ability','固有能力順（登録順）'],['ability_count','固有能力の枚数順'],['attack','攻撃力が高い順'],['defense','防御力が高い順'],['hp','HPが高い順']]){const o=document.createElement('option');o.value=value;o.textContent=label;sort.append(o);}
    sort.value='group';
    const direction=document.createElement('select');direction.setAttribute('aria-label','並び方向');for(const [v,l]of [['asc','昇順（古い・少ない順）'],['desc','降順（新しい・多い順）']]){const o=document.createElement('option');o.value=v;o.textContent=l;direction.append(o);}
    const note=document.createElement('p');note.textContent='攻撃力・防御力・HPは高い順で表示し、同じ数値のカードは現在の並び順を維持します。';
    const apply=document.createElement('button');apply.textContent='適用';apply.onclick=()=>{mode=sort.value+':'+direction.value;sortButton.textContent=`並べ替え：${sort.selectedOptions[0].textContent}・${direction.value==='asc'?'昇順':'降順'}`;sortDialog.close();onSort(mode);};
    const cancel=document.createElement('button');cancel.textContent='閉じる';cancel.className='secondary';cancel.onclick=()=>sortDialog.close();sortDialog.append(h,sort,direction,note,apply,cancel);document.body.append(sortDialog);sortButton.onclick=()=>sortDialog.showModal();
    const dialog = document.createElement('dialog'); dialog.className = 'counts-dialog category-counts-dialog';
    dialog.setAttribute('aria-label', '分類ごとの枚数');
    const heading = document.createElement('h2'); heading.textContent = '分類ごとの枚数';
    const close = document.createElement('button'); close.textContent = '閉じる'; close.className = 'secondary'; close.onclick = () => dialog.close();
    const body = document.createElement('div'); body.className = 'help-body';
    dialog.append(heading, close, body); document.body.append(dialog);
    function update() {
      body.replaceChildren();
      const items = getItems();
      const total = document.createElement('p'); total.textContent = `共有デッキ：${items.length}枚`; body.append(total);
      for (const [kind, rows] of Object.entries(totals(items, getTaxonomy()))) {
        const label = kind === 'ability' ? '固有能力' : labels[kind];
        const h = document.createElement('h3'); h.textContent = label; body.append(h);
        const table = document.createElement('table');
        const head = document.createElement('thead'); const row = document.createElement('tr');
        for (const name of [label, '枚数']) { const cell = document.createElement('th'); cell.textContent = name; row.append(cell); }
        head.append(row); table.append(head);
        const tbody = document.createElement('tbody');
        for (const item of rows) { const tr = document.createElement('tr'); for (const text of [item.name, `${item.count}枚`]) { const td = document.createElement('td'); td.textContent = text; tr.append(td); } tbody.append(tr); }
        table.append(tbody); body.append(table);
      }
    }
    count.onclick = () => { update(); dialog.showModal(); close.focus(); };
    return { get mode() { return mode; }, refresh() { if (dialog.open) update(); } };
  }
  function confirmDeletion(card, imageUrl) {
    const dialog = document.createElement('dialog'); dialog.className = 'confirm-dialog'; dialog.setAttribute('aria-label', 'この画像を削除しますか？');
    const heading = document.createElement('h2'); heading.textContent = 'この画像を削除しますか？';
    const text = document.createElement('p'); text.textContent = `「${CardUI.name(card)}」を全員の共有デッキから外します。削除後に「元に戻す」こともできます。`;
    const image = CardUI.image(card, imageUrl); image.classList.add('delete-preview');
    const actions = document.createElement('div'); actions.className = 'actions';
    const cancel = document.createElement('button'); cancel.className = 'secondary'; cancel.textContent = 'キャンセル';
    const confirm = document.createElement('button'); confirm.className = 'danger'; confirm.textContent = '削除する';
    actions.append(cancel, confirm); dialog.append(heading, text, image, actions); document.body.append(dialog);
    return new Promise(resolve => {
      let accepted = false;
      cancel.onclick = () => dialog.close(); confirm.onclick = () => { accepted = true; dialog.close(); };
      dialog.addEventListener('close', () => { dialog.remove(); resolve(accepted); }, { once: true });
      dialog.showModal(); cancel.focus();
    });
  }
  return { order, totals, mount, confirmDeletion };
})();
