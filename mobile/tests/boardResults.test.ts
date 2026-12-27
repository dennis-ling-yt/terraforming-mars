import {test} from 'node:test';
import assert from 'node:assert/strict';
import {boardResult} from '../src/cardAdvice.ts';
import type {Card, CardResult} from '../src/game.ts';

const media = (amount: number): Card => ({name:'Media Archives', facts:{result:{
  when:'play', unit:'megacredits', production:false, amount, count:amount, basis:'events played',
}}});

test('Media Archives shows the current gross payout while browsing, blocked, and at zero', () => {
  for (const n of [0,1,18]) {
    const card = media(n);
    const expected = 'Current value · ' + n + ' M€ from ' + n + (n === 1 ? ' event' : ' events');
    assert.equal(boardResult(card,true)?.detail,expected);
    assert.equal(boardResult(card,true,{playable:false,blockers:[],label:'Blocked'})?.detail,expected);
    assert.equal(boardResult(card,false),undefined);
    assert.equal(boardResult(card,true)?.compact,'Now · ' + n + ' M€');
  }
  const card = media(4);
  card.facts!.result!.count = 9;
  assert.equal(boardResult(card,true),undefined);
  assert.equal(boardResult(media(-1),true),undefined);
});

test('live production, historical results, copies, points and limits keep their own timing', () => {
  function show(result:CardResult, fresh=true) {
    return boardResult({name:'Toll Station',facts:{result}},fresh)?.compact;
  }
  const r:CardResult = {when:'play',unit:'megacredits',production:true,amount:5};
  assert.equal(show(r),'Now · 5 M€ prod.');
  assert.equal(show({...r,when:'played'},false),'On play · 5 M€ prod.');
  assert.equal(show({...r,when:'copy'}),'Copy · 5 M€ prod.');
  assert.equal(show({when:'action',unit:'megacredits',limit:true,amount:2}),'Action · Up to 2 M€');
  assert.equal(show({when:'points',unit:'VP',amount:3}),'Now · 3 VP');
  assert.equal(show({...r,amount:NaN}),undefined);
  assert.equal(boardResult({name:'Capital',facts:{dependsOn:'placement'}},true),undefined);
});
