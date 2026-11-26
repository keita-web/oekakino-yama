/* One shared tier chart; ordering never modifies a card's group or game state. */
window.TierChart = (() => {
 const byAge=(a,b)=>(Date.parse(a.created_at)||0)-(Date.parse(b.created_at)||0)||String(a.id).localeCompare(String(b.id));
 function rows(cards,groups,orders) {
  const saved=new Map(orders.map(o=>[o.group_id,o]));
  return [...groups].filter(g=>g.id!=='unclassified').sort((a,b)=>a.sort_order-b.sort_order).map(g=>{
   const members=cards.filter(c=>c.group_id===g.id).sort(byAge), order=saved.get(g.id);
   const index=new Map((order?.card_ids||[]).map((id,i)=>[id,i]));
   members.sort((a,b)=>(index.get(a.id)??Infinity)-(index.get(b.id)??Infinity)||byAge(a,b));
   return {...g,cards:members,revision:order?.revision||0};
  });
 }
 function move(ids,id,to) {const next=[...ids],from=next.indexOf(id);if(from<0)return next;next.splice(from,1);next.splice(Math.max(0,Math.min(to,next.length)),0,id);return next;}
 function mount({container,admin=false,read,save,imageUrl}) {
  const open=document.createElement('button');open.className='secondary';open.textContent=admin?'ティア表を編集':'ティア表を表示';container.prepend(open);
  const dialog=document.createElement('dialog');dialog.className='tier-dialog';dialog.setAttribute('aria-label',admin?'ティア表の編集':'ティア表');
  const head=document.createElement('div');head.className='tier-heading';const title=document.createElement('h2');title.textContent=admin?'ティア表の編集':'ティア表';
  const close=document.createElement('button');close.className='secondary';close.textContent='閉じる';head.append(title,close);
  const note=document.createElement('p');note.className='muted';note.textContent=admin?'同じグループ内で並べ替えできます。カードを選び、矢印・移動先・ドラッグで動かして、グループごとに保存してください。':'管理者が保存した全員共通のティア表です。1段10枚で表示します。未分類は表示しません。';
  const reload=document.createElement('button');reload.className='secondary';reload.textContent='再読み込み';
  const status=document.createElement('p');status.className='tier-status';status.setAttribute('role','status');
  const scroll=document.createElement('div');scroll.className='tier-scroll';scroll.tabIndex=0;scroll.setAttribute('aria-label','ティア表（横にスクロールできます）');
  const board=document.createElement('div');board.className='tier-board';scroll.append(board);dialog.append(head,note,reload,status,scroll);document.body.append(dialog);
  let data=[], drafts=new Map(), selected=new Map(), dirty=new Set(), busy=false, dragging=null, timer=null, lastSnapshot='';
  const ids=g=>drafts.get(g.id)||g.cards.map(c=>c.id);
  function requestClose(){if(busy){status.textContent='保存が終わるまでお待ちください。';return;}if(dirty.size&&!confirm('保存していない並び順を破棄して閉じますか？'))return;dialog.close();}
  close.onclick=requestClose;dialog.addEventListener('cancel',e=>{e.preventDefault();requestClose();});dialog.addEventListener('close',()=>{clearInterval(timer);timer=null;});
  function change(g,id,target,focus=false){if(busy)return;drafts.set(g.id,move(ids(g),id,target));selected.set(g.id,id);dirty.add(g.id);render();status.textContent=`${g.name}の並び順を変更しました。保存すると全員に反映されます。`;if(focus)board.querySelector(`[data-card-id="${id}"]`)?.focus();}
  function render(){
   board.replaceChildren();
   if(!data.length){const empty=document.createElement('p');empty.textContent='表示できるグループがありません。';board.append(empty);return;}
   for(const g of data){
    const section=document.createElement('section');section.className='tier-row';section.dataset.groupId=g.id;section.setAttribute('aria-label',g.name);
    const label=document.createElement('div');label.className='tier-label';label.style.backgroundColor=CardUI.color(g.color,'#757575');
    const groupTitle=document.createElement('h3');groupTitle.textContent=g.name;const count=document.createElement('span');count.textContent=`${g.cards.length}枚`;label.append(groupTitle,count);
    const main=document.createElement('div');main.className='tier-content';const grid=document.createElement('div');grid.className='tier-cards';
    const cards=new Map(g.cards.map(c=>[c.id,c]));
    for(const [index,id] of ids(g).entries()){
     const card=cards.get(id);if(!card)continue;
     const cell=document.createElement(admin?'button':'div');cell.className='tier-card';cell.dataset.cardId=id;cell.title=CardUI.name(card);cell.setAttribute('aria-label',`${g.name} ${index+1}番 ${CardUI.name(card)}`);
     const image=document.createElement('img');image.src=imageUrl(card.storage_path);image.alt=CardUI.name(card);image.loading='lazy';image.draggable=false;cell.append(image);
     if(admin){
      cell.type='button';cell.disabled=busy;cell.draggable=!busy;cell.setAttribute('aria-pressed',String(selected.get(g.id)===id));
      cell.onclick=()=>{selected.set(g.id,id);render();board.querySelector(`[data-card-id="${id}"]`)?.focus();};
      cell.onkeydown=e=>{const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-10,ArrowDown:10}[e.key];if(delta!==undefined){e.preventDefault();change(g,id,index+delta,true);}};
      cell.ondragstart=e=>{dragging={group:g.id,id};e.dataTransfer.setData('text/plain',id);e.dataTransfer.effectAllowed='move';};
      cell.ondragover=e=>{if(dragging?.group===g.id&&!busy){e.preventDefault();e.dataTransfer.dropEffect='move';}};
      cell.ondrop=e=>{e.preventDefault();if(dragging?.group===g.id&&!busy)change(g,dragging.id,index);dragging=null;};cell.ondragend=()=>{dragging=null;};
     }
     grid.append(cell);
    }
    if(!g.cards.length){const empty=document.createElement('p');empty.className='tier-empty';empty.textContent='カードはありません';grid.append(empty);}
    main.append(grid);
    if(admin){
     const actions=document.createElement('div');actions.className='tier-edit-actions';const id=selected.get(g.id),index=ids(g).indexOf(id),card=cards.get(id);
     const description=document.createElement('span');description.className='tier-selection';description.textContent=card?`選択中：${CardUI.name(card)}（${index+1}番）`:'並べ替えるカードを選択';actions.append(description);
     for(const [label,delta] of [['前へ',-1],['後ろへ',1]]){const b=document.createElement('button');b.className='secondary';b.textContent=label;b.setAttribute('aria-label',`${g.name}の選択カードを${label}`);b.disabled=busy||!card||index+delta<0||index+delta>=g.cards.length;b.onclick=()=>change(g,id,index+delta);actions.append(b);}
     const position=document.createElement('input');position.type='number';position.min='1';position.max=String(g.cards.length);position.value=String(index>=0?index+1:1);position.setAttribute('aria-label',`${g.name}の移動先`);position.disabled=busy||!card;
     const go=document.createElement('button');go.className='secondary';go.textContent='番に移動';go.setAttribute('aria-label',`${g.name}の選択カードを指定位置へ移動`);go.disabled=busy||!card;go.onclick=()=>{const n=Number(position.value);if(!Number.isInteger(n)||n<1||n>g.cards.length){status.textContent=`移動先は1〜${g.cards.length}で入力してください。`;return;}change(g,id,n-1);};actions.append(position,go);
     const saveButton=document.createElement('button');saveButton.className='primary';saveButton.textContent=dirty.has(g.id)?`${g.name}を保存（未保存）`:`${g.name}を保存`;saveButton.disabled=busy||!dirty.has(g.id);
     saveButton.onclick=async()=>{
      busy=true;render();status.textContent=`${g.name}を保存中…`;
      try{const result=await save(g.id,ids(g),g.revision);g.revision=result.revision;g.cards=ids(g).map(x=>cards.get(x));dirty.delete(g.id);drafts.delete(g.id);lastSnapshot='';status.textContent=`${g.name}を保存しました。全員のティア表に反映されます。`;}
      catch(e){status.textContent=e.message;}
      finally{busy=false;render();}
     };
     const undo=document.createElement('button');undo.className='secondary';undo.textContent='変更を戻す';undo.setAttribute('aria-label',`${g.name}の未保存の変更を戻す`);undo.disabled=busy||!dirty.has(g.id);undo.onclick=()=>{drafts.delete(g.id);dirty.delete(g.id);render();status.textContent=`${g.name}の未保存の変更を戻しました。`;};actions.append(saveButton,undo);main.append(actions);
    }
    section.append(label,main);board.append(section);
   }
  }
  async function load(manual=false){
   if(busy)return;
   if(admin&&dirty.size){if(!manual||!confirm('保存していない並び順を破棄して再読み込みしますか？'))return;}
   busy=true;reload.disabled=true;status.textContent='ティア表を読み込み中…';
   try{const snapshot=await read();const signature=JSON.stringify(snapshot);if(signature!==lastSnapshot||admin){data=rows(snapshot.cards,snapshot.groups,snapshot.orders);drafts.clear();selected.clear();dirty.clear();lastSnapshot=signature;render();}status.textContent=admin?'保存前の変更は自分だけに表示されます。':'全員共通の保存済みティア表を表示しています。';}
   catch(e){status.textContent=e.message;}
   finally{busy=false;reload.disabled=false; if(admin)render();}
  }
  reload.onclick=()=>load(true);
  open.onclick=async()=>{dialog.showModal();close.focus();await load(true);if(!admin){clearInterval(timer);timer=setInterval(()=>{if(dialog.open&&!document.hidden)load();},15000);}};
  return {open,dialog,load};
 }
 function boot(){
  const cfg=window.APP_CONFIG,container=document.getElementById('deck-tools');if(!cfg||!container)return;
  const admin=!!document.getElementById('taxonomy-settings');
  const headers={apikey:cfg.SUPABASE_ANON_KEY,Authorization:`Bearer ${cfg.SUPABASE_ANON_KEY}`};
  async function request(url,options={}){const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);try{const response=await fetch(url,{...options,signal:controller.signal});const result=await response.json();if(!response.ok)throw Error(result.error||'ティア表を読み込めませんでした。');return result;}catch(e){if(e.name==='AbortError')throw Error('通信がタイムアウトしました。「再読み込み」で再度お試しください。');throw e;}finally{clearTimeout(timeout);}}
  const read=async()=>{const [cards,groups,orders]=await Promise.all(['card_catalog?select=*&order=created_at.asc','card_groups?select=*&order=sort_order.asc','tier_group_orders?select=*'].map(path=>request(`${cfg.SUPABASE_URL}/rest/v1/${path}`,{headers,cache:'no-store'})));return {cards,groups,orders};};
  const save=async(group_id,card_ids,revision)=>{const token=decodeURIComponent(location.hash.slice(1));if(!token)throw Error('管理者用URLから開いてください。');const result=await request(`${cfg.SUPABASE_URL}/functions/v1/tier-api`,{method:'POST',headers:{...headers,'Content-Type':'application/json','x-admin-token':token},body:JSON.stringify({group_id,card_ids,revision})});return result.order;};
  return mount({container,admin,read,save,imageUrl:path=>`${cfg.SUPABASE_URL}/storage/v1/object/public/deck-images/${path}`});
 }
 return {rows,move,mount,boot};
})();
TierChart.boot();
