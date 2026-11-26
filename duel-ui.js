window.DuelUI=(()=>{
 const abilities={"加護": "攻撃を受けた際10%で攻撃ダメージを0にする。", "根性": "破壊されるとき20%でHP1で生存。", "反撃": "1以上の攻撃ダメージを受けて生存した場合、攻撃カードに2ダメージ。連鎖しない。", "貫通": "攻撃対象のDFを無視。", "魅了": "1以上の攻撃ダメージを受けて生存した場合、攻撃カードを魅了。", "祝福": "自分のターン開始時80%で、ランダムな味方1枚のATをそのターン+2。重複する。", "追撃": "HPが減った対象へ攻撃するとAT+2。", "吸血": "攻撃成功時、反撃より前にHP2回復。", "祝詞": "バトルゾーン上限+1。失われて超過したら最後に召喚した順に墓地へ。撃破数は増えない。", "手品": "攻撃成功時1枚ドロー。手札7枚以上では引かない。", "いたずら": "攻撃成功時70%で、ランダムな相手手札1枚を墓地へ。撃破数なし。", "渾身の一撃": "攻撃時30%で属性・ジャンル計算後のATを1.5倍（切り捨て）。", "速攻": "召喚酔いを無視。", "護衛": "ブロッカー。相手の攻撃対象をこのカードに変更できる。", "逆流": "攻撃成功時、生存した対象を相手の手札へ戻すか選択。手札上限を超えて戻せる。残りHPを引き継ぎ、元の持ち主の次のターン終了まで再召喚できない。状態・一時効果は解除。", "帰宅": "墓地に入るとき、即座に墓地ではなく手札へ戻る。手札上限を超えて戻せる。撃破数は通常通り。", "総大将": "自分の墓地枚数×2をATに加算。", "毒": "攻撃成功時、生存した対象に毒を付与。", "解毒": "ターン開始時、味方全員の毒・魅了・寝落ちを解除。スタンは解除しない。", "スレイヤー": "破壊時40%で原因カードを道連れにする。道連れによる撃破数は増えない。原因カードが場にいなければ不発。", "崩壊": "1以上の攻撃ダメージを与え、生存した対象を5%でHPに関係なく破壊。自分は破壊しない。根性・帰宅は通常どおり。", "起死回生": "現在HPが最大HPの25%以下の間、属性・ジャンル倍率の後でAT2倍。例：最大HP20ならHP5以下。", "ワイドレンジ": "1回の攻撃で異なる敵を最大2体選択。2体分のダメージを先に確定し、回復・反撃等を処理。各対象をブロックでき、同じブロッカーで両方を受けてもよい。", "爆弾": "破壊時、相手の場の全カードに1ダメージ。これによる破壊は撃破数に加算。連鎖も処理する。", "猪突猛進": "攻撃時、ブロッカーによる対象変更を受けない。", "被虐": "最大HP−現在HP（現在の累積ダメージ）をATに加算。回復すると加算量も減る。", "抹消": "毎ターン開始時80%で、相手の場からランダムな1枚の一時AT+・固有能力・属性能力をそのターン無効にする。相手のターンにも発動。属性・ジャンルの一致倍率は残る。", "蘇生": "自分の偶数ターン（2・4・6・8…）の開始時70%で、墓地のランダムな1枚を手札へ。7枚以上でも戻せる。", "バリア": "HP最大時にDEF+2。HPが最大でなくなると解除し、最大HPに戻ると再発動。", "同族嫌悪":"自分と同じ設定済み属性の相手へ攻撃するとAT+2。","下剋上":"実際の攻撃対象がS+・S・S-ならAT+3。","敵討ち":"直前のターンに味方カードが破壊されていればAT+3。複数枚破壊されても+3。", "模倣": "墓地の最新カードが持つ固有能力からランダムに1つを取得する。能力がない場合、取得しない。", "結界": "有効なこのカードが場にいる限り、味方の場のカードはフィールド状態の効果を受けない。前前前世はどちらかに結界があれば入れ替えない。", "最終兵器": "自分のターン開始時に無傷カウントを進め、10回目に相手全体を破壊する。ダメージで0に戻る。", "挑発": "攻撃成功時30%で相手を挑発状態にする。", "呪子": "味方の固有能力・属性能力によるバフを受けない。フィールド効果のバフは有効。", "超再生": "毎ターン開始時に蓄積ダメージを1回復する。", "回避": "毎ターン開始時20%で発動し、そのターン通常攻撃の対象にならない。", "アイドルマスター": "自分の場にいる間、自分のチームの種族：アイドルを持つカードの攻撃力+1。複数いる場合は重複する。", "魔王":"自分のバトルゾーンにいるS+カードの攻撃力・守備力+1。複数いる場合は重複する。","女神":"自分の場にいる間、自分のチームの種族「勇者」を持つカードの攻撃力+1。複数いる場合は重複する。","ダビダンス":"相手の炎属性カードの攻撃力-2。複数いる場合は重複する。"};
 const attributes={'アイドル':'自分のターン開始時70%でランダムな味方1枚をHP2回復。','ツンデレ':'自分のHPが減っているとAT+3。','メスガキ':'攻撃成功時、最終ATの半分（切り捨て）を反撃より前に回復。','光':'味方全員のDF+1。重複する。','夏':'ターン開始時50%で追加ドロー。手札7枚以上では引かない。','水':'属性・ジャンル・能力の倍率をすべて計算した後、相手全員のAT-1。重複する。','炎':'味方全員のAT+1。重複する。','花':'ターン開始時30%で味方全員HP1回復。','土':'ブロッカーを持つ。','電気':'攻撃成功時30%で相手をスタン。','風':'召喚酔いを無視する。','毒':'攻撃成功時、70%で相手を毒状態にする。複数回攻撃は攻撃ごとに判定。','幻想':'ターン開始時20%で回避。通常攻撃の対象に選べなくなる。','鋭利':'攻撃時30%で渾身の一撃。','格闘':'攻撃ダメージを受けて生存した場合、反撃で攻撃カードに2ダメージ。','闇':'自分の場の闇属性カード1枚につき、相手全カードのDEF-1。重複し、場を離れると解除。'};
 const root = document.createElement('section');
 root.id = 'duel-game';
 root.className = 'panel duel-game';
 root.hidden = true;
 document.getElementById('game').after(root);
 let selected = null, selectedHand = null, targets = [], current = null, actions = null, busy = false, lastView = '', lastResult = '';

 const e = (tag, text, className) => {
   const node = document.createElement(tag);
   if (text !== undefined) node.textContent = text;
   if (className) node.className = className;
   return node;
 };
 function button(label, handler, disabled = false, className = 'secondary') {
   const node = e('button', label, className);
   node.type = 'button';
   node.disabled = disabled || busy;
   node.onclick = handler;
   return node;
 }
 function image(card) {
   const node = e('img');
   node.src = `${APP_CONFIG.SUPABASE_URL}/storage/v1/object/public/deck-images/${card.card.storage_path}`;
   node.alt = CardUI.name(card.card);
   node.loading = 'lazy';
   return node;
 }
 function dialog(title) {
   const node = e('dialog', undefined, 'duel-dialog');
   node.setAttribute('aria-label', title);
   const head = e('div', undefined, 'section-head');
   head.append(e('h2', title), button('閉じる', () => node.close()));
   node.append(head);
   node.addEventListener('close', () => node.remove());
   document.body.append(node);
   return node;
 }
 async function run(task) {
   if (busy) return;
   busy = true;
   render(current, actions);
   try { await task(); }
   catch (error) { alert(error.message); }
   finally { busy = false; if (current) render(current, actions); }
 }
 const send = (action, payload = {}) => run(() => actions.action(action, payload));
 function surrender() {
   const node = dialog('降参しますか？');
   node.append(e('p', '相手の勝利、自分の1敗になります。部屋には残り、試合終了後すぐに「準備完了」で再戦できます。'));
   node.append(button('キャンセル', () => node.close()), button('降参する', () => { node.close(); send('surrender'); }, false, 'danger'));
   node.showModal();
 }
 const copiedAbility = card => card.zone === 'field' ? (card.copied_ability ?? card.effective_ability ?? null) : null;
 function abilityLabel(card) {
   const first=card.card.duel_ability==='模倣'?(copiedAbility(card)?`模倣 → ${copiedAbility(card)}`:'模倣（対象なし）'):(card.card.duel_ability||null);
   return [first,card.card.duel_ability2,card.card.duel_ability3,card.card.duel_ability4].filter(Boolean).join(' / ') || '能力なし';
 }
 function abilityInfo(card) {
   const node = e('section', undefined, 'duel-ability-info');
   const labels=[card.card.duel_ability,card.card.duel_ability2,card.card.duel_ability3,card.card.duel_ability4].filter(Boolean);
   node.append(e('h4', labels.length?labels.map((name,index)=>name==='模倣'&&index===0&&copiedAbility(card)?`模倣 → ${copiedAbility(card)}`:name).join(' / '):'能力なし'));
   for(const name of labels)node.append(e('p', abilities[name] || ''));
   if(!labels.length)node.append(e('p','固有能力はありません。'));
   const races=Array.isArray(card.card.race_names)?card.card.race_names.map(r=>typeof r==='string'?r:r?.name).filter(Boolean):[];
   if(races.length)node.append(e('p',`種族：${races.join('・')}`,'duel-card-races'));
   const copied = card.card.duel_ability === '模倣' && copiedAbility(card);
   if (copied) node.append(e('p', abilities[copied] || '', 'duel-copied-description'));
   if (card.erased || card.status?.sleep) node.append(e('p', '現在は能力が無効です。', 'duel-ability-inactive'));
   return node;
 }
 function numbers(card) {
   const base = {at:card.card.duel_at ?? 5, df:card.card.duel_df ?? 5, hp:card.card.duel_hp ?? 5};
   const value = card.current || {...base, hp:card.hp, max_hp:base.hp};
   const node = e('div', undefined, 'duel-detail-stats');
   for (const key of ['at', 'df', 'hp']) {
     let text = base[key] === value[key] ? `${base[key]}` : `${base[key]} → ${value[key]}`;
     if (key === 'hp' && value.max_hp !== base.hp) text += ` / ${value.max_hp}`;
     node.append(e('span', `${key.toUpperCase()} ${text}`, `stat-chip stat-${key}`));
   }
   return node;
 }
 function effects(card) {
   const node=e('section',undefined,'duel-detail-effects');
   const modifiers=card.current?.modifiers || (card.buff_at&&!card.erased?[{label:'祝福',stat:'AT',amount:card.buff_at,temporary:true}]:[]);
   for(const change of modifiers)node.append(e('p',`${change.label}：${change.stat} ${change.amount>0?'+':''}${change.amount}${change.temporary?'（一時効果）':''}`,'duel-modifier'));
   if(card.current?.stats_swapped)node.append(e('p','あべこべ：補正後のATとDFを交換','duel-modifier'));
   if(card.field_immune)node.append(e('p','結界：フィールド効果を無効','duel-modifier'));
   node.append(e('h4','現在の状態・一時効果'),e('p',status(card)||'なし'));
   return node;
 }
 function showLog() {
   const view=dialog('バトルログ');view.classList.add('battle-log-dialog');
   const relevant=new Set(['ability','attack','damage','heal','buff','counter','poison','stun','stun_clear','status_add','status_clear','sleep','drowsy','drowsy_clear','erase','survive','destroy','kill','move','discard','summon','initial_reveal','block','capacity','collapse','slayer','bomb','bomb_damage','barrier','victory','draw_result','surrender','field_start','field_end','field_damage','field_exchange','field_return','field_guard','ultimate','ultimate_destroy']);
   const randomImportant=new Set(['加護','根性','渾身の一撃','スレイヤー','崩壊']);
   const lines=current.logs.filter(line=>relevant.has(line.type)||(line.type==='random'&&randomImportant.has(line.ability)));
   const turns=[...new Set(lines.map(line=>line.turn))].sort((a,b)=>b-a);
   view.append(e('p','攻撃・HP・能力・移動・勝敗をターン別に表示します。','muted'));
   if(!turns.length)view.append(e('p','まだ戦闘の記録はありません。'));
   for(const turn of turns){const section=e('details',undefined,'battle-log-turn');section.open=turn===turns[0];section.append(e('summary',`${turn}ターン目`));const list=e('ol');for(const line of lines.filter(line=>line.turn===turn))list.append(e('li',line.message,`log-${line.type}`));section.append(list);view.append(section);}
   view.showModal();
 }
 function summonDock(me) {
   const card=me.hand.find(c=>c.id===selectedHand);const node=e('section',undefined,'duel-attack-dock duel-summon-dock');node.setAttribute('aria-label','召喚の確定');
   node.append(e('strong',`召喚：${CardUI.name(card.card)}`));const commands=e('div',undefined,'actions');
   const initial=current.phase==='initial';
   commands.append(button('選択を解除',()=>{selectedHand=null;render(current,actions);}),button(initial?'初期配置を確定':'召喚する',()=>{const cardId=selectedHand;selectedHand=null;send(initial?'initial':'summon',{card_id:cardId});},false,'primary'));node.append(commands);return node;
 }
 function status(card) {
   const list = [
     card.summon_locked ? '逆流：次の自分のターンから召喚可' : '',
     card.preserve_hand_hp ? '逆流：残りHPを引き継ぎ' : '',
     card.status?.taunt ? '挑発：このカードで攻撃必須' : '',
     card.status?.evade ? '回避：通常攻撃の対象外' : '',
     card.status?.poison ? '毒' : '',
     card.status?.charm ? '魅了' : '',
     card.stunned ? 'スタン' : '',
     card.charm_blocked ? 'このターン魅了で攻撃不可' : '',
     card.summon_sick ? '召喚酔い' : '',
     card.drowsy ? '眠気：DF-1' : '',
     card.status?.sleep ? '寝落ち：AT・DF半減・能力無効' : '',
     card.erased ? '抹消：能力・一時AT+無効' : '',
     card.clutch_active ? '起死回生：AT2倍' : ''
   ];
   return list.filter(Boolean).join('・');
 }
 function selectAttacker(card) {
   selected = card.id;selectedHand=null;
   targets = [];
   render(current, actions);
 }
 function selectTarget(card) {
   if (card.status?.evade) { alert('回避が発動中のカードは通常攻撃の対象に選べません。'); return; }
   const me = current.players.find(player => player.id === current.my_player_id);
   const attacker = me.field.find(item => item.id === selected);
   if (!attacker) return;
   if ([attacker.card.duel_ability,attacker.card.duel_ability2,attacker.card.duel_ability3,attacker.card.duel_ability4].includes('ワイドレンジ') || attacker.effective_ability === 'ワイドレンジ') {
     if (targets.includes(card.id)) targets = targets.filter(id => id !== card.id);
     else if (targets.length < 2) targets.push(card.id);
     else { alert('ワイドレンジの対象は最大2体です。'); return; }
   } else targets = targets[0] === card.id ? [] : [card.id];
   render(current, actions);
 }
 function detail(card, owner, zone) {
   const node = dialog('カード詳細');
   node.dataset.cardId = card.id;
   const state = current, my = state.my_player_id;
   const me = state.players.find(player => player.id === my);
   node.classList.add('duel-detail-dialog');
   const layout=e('div',undefined,'duel-detail-layout'),hero=e('div',undefined,'duel-detail-hero'),info=e('div',undefined,'duel-detail-info');
   hero.append(image(card));info.append(e('h3',CardUI.name(card.card)),e('p',`グループ：${card.card.group_name||'未分類'}／属性：${card.card.attribute_name||'未設定'}／ジャンル：${card.card.genre_name||'未分類'}`,'duel-classifications'),numbers(card),abilityInfo(card),e('section',`属性能力：${attributes[card.card.attribute_name]||'なし'}`,'duel-attribute-info'),e('h4','説明テキスト'),e('p',card.card.duel_description||'説明はありません。','duel-description'),effects(card));
   if(card.effective_attribute===null&&card.card.attribute_name)info.append(e('p','現在は属性能力が無効です。','duel-ability-inactive'));
   layout.append(hero,info);node.append(layout);
   const choose = (label, action, payload) => node.append(button(label, () => { node.close(); send(action, payload); }, false, 'primary'));
   if (owner === my && zone === 'hand' && state.phase === 'initial' && !me.initial_ready) choose('このカードで初期配置', 'initial', {card_id:card.id});
   if (owner === my && zone === 'hand' && state.phase === 'play' && state.active === my) {
     if (!card.summon_locked && !state.summoned && me.field.length < me.limit) choose('このカードを召喚', 'summon', {card_id:card.id});
     if (me.hand_count >= 7 && state.features?.hand_discard) node.append(button('このカードを捨てる', () => {
       if (!confirm('このカードを手札から捨てますか？墓地には入りません。')) return;
       node.close();
       send('discard', {card_id:card.id});
     }, false, 'danger'));
   }
   if (owner === my && zone === 'field' && card.attackable) node.append(button('攻撃カードに選ぶ', () => { node.close(); selectAttacker(card); }, false, 'primary'));
   if (owner !== my && zone === 'field' && selected && state.phase === 'play' && state.active === my && !state.attacked) {
     node.append(button('攻撃対象に選ぶ', () => { node.close(); selectTarget(card); }, false, 'primary'));
   }
   node.showModal();
 }
 function card(item, owner, zone) {
   const wrapper = e('article', undefined, 'duel-card-wrap');
   const node = button(undefined, () => {
     const mine = owner === current.my_player_id;
     const me=current.players.find(p=>p.id===current.my_player_id);
     if(zone==='hand'&&mine&&((current.phase==='initial'&&!me.initial_ready)||(current.phase==='play'&&current.active===me.id&&!current.summoned&&me.field.length<me.limit&&!item.summon_locked))){selectedHand=item.id;selected=null;targets=[];return render(current,actions);}
     if (zone === 'field' && current.phase === 'block' && current.pending.defender === owner && mine && item.blocker) return send('block', {card_id:item.id});
     if (zone === 'field' && mine && item.attackable) return selectAttacker(item);
     if (zone === 'field' && !mine && selected && current.phase === 'play' && current.active === current.my_player_id && !current.attacked) return selectTarget(item);
     detail(item, owner, zone);
   }, false, 'duel-card');
   node.setAttribute('aria-label', `${zone === 'hand' ? '手札' : zone === 'field' ? '場' : '墓地'} ${CardUI.name(item.card)} 詳細`);
   node.classList.toggle('is-selected', item.id === selected || item.id === selectedHand || targets.includes(item.id));
   node.classList.toggle('is-attack-option', zone === 'field' && owner === current.my_player_id && item.attackable);
   node.classList.toggle('is-target-option', zone === 'field' && owner !== current.my_player_id && !!selected);
   node.classList.toggle('is-block-option', zone === 'field' && current.phase === 'block' && current.pending.defender === owner && owner === current.my_player_id && item.blocker);
   const frame = e('div', undefined, 'duel-image');
   frame.append(image(item));
   CardUI.decorate(frame, item.card);
   const value = item.current;
   node.append(frame, e('strong', CardUI.name(item.card)),
     e('span', `AT ${value?.at ?? item.card.duel_at ?? 5}`, 'stat-chip stat-at'),e('span', `DF ${value?.df ?? item.card.duel_df ?? 5}`, 'stat-chip stat-df'),
     e('span', `HP ${item.hp}/${item.card.duel_hp ?? 5}`, 'duel-hp stat-chip stat-hp'),
     e('span', abilityLabel(item), 'duel-card-ability'));
   if (item.card.duel_ability === '最終兵器' || [item.card.duel_ability2,item.card.duel_ability3,item.card.duel_ability4].includes('最終兵器') || item.effective_ability === '最終兵器') node.append(e('small', `無傷 ${item.damage_free_turns ?? 0}/10ターン`, 'duel-ultimate-count'));
   if(item.buff_at&&!item.erased)node.append(e('small',`祝福 AT +${item.buff_at}（このターン）`,'duel-modifier'));
   for(const change of item.current?.modifiers||[])if(change.temporary&&change.label!=='祝福')node.append(e('small',`${change.label} ${change.stat} +${change.amount}`,'duel-modifier'));
   if (status(item)) node.append(e('small', status(item), 'duel-status'));
   if (item.blocker) node.append(e('small', 'ブロッカー'));
   wrapper.append(node);
   if (zone === 'field' || zone === 'hand') {
     const more = button('詳細', () => detail(item, owner, zone), false, 'secondary card-detail-open');
     more.setAttribute('aria-label', `${CardUI.name(item.card)}の詳細を見る`);
     wrapper.append(more);
   }
   return wrapper;
 }
 function zone(title, player, kind) {
   const node = e('section', undefined, 'duel-zone');
   node.append(e('h3', title));
   const grid = e('div', undefined, 'duel-grid');
   for (const item of player[kind]) grid.append(card(item, player.id, kind));
   if (!player[kind].length) grid.append(e('p', kind === 'field' && current.phase === 'initial' ? '初期配置の公開待ち' : 'カードはありません。', 'muted'));
   node.append(grid);
   return node;
 }
 function turnRibbon(state) {
   const node = e('div', undefined, 'duel-turn-ribbon');
   node.classList.toggle('is-my-turn', state.phase !== 'ended' && state.active === state.my_player_id);
   const count = e('div', undefined, 'duel-turn-count');
   count.append(e('strong', String(state.turn)), e('span', 'ターン目'));
   if (state.field_state?.name) count.append(e('small', `フィールド：${state.field_state.name}`, 'duel-turn-field'));
   let phase = state.phase === 'initial' ? '初期配置' : state.phase === 'ended' ? '試合終了'
     : state.active === state.my_player_id ? 'あなたのターン' : '相手のターン';
   if (state.phase === 'block') phase = state.pending.defender === state.my_player_id ? 'ブロッカーを選択' : '相手がブロッカーを選択中';
   if (state.phase === 'backflow') phase = state.pending.by === state.my_player_id ? '逆流を選択' : '相手が逆流を選択中';
   const info = e('div', undefined, 'duel-turn-info');
   info.append(e('strong', phase));
   if (state.phase === 'initial') info.append(e('span', '手札から1枚を選んで初期配置'));
   else if (state.phase !== 'ended') info.append(e('span', `${state.players.find(player => player.id === state.active)?.display_name}の手番`));
   node.append(count, info);
   return node;
 }
 function attackDock(me, opponent) {
   const attacker = me.field.find(item => item.id === selected);
   const node = e('section', undefined, 'duel-attack-dock');
   node.setAttribute('aria-label', '攻撃の確定');
   const info = e('div');
   info.append(e('strong', `攻撃：${CardUI.name(attacker.card)}`),
     e('p', targets.length ? `対象：${targets.map(id => CardUI.name(opponent.field.find(item => item.id === id).card)).join('・')}` : '相手の場のカードをタップして対象を選択'));
   const commands = e('div', undefined, 'actions');
   commands.append(button('選択を解除', () => { selected = null; targets = []; render(current, actions); }),
     button('攻撃を確定', () => send('attack', {attacker_id:selected, target_ids:[...targets]}), targets.length === 0, 'primary'));
   node.append(info, commands);
   return node;
 }
 function controls(state, me, opponent) {
   const node = e('div', undefined, 'duel-controls');
   node.setAttribute('aria-label', 'デュエル操作');
   if (state.last_result) {
     const result = state.last_result;
     const text = result.kind === 'wide' ? `ワイドレンジ：${result.hits.length}回分、合計${result.damage}ダメージ`
       : result.kind === 'collapse' ? '崩壊：攻撃対象の破壊処理が発動' : `ダメージ ${result.damage}（最終AT ${result.at} ／ DF ${result.df}）`;
     const message = e('p', text, 'duel-result');
     if (JSON.stringify(result) !== lastResult) message.classList.add('duel-damage-flash');
     node.append(message);
     lastResult = JSON.stringify(result);
   }
   node.append(button('バトルログ', showLog), button('墓地を見る', () => {
     const view = dialog('双方の墓地');
     for (const player of current.players) view.append(zone(`${player.display_name}の墓地（${player.grave.length}枚）`, player, 'grave'));
     view.showModal();
   }));
   if (state.phase === 'block') {
     if (state.pending.defender === me.id) {
       const attacker = opponent.field.find(item => item.id === state.pending.attacker);
       const target = me.field.find(item => item.id === state.pending.target);
       node.append(e('p', `${CardUI.name(attacker.card)} → ${CardUI.name(target.card)}`, 'duel-block-heading'));
       node.append(e('p', '自分のブロッカーをタップして身代わりにできます。'));
       for (const item of me.field.filter(item => item.blocker)) node.append(button(`${CardUI.name(item.card)}でブロック`, () => send('block', {card_id:item.id})));
       node.append(button('ブロックしない', () => send('block', {card_id:null}), false, 'primary'));
     } else node.append(e('p', '相手のブロッカー選択を待っています。'));
   }
   if (state.phase === 'backflow') {
     if (state.pending.by === me.id) {
       node.append(e('p', '逆流：ダメージを与えたカードを相手の手札へ戻しますか？'));
       node.append(button('手札へ戻す', () => send('backflow', {return_card:true}), false, 'primary'), button('戻さない', () => send('backflow', {return_card:false})));
     } else node.append(e('p', '相手の逆流の選択を待っています。'));
   }
   if (state.phase === 'play') {
     node.append(e('p', `HP変動なし：${state.hp_unchanged_turns ?? 0}/10ターン`, 'duel-draw-counter'));
     node.append(e('p', state.active === me.id ? '攻撃は、自分の場のカード → 相手の対象 →「攻撃を確定」。手札はタップして召喚できます。' : '相手のターンです。'));
     if (state.active === me.id && me.hand_count >= 7 && state.features?.hand_discard) node.append(e('p', '手札7枚以上：手札の詳細から1枚ずつ捨てられます。墓地には入りません。', 'duel-discard-note'));
     const bar = e('div', undefined, 'duel-command-bar');
     const usage = e('div', undefined, 'duel-usage');
     for (const [label, used] of [['召喚',state.summoned],['攻撃',state.attacked]]) {
       usage.append(e('span', label === '攻撃' && state.attack_skipped_sickness ? '攻撃 済み扱い（全員召喚酔い）' : `${label} ${used ? '使用済み' : '未使用'}`, used ? 'is-used' : 'is-ready'));
     }
     bar.append(usage, button('ターン終了', () => { if (confirm('召喚・攻撃を終えて相手のターンへ進みますか？')) send('end_turn'); }, state.active !== me.id, 'game-command command-end'));
     node.append(bar);
   }
   if (state.phase === 'initial' && me.initial_ready) node.append(e('p', '初期配置は確定しました。相手の確定を待っています。'));
   if (state.phase === 'ended') {
     const ready = Array.isArray(state.ready_players) ? state.ready_players : [];
     const isReady = ready.includes(me.id);
     node.append(e('h3', state.winner === null ? '引き分け' : `${state.players.find(player => player.id === state.winner)?.display_name || '相手'}の勝利`, 'duel-victory'),
       e('p', state.reason), e('p', `${me.display_name} ${me.kills}撃破 ／ ${opponent.display_name} ${opponent.kills}撃破`),
       button(isReady ? '準備完了（相手待ち）' : '準備完了', () => run(() => actions.continue()), isReady, 'game-command command-continue'),
       e('p', `${me.display_name}：${ready.includes(me.id) ? '準備完了' : '未準備'} ／ ${opponent.display_name}：${ready.includes(opponent.id) ? '準備完了' : '未準備'}`, 'duel-ready-status'));
     if (me.is_host) node.append(button('ロビーに戻る', () => run(() => actions.lobby()), false, 'game-command command-lobby'));
     else node.append(e('p', '両者が「準備完了」を押すと次の試合が始まります。ロビーへの移動はホストが操作します。'));
   }
   return node;
 }
 function render(state, callbacks) {
   if (!state) return;
   current = state;
   actions = callbacks;
   const me = state.players.find(player => player.id === state.my_player_id);
   const opponent = state.players.find(player => player.id !== me.id);
   if (!me.field.some(item => item.id === selected && item.attackable)) { selected = null; targets = []; }
   targets = targets.filter(id => opponent.field.some(item => item.id === id));
   if(!me.hand.some(c=>c.id===selectedHand&&!c.summon_locked)||!((state.phase==='initial'&&!me.initial_ready)||(state.phase==='play'&&state.active===me.id&&!state.summoned&&me.field.length<me.limit)))selectedHand=null;
   const signature = JSON.stringify([state, selected, selectedHand, targets, busy]);
   if (!root.hidden && signature === lastView) return;
   lastView = signature;
   const entering = root.hidden;
   root.hidden = false;
   root.replaceChildren();
   root.classList.toggle('has-attack-dock', !!selectedHand || (!!selected && state.phase === 'play'));
   const names={'晴れ':'sunny','雷雨':'storm','あべこべ':'reverse','霧':'fog','毒霧':'poison','前前前世':'past'};
   document.body.dataset.duelField=names[state.field_state?.name]||'';
   document.getElementById('duel-surrender-slot')?.replaceChildren();
   for (const view of document.querySelectorAll('.duel-dialog[data-card-id]')) {
     const item = state.players.flatMap(player => [...player.field, ...player.hand, ...player.grave]).find(item => item.id === view.dataset.cardId);
     if (!item) { view.close(); continue; }
     view.querySelector('.duel-ability-info')?.replaceWith(abilityInfo(item));
     view.querySelector('.duel-detail-stats')?.replaceWith(numbers(item));view.querySelector('.duel-detail-effects')?.replaceWith(effects(item));
   }
   const title = e('h2', state.cpu_match ? `お絵描きデュエル（CPU対戦${state.cpu_deck_name ? `／CPUデッキ：${state.cpu_deck_name}` : ''}）` : 'お絵描きデュエル');
   title.tabIndex = -1;
   root.append(title,turnRibbon(state));

   root.append(e('h3', `${opponent.display_name}${state.cpu_match && state.cpu_deck_name ? `（デッキ：${state.cpu_deck_name}）` : ''}　撃破 ${opponent.kills}/3　累計 ${opponent.wins}勝 ${opponent.losses || 0}敗`),
     e('p', `相手の手札：${opponent.hand_count}枚`));
   const backs = e('div', undefined, 'duel-backs');
   backs.setAttribute('aria-label', `相手の非公開手札${opponent.hand_count}枚`);
   for (let i = 0; i < opponent.hand_count; i++) backs.append(e('span', '?', 'duel-back'));
   root.append(backs, zone(`相手のバトルゾーン ${opponent.field.length}/${opponent.limit}`, opponent, 'field'), controls(state, me, opponent),
     e('h3', `${me.display_name}（自分）　撃破 ${me.kills}/3　累計 ${me.wins}勝 ${me.losses || 0}敗`),
     zone(`自分のバトルゾーン ${me.field.length}/${me.limit}`, me, 'field'), zone(`自分の手札 ${me.hand_count}枚`, me, 'hand'));
   if (selected && state.phase === 'play') root.append(attackDock(me, opponent));if(selectedHand)root.append(summonDock(me));
   if (state.phase !== 'ended') {
     let slot = document.getElementById('duel-surrender-slot');
     if (!slot) { slot = e('span'); slot.id = 'duel-surrender-slot'; document.getElementById('leave-room')?.after(slot); }
     const row = e('div', undefined, 'duel-surrender-row');
     row.append(button('降参', surrender, false, 'danger'));
     slot.append(row);
   }
   if (entering) { title.focus({preventScroll:true}); root.scrollIntoView({block:'start',behavior:'smooth'}); }
 }
 return {
   render,
   hide() { root.hidden = true; lastView = ''; selected = null; selectedHand=null; targets = [];document.body.dataset.duelField=''; document.getElementById('duel-surrender-slot')?.replaceChildren(); },
   abilities, attributes, get features(){return current?.features||{};}
 };
})();
