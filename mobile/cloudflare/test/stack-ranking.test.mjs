import assert from 'node:assert/strict';
import {test} from 'node:test';
import {beginRanking,nextPack,rankPack,resolveRanking} from '../stack-ranking.mjs';

const deal = (count, size) => Array.from({length:count},(_,seat) =>
  Array.from({length:size}, (_,i) => String(seat) + '-' + i));
function complete(initial, reverse) {
  let draft = initial;
  const seats = draft.packs.map((_,i) => i);
  if (reverse) seats.reverse();
  for (const seat of seats) {
    let pack;
    while ((pack = nextPack(draft,seat))) {
      assert.equal(pack.minimum,pack.cards.length);
      for (let length=1;length<pack.cards.length;length++) {
        assert.throws(() => rankPack(draft,seat,{...pack,cards:pack.cards.slice(0,length)}), {status:400});
      }
      const order = pack.cards.slice(0,pack.minimum);
      const turn = {...pack,cards:order};
      draft = JSON.parse(JSON.stringify(rankPack(draft,seat,turn)));
      assert.throws(() => rankPack(draft,seat,turn), {status:409});
    }
  }
  return resolveRanking(draft);
}
for (const n of [2,3,4,5]) for (const generation of [2,3]) for (const size of [1,2,3,4]) {
  test('stack ranking, ' + n + ' seats, generation ' + generation + ', ' + size + ' cards', () => {
    const packs = deal(n,size);
    const d = beginRanking(generation,packs);
    assert.equal(resolveRanking(d),undefined);
    const turns = complete(d,false);
    assert.deepEqual(turns,complete(d,true));
    assert.deepEqual(turns.flat().sort(),packs.flat().sort());
    for (let r=0;r<size;r++) for (let seat=0;seat<n;seat++) {
      const origin=(seat+(generation===2?-r:r)+size*n)%n;
      assert.equal(turns[r][seat],packs[origin][r]);
    }
  });
}
test('only the current original pack is exposed, never another player’s priority or pick', () => {
  const d=beginRanking(2,deal(5,4));
  const first=nextPack(d,0);
  assert.deepEqual(first,{generation:2,index:0,total:3,minimum:4,cards:d.packs[0]});
  for (const cards of [[],['1-0'],['0-0','0-0'],['0-0','0-1','0-2','0-2'],['0-0','0-1','0-2','1-0'],'0-0',null]) {
    assert.throws(()=>rankPack(d,0,{...first,cards}),{status:400});
  }
  const next=rankPack(d,0,{...first,cards:['0-2','0-1','0-0','0-3']});
  assert.deepEqual(nextPack(next,0).cards,d.packs[4]);
  assert.deepEqual(nextPack(next,1),nextPack(d,1));
  assert.equal(resolveRanking(next),undefined);
  assert.throws(()=>rankPack(d,0,{...first,generation:3}),{status:409});
  assert.throws(()=>beginRanking(1,d.packs),{status:400});
});
