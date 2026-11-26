import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const source=await fs.readFile(new URL('../deck-tools.js',import.meta.url),'utf8');
const window={};
vm.runInNewContext(source,{window,document:{}});
const taxonomy={group:[{id:'g1',name:'G1'},{id:'g2',name:'G2'}],attribute:[{id:'fire',name:'炎'}],genre:[{id:'animal',name:'動物'}]};
const cards=[
 {id:'a',group_id:'g1',attribute_id:'fire',genre_id:'animal',duel_ability:'根性',duel_ability2:'吸血'},
 {id:'b',group_id:'g1',attribute_id:null,genre_id:'animal',duel_ability3:'挑発',duel_ability4:'アイドルマスター'},
 {id:'c',group_id:'g2',attribute_id:null,genre_id:null}
];
const totals=window.DeckTools.totals(cards,taxonomy);
assert.equal(totals.group.find(x=>x.id==='g1').count,2);
assert.equal(totals.group.find(x=>x.id==='g2').count,1);
assert.equal(totals.attribute.find(x=>x.id==='fire').count,1);
assert.equal(totals.attribute.find(x=>x.id==='').count,2);
assert.equal(totals.genre.find(x=>x.id==='animal').count,2);
const abilities=new Map(totals.ability.map(x=>[x.name,x.count]));
for(const name of ['根性','吸血','挑発','アイドルマスター'])assert.equal(abilities.get(name),1);
const sorted=window.DeckTools.order([{id:'a',duel_ability:'根性'},{id:'b',duel_ability2:'吸血'},{id:'c',duel_ability3:'吸血'}],'ability_count:desc');assert.equal(sorted[0].id,'b');assert.equal(sorted[1].id,'c');
assert.equal(abilities.get('固有能力なし'),1);
console.log('DECK TOOLS: classification totals and all four ability slots passed');
