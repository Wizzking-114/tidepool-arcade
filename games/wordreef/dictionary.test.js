'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('path');

const run = (code) => JSON.parse(execFileSync(process.execPath, ['-e', code], { cwd: __dirname, encoding: 'utf8' }).trim().split('\n').pop());

test('background loading leaves gaps for other work and loads every word', () => {
  const r = run(`const d=require('./dictionary'),Rules=require('./shared/rules');
    const expected=new Set(require('fs').readFileSync(require('word-list'),'utf8').split('\\n').map(w=>w.trim().toUpperCase()).filter(t=>t.length>=2&&t.length<=Rules.SIZE&&/^[A-Z]+$/.test(t)));
    let turns=0; d.preload(); const t=setInterval(()=>{turns++; if(!d.isReady())return; clearInterval(t);
      const g=d.get(); console.log(JSON.stringify({turns,size:g.size,expected:expected.size,same:[...expected].every(w=>g.has(w))}));},1);`);
  assert.equal(r.size, r.expected); assert.ok(r.same); assert.ok(r.size > 200000);
  assert.ok(r.turns > 5, `other work ran ${r.turns} times`);
});

test('needing it halfway through still gives the complete dictionary and working hints', () => {
  const r = run(`const d=require('./dictionary'),{getIndex}=require('./hint'); d.preload();
    setTimeout(()=>{const before=d.isReady(), g=d.get(), n=getIndex(g).byLen.reduce((a,l)=>a+(l?l.length:0),0);
      setTimeout(()=>console.log(JSON.stringify({before,after:d.isReady(),size:g.size,indexed:n,later:d.get().size,cat:g.has('CAT')})),60);},25);`);
  assert.equal(r.before, false); assert.ok(r.after && r.cat);
  assert.equal(r.indexed, r.size); assert.equal(r.later, r.size);
});
